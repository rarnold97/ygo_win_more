using System;
using System.IO;
using System.Linq;
using System.Text;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace MDPro3.Lessons.Tests
{
    public class LessonDocumentTests
    {
        private static string Fixtures => Environment.GetEnvironmentVariable("LESSON_FIXTURES") ?? throw new InvalidOperationException("LESSON_FIXTURES is required");
        private static byte[] Fixture(string name) => File.ReadAllBytes(Path.Combine(Fixtures, name));
        [Test]
        public void DuelingBookLineRendersTheSelectedSeat()
        {
            var line = new ReplayLine(LessonDocument.Parse(Fixture("duelingbook.ygolesson")));
            Assert.That(line.Opening[0][0], Is.EqualTo(162));
            Assert.That(line.Opening[1].Length, Is.EqualTo(3 + 5 * 16));
            Assert.That(line.Opening[1].Take(3), Is.EqualTo(new byte[]{6,0,2}));
            Assert.That(line.Steps[0], Is.EqualTo(new byte[]{40,0}));
            Assert.That(line.Steps[1], Is.EqualTo(new byte[]{41,4,0}));
            Assert.That(line.Steps[2].Skip(5).Take(8), Is.EqualTo(new byte[]{0,2,0,1,0,8,2,1}));
            Assert.That(line.Steps[3], Is.Empty);
            Assert.That(line.Steps[5][7], Is.Zero, "Hand shrinks after the first activation.");
            Assert.That(line.Steps[6].Skip(5).Take(8), Is.EqualTo(new byte[]{1,16,0,1,1,32,0,1}));
            Assert.That(line.Steps[15].Skip(1).Take(4), Is.EqualTo(new byte[4]));
            Assert.That(line.Steps[18], Is.EqualTo(new byte[]{40,1}));
            Assert.That(line.Steps.Last().Skip(1).Take(4), Is.EqualTo(new byte[4]));
        }
        [TestCase("slot",7)]
        [TestCase("piece",99)]
        [TestCase("position",3)]
        [TestCase("side",-1)]
        public void ReplayLineRejectsInvalidMovesBeforePlayback(string field, int value)
        {
            var document = LessonDocument.Parse(Fixture("duelingbook.ygolesson"));
            document.Data["graph"]["nodes"][2]["presentation"][field] = value;
            Assert.Throws<InvalidDataException>(() => new ReplayLine(document));
        }
        [Test]
        public void EmbeddedSchemaMatchesGeneratedSchema()
        {
            var schema = (JObject)typeof(LessonDocument).GetField("Schema", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static).GetValue(null);
            string path = Path.GetFullPath(Path.Combine(Fixtures, "../../../web/src/generated/lesson-schema.json"));
            Assert.That(JToken.DeepEquals(schema, JObject.Parse(File.ReadAllText(path))), Is.True);
        }
        [Test]
        public void PrivateHeraldDraftParses()
        {
            string path = Environment.GetEnvironmentVariable("LESSON_HERALD");
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) Assert.Ignore("Optional private lesson not available");
            var document = LessonDocument.Parse(File.ReadAllBytes(path));
            Assert.That((string)document.Data["status"], Is.EqualTo("draft"));
            Assert.That(JToken.DeepEquals(document.Data["graph"], LessonDocument.Parse(document.Serialize()).Data["graph"]), Is.True);
        }
        [Test]
        public void DraftRoundTripsGraph()
        {
            var document = LessonDocument.Parse(Fixture("draft.ygolesson"));
            Assert.That(JToken.DeepEquals(document.Data["graph"], LessonDocument.Parse(document.Serialize()).Data["graph"]), Is.True);
        }
        [Test]
        public void SharedFixtures()
        {
            foreach (string file in Directory.GetFiles(Fixtures, "*.ygolesson"))
            {
                if (Path.GetFileName(file).StartsWith("invalid-")) Assert.Catch(() => LessonDocument.Parse(File.ReadAllBytes(file)), file);
                else { var lesson = LessonDocument.Parse(File.ReadAllBytes(file)); Assert.That(JToken.DeepEquals(lesson.Data["graph"], LessonDocument.Parse(lesson.Serialize()).Data["graph"]), Is.True, file); }
            }
        }
        [Test]
        public void RejectsMalformedAndOversized()
        {
            string escapedPair = Encoding.UTF8.GetString(Fixture("draft.ygolesson")).Replace("Example", @"\ud83d\ude00");
            Assert.That((string)LessonDocument.Parse(Encoding.UTF8.GetBytes(escapedPair)).Data["title"], Is.EqualTo("😀"));
            Assert.Catch(() => LessonDocument.Parse(new byte[] { 0xff }));
            Assert.Catch(() => LessonDocument.Parse(Encoding.UTF8.GetBytes(Encoding.UTF8.GetString(Fixture("draft.ygolesson")).Replace("Example", "Ex\0ample"))));
            Assert.Catch(() => LessonDocument.Parse(new byte[1048577]));
            Assert.Catch(() => LessonDocument.Parse(Encoding.UTF8.GetBytes("{\"x\":1,\"x\":2}")));
            Assert.Catch(() => LessonDocument.Parse(Encoding.UTF8.GetBytes(new string('[', 33) + new string(']', 33))));
            Assert.Catch(() => LessonDocument.Parse(Encoding.UTF8.GetBytes("{unquoted:1}")));
            Assert.Catch(() => LessonDocument.Parse(Encoding.UTF8.GetBytes("{\"x\":1,}")));
            Assert.Catch(() => LessonDocument.Parse(Encoding.UTF8.GetBytes(Encoding.UTF8.GetString(Fixture("draft.ygolesson")).Replace("\"version\":1", "\"version\":01"))));
            Assert.Catch(() => LessonDocument.Parse(Encoding.UTF8.GetBytes(Encoding.UTF8.GetString(Fixture("draft.ygolesson")).Replace("\"version\":1", "\"version\":0x1"))));
        }
        [Test]
        public void RejectsUnexpectedPropertyAndCycle()
        {
            var value = JObject.Parse(Encoding.UTF8.GetString(Fixture("draft.ygolesson")));
            value["unexpected"] = true;
            Assert.Catch(() => LessonDocument.Parse(Encoding.UTF8.GetBytes(value.ToString())));
            value.Remove("unexpected");
            ((JArray)value["graph"]["edges"]).Add(JObject.Parse("{\"id\":\"loop\",\"source\":\"first\",\"target\":\"first\",\"variants\":[\"main\"],\"kind\":\"continuation\",\"order\":0}"));
            Assert.Catch(() => LessonDocument.Parse(Encoding.UTF8.GetBytes(value.ToString())));
        }
        [Test]
        public void DenseGraphWithRepeatedTimingAnchorParsesWithinBound()
        {
            var value = JObject.Parse(Encoding.UTF8.GetString(Fixture("draft.ygolesson")));
            var nodes = (JArray)value["graph"]["nodes"]; var edges = (JArray)value["graph"]["edges"];
            for (int i = 1; i < 512; i++)
            {
                nodes.Add(new JObject { ["id"] = "node-" + i, ["actor"] = "player", ["action"] = "pass", ["timing"] = new JObject { ["after"] = "first", ["event"] = "start", ["occurrence"] = 1, ["turn"] = 1, ["phase"] = "main", ["chain"] = 0 } });
                string source = i == 1 ? "first" : "node-" + (i - 1);
                for (int j = 0; j < 4; j++) edges.Add(new JObject { ["id"] = "edge-" + i + "-" + j, ["source"] = source, ["target"] = "node-" + i, ["variants"] = new JArray("main"), ["kind"] = "continuation", ["order"] = j });
            }
            byte[] bytes = Encoding.UTF8.GetBytes(value.ToString(Newtonsoft.Json.Formatting.None));
            var clock = System.Diagnostics.Stopwatch.StartNew(); LessonDocument.Parse(bytes); clock.Stop();
            Assert.That(clock.Elapsed.TotalSeconds, Is.LessThan(10), "Dense graph parse exceeded the regression bound");
        }
        [Test]
        public void LifePointsRejectTrailingNewline()
        {
            var value = JObject.Parse(Encoding.UTF8.GetString(Fixture("draft.ygolesson")));
            ((JArray)value["graph"]["goals"]).Add(new JObject { ["id"] = "lp-goal", ["node"] = "first", ["caption"] = "LP", ["kind"] = "life_points", ["seat"] = "player", ["value"] = "8000\n" });
            Assert.Catch(() => LessonDocument.Parse(Encoding.UTF8.GetBytes(value.ToString())));
        }
        [Test]
        public void ReplayWorkLimitIsInclusive()
        {
            var value = JObject.Parse(Encoding.UTF8.GetString(Fixture("synthetic-playable.ygolesson")));
            var decisions = (JArray)value["recording"]["paths"][0]["decisions"];
            var template = (JObject)decisions[0].DeepClone(); decisions.Clear();
            for (int i = 0; i < 128; i++)
            {
                var decision = (JObject)template.DeepClone(); decision["id"] = "decision-" + i;
                var choices = (JArray)decision["choices"]; var choice = choices[0].DeepClone();
                while (choices.Count < 63) choices.Add(choice.DeepClone()); decisions.Add(decision);
            }
            LessonDocument.Parse(Encoding.UTF8.GetBytes(value.ToString()));
            ((JArray)decisions[0]["choices"]).Add(((JArray)decisions[0]["choices"])[0].DeepClone());
            Assert.Catch(() => LessonDocument.Parse(Encoding.UTF8.GetBytes(value.ToString())));
        }
        [Test]
        public void FailedReplacementCleansTempAndPreservesDestination()
        {
            string dir = Path.Combine(Path.GetTempPath(), "lesson-failure-" + Guid.NewGuid().ToString("N"));
            string destination = Path.Combine(dir, "destination"); Directory.CreateDirectory(destination);
            string marker = Path.Combine(destination, "marker"); File.WriteAllText(marker, "keep");
            try { var lesson = LessonDocument.Parse(Fixture("draft.ygolesson")); Assert.Catch(() => lesson.Save(destination)); Assert.That(File.ReadAllText(marker), Is.EqualTo("keep")); Assert.That(Directory.GetFiles(dir), Is.Empty); }
            finally { Directory.Delete(dir, true); }
        }
        [Test]
        public void SavesAndReplacesExistingFile()
        {
            string dir = Path.Combine(Path.GetTempPath(), "lesson-test-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            try { string file = Path.Combine(dir,"test.ygolesson"); File.WriteAllText(file,"old"); var document = LessonDocument.Parse(Fixture("draft.ygolesson")); document.Save(file); Assert.That(JToken.DeepEquals(document.Data, LessonDocument.Parse(File.ReadAllBytes(file)).Data), Is.True); Assert.That(Directory.GetFiles(dir).Length, Is.EqualTo(1)); document.Data["status"] = "invalid"; Assert.Catch(() => document.Save(file)); Assert.That(LessonDocument.Parse(File.ReadAllBytes(file)).Data["status"].ToString(), Is.EqualTo("draft")); Assert.That(Directory.GetFiles(dir).Length, Is.EqualTo(1)); }
            finally { Directory.Delete(dir,true); }
        }
    }
}
