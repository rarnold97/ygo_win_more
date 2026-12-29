using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using NUnit.Framework;
using UnityEngine.Networking;
using UnityEngine.TestTools;

namespace MDPro3.Lessons.Tests
{
    public class LessonCardAssetsTests
    {
        [Test]
        public void ArtUsesExactPasscodesAndSeesNewFilesWithoutRestart()
        {
            string root = Path.Combine(Path.GetTempPath(), "lesson # " + Guid.NewGuid());
            string art = Directory.CreateDirectory(Path.Combine(root, "Art")).FullName;
            try
            {
                ILessonCardAssets source = new LessonCardAssets(root);
                File.WriteAllText(Path.Combine(art, "99.jpg"), "");
                Assert.IsNull(source.FindArt(100));
                string path = Path.Combine(art, "100.png");
                File.WriteAllText(path, "");
                Assert.AreEqual(path, new Uri(source.FindArt(100)).LocalPath);
                Assert.IsNull(source.FindArt(0));
            }
            finally { Directory.Delete(root, true); }
        }

        [UnityTest]
        public IEnumerator HandTestPackageHasRenderableCardsAndPlayableScripts()
        {
            string root = Environment.GetEnvironmentVariable("LESSON_PREVIEW_ROOT");
            string decks = Path.Combine(root ?? "", "Hand Test Examples");
            if (!Directory.Exists(decks)) Assert.Ignore("Requires a staged two-seat package.");
            var assets = new LessonCardAssets(root);
            var boot = Type.GetType("MDPro3.Boot, Assembly-CSharp", true).GetField("CardAssets");
            var previous = boot.GetValue(null);
            const BindingFlags flags = BindingFlags.NonPublic | BindingFlags.Static;
            var manager = Type.GetType("MDPro3.Duel.YGOSharp.CardsManager, Assembly-CSharp", true);
            var loader = Type.GetType("MDPro3.Utility.CardImageLoader, Assembly-CSharp", true);
            var card = Type.GetType("MDPro3.Duel.YGOSharp.Card, Assembly-CSharp", true);
            var cards = (IDictionary)Activator.CreateInstance(typeof(Dictionary<,>).MakeGenericType(typeof(int), card));
            try
            {
                boot.SetValue(null, assets);
                // Reproduce a returning player's stale locale without modifying their files.
                string cwd = Directory.GetCurrentDirectory();
                string cache = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString());
                string stale = Path.Combine(cache, "Data/locales/en-US/cards.cdb");
                Directory.CreateDirectory(Path.GetDirectoryName(stale));
                try
                {
                    File.Copy(assets.Catalog, stale);
                    using (var db = new Mono.Data.Sqlite.SqliteConnection("Data Source=" + stale))
                    {
                        db.Open();
                        using var cmd = db.CreateCommand();
                        cmd.CommandText = "DELETE FROM texts WHERE id IN (45536531,7293697)";
                        cmd.ExecuteNonQuery();
                    }
                    Directory.SetCurrentDirectory(cache);
                    Assert.IsTrue((bool)manager.GetMethod("TryLoadCardsForLanguage", flags)
                        .Invoke(null, new object[] { cards, "en-US" }));
                }
                finally
                {
                    Directory.SetCurrentDirectory(cwd);
                    Directory.Delete(cache, true);
                }
                Assert.AreEqual("Funny Dark Rabbit", card.GetField("Name").GetValue(cards[45536531]));
                Assert.AreEqual("Add to hand", ((string[])card.GetField("Str").GetValue(cards[7293697]))[1]);
                using var scripts = ZipFile.OpenRead(assets.Scripts);
                var codes = Directory.GetFiles(decks, "*.ydk").SelectMany(path => File.ReadAllLines(path))
                    .Where(line => int.TryParse(line, out _)).Select(int.Parse).Distinct().ToArray();
                Assert.IsNotEmpty(codes);
                foreach (int code in codes)
                {
                    Assert.IsTrue(cards.Contains(code), code.ToString());
                    Assert.IsFalse(string.IsNullOrWhiteSpace((string)card.GetField("Desc").GetValue(cards[code])), code.ToString());
                    Assert.IsTrue(scripts.GetEntry($"script/c{code}.lua")?.Length > 0, code.ToString());
                    string uri = (string)loader.GetMethod("GetArtFilePath", flags).Invoke(null, new object[] { code });
                    Assert.AreEqual(assets.FindArt(code), uri);
                    using var request = UnityWebRequestTexture.GetTexture(uri);
                    yield return request.SendWebRequest();
                    Assert.AreEqual(UnityWebRequest.Result.Success, request.result, uri);
                    var texture = DownloadHandlerTexture.GetContent(request);
                    Assert.Greater(texture.width, 1, uri);
                    UnityEngine.Object.DestroyImmediate(texture);
                }
            }
            finally { boot.SetValue(null, previous); }
        }
    }
}
