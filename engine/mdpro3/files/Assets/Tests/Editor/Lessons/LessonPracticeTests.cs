using System;
using System.IO;
using System.Linq;
using System.Reflection;
using MDPro3.Lessons;
using NUnit.Framework;
using UnityEngine;

public class LessonPracticeTests
{
    sealed class Session : IDisposable
    {
        readonly object instance;
        readonly Type type;
        public LessonView View => (LessonView)type.GetProperty("View").GetValue(instance);
        public Session(string root, LessonDocument document, string variant)
        {
            type = Type.GetType("MDPro3.Lessons.LessonDuel, Assembly-CSharp", true);
            instance = Activator.CreateInstance(type, root, document, variant);
        }
        public Session(string root, LessonDocument document, string variant, Action<byte[]> receive)
        {
            type = Type.GetType("MDPro3.Lessons.LessonDuel, Assembly-CSharp", true);
            instance = Activator.CreateInstance(type, root, document, variant, receive);
        }
        public void Respond(byte[] response) => type.GetMethod("Respond").Invoke(instance, new object[] { response });
        public void RetryField() => type.GetMethod("RetryField").Invoke(instance, null);
        public void Choose(long id, int choice) => type.GetMethod("Choose").Invoke(instance, new object[] { id, choice });
        public void Retry() => type.GetMethod("Retry").Invoke(instance, null);
        public void Restart() => type.GetMethod("Restart").Invoke(instance, null);
        public void Dispose() => ((IDisposable)instance).Dispose();
    }
    static string Root()
    {
        if (Application.platform != RuntimePlatform.OSXEditor) Assert.Ignore("Requires the macOS native editor runtime");
        string root = Environment.GetEnvironmentVariable("LESSON_PREVIEW_ROOT");
        Assert.That(root, Is.Not.Null.And.Not.Empty, "LESSON_PREVIEW_ROOT must name the staged lesson directory");
        Assert.That(Path.IsPathRooted(root), Is.True);
        Assert.That(File.Exists(Path.Combine(root, "herald-nibiru.ygolesson")), Is.True);
        Assert.That(File.Exists(Path.Combine(root, "Data/locales/en-US/cards.cdb")), Is.True);
        Assert.That(File.Exists(Path.Combine(root, "Data/script.zip")), Is.True);
        return root;
    }
    static int Choice(LessonView v, string text)
    {
        int index = Array.FindIndex(v.Choices, x => x.IndexOf(text, StringComparison.OrdinalIgnoreCase) >= 0);
        Assert.That(index, Is.GreaterThanOrEqualTo(0), $"Missing {text}; prompt={v.Prompt}; choices={string.Join(" | ", v.Choices)}; error={v.Error}");
        return index;
    }
    static string[] Snapshot(LessonView v) => v.Cards.Where(x => x.Seat == 0 && x.Zone == "hand").OrderBy(x => x.Sequence).Select(x => x.Passcode + ":" + x.Sequence).ToArray();
    [Test]
    public void FieldResponsesHoldAndRetryTheSamePrompt()
    {
        string root = Root();
        LessonDocument document = LessonDocument.Parse(File.ReadAllBytes(Path.Combine(root, "herald-nibiru.ygolesson")));
        var packets = new System.Collections.Generic.List<byte[]>();
        using var session = new Session(root, document, "early", packet => packets.Add(packet));
        LessonView view = session.View;
        Assert.That(view.Error, Is.Empty);
        Assert.That(packets.First()[0], Is.EqualTo(162));
        Assert.That(packets.Any(packet => packet.Length >= 3 && packet[0] == 6 && packet[1] == 1 && packet[2] == 2), Is.False);
        byte[] promptBytes = packets.Last();
        LessonPrompt prompt = PromptCodec.Decode(promptBytes);
        int wrong = Choice(view, "Normal Summon Junk Forward");
        int correct = Choice(view, "Special Summon Junk Forward");
        string[] opening = Snapshot(view);
        byte[] response = new byte[512];
        Array.Copy(BitConverter.GetBytes(prompt.Options[wrong].Value), response, 4);
        session.Respond(response);
        Assert.That(view.Held, Is.True);
        CollectionAssert.AreEqual(opening, Snapshot(view));
        int count = packets.Count;
        session.RetryField();
        Assert.That(view.Held, Is.False);
        Assert.That(packets.Count, Is.EqualTo(count + 1));
        CollectionAssert.AreEqual(promptBytes, packets.Last());
        session.Respond(BitConverter.GetBytes(prompt.Options[correct].Value));
        Assert.That(view.Held, Is.False);
        Assert.That(view.Error, Is.Empty);
        Assert.That(view.PromptId, Is.Not.EqualTo(0));
    }
    [TestCase("early", 2, true)]
    [TestCase("late", 3, true)]
    [TestCase("uninterrupted", 4, false)]
    public void NativeResponsesCompleteEachVariant(string variant, int expectedMonsters, bool interrupted)
    {
        string root = Root();
        LessonDocument document = LessonDocument.Parse(File.ReadAllBytes(Path.Combine(root, "herald-nibiru.ygolesson")));
        var packets = new System.Collections.Generic.List<byte[]>();
        using var session = new Session(root, document, variant, packet => packets.Add(packet));
        LessonView view = session.View;
        bool retriedChain = false;
        for (int step = 0; step < 80 && !view.Complete; step++)
        {
            Assert.That(view.Error, Is.Empty, view.Error);
            Assert.That(view.Held, Is.False, view.Status);
            Assert.That(view.Cards.Any(card => card.Seat == 1 && card.Zone == "hand"), Is.False);
            Assert.That(packets.Any(packet => packet.Length >= 3 && packet[0] == 6 && packet[1] == 1 && packet[2] == 2), Is.False);
            Assert.That(packets.Any(packet => packet.Length == 17 && packet[0] == 50 && packet[9] == 1 && packet[10] == 2 && BitConverter.ToInt32(packet, 1) != 0), Is.False);
            LessonPrompt prompt = PromptCodec.Decode(packets.Last());
            byte[] response;
            if (prompt.Message == 11)
            {
                int summons = view.Log.Count(x => x.StartsWith("Summoned ", StringComparison.Ordinal));
                string target = summons == 0 ? "Special Summon Junk Forward" : summons == 1 || summons == 2 ? "Special Summon Gilasaurus" : summons == 3 ? "Normal Summon Effect Veiler" : summons == 4 ? "Special Summon Herald of the Arc Light" : "Special Summon Performage Hat Tricker";
                int choice = Choice(view, target);
                response = BitConverter.GetBytes(prompt.Options[choice].Value);
            }
            else if (prompt.Message == 18)
            {
                int summons = view.Log.Count(x => x.StartsWith("Summoned ", StringComparison.Ordinal));
                int sequence = summons == 4 ? 5 : Enumerable.Range(0, 7).First(i => ((uint)prompt.Mask & (1u << i)) != 0);
                response = new byte[] { 0, 4, (byte)sequence };
            }
            else if (prompt.Message == 19) response = BitConverter.GetBytes(1);
            else if (prompt.Message == 15 || prompt.Message == 23)
            {
                int choice = Choice(view, "Junk Forward");
                response = new byte[1 + prompt.Mandatory.Count + 1];
                response[0] = (byte)(prompt.Mandatory.Count + 1);
                for (int i = 0; i < prompt.Mandatory.Count; i++) response[1 + i] = (byte)i;
                response[response.Length - 1] = (byte)choice;
            }
            else if (prompt.Message == 16)
            {
                if (!retriedChain && view.Choices.Any(x => x == "Pass"))
                {
                    byte[] heldPrompt = packets.Last();
                    int count = packets.Count;
                    session.Respond(BitConverter.GetBytes(-1));
                    Assert.That(view.Held, Is.True);
                    Assert.That(packets.Count, Is.EqualTo(count));
                    session.RetryField();
                    Assert.That(view.Held, Is.False);
                    CollectionAssert.AreEqual(heldPrompt, packets.Last());
                    retriedChain = true;
                }
                int choice = Choice(view, "Activate Herald");
                response = BitConverter.GetBytes(prompt.Options[choice].Value);
            }
            else { Assert.Fail("Unexpected native prompt " + prompt.Message); return; }
            session.Respond(response);
        }
        Assert.That(view.Error, Is.Empty, view.Error);
        Assert.That(view.Complete, Is.True);
        Assert.That(view.Cards.Count(card => card.Seat == 0 && card.Zone == "monster"), Is.EqualTo(expectedMonsters));
        Assert.That(view.Log.Any(x => x.Contains("Stable final field verified")), Is.True);
        Assert.That(view.Log.Any(x => x.Contains("Opponent activated Nibiru")), Is.EqualTo(interrupted));
        Assert.That(retriedChain, Is.EqualTo(interrupted));
    }
    [TestCase("early", 2, true)]
    [TestCase("late", 3, true)]
    [TestCase("uninterrupted", 4, false)]
    public void RealLessonCompletesWithVerifiedField(string variant, int expectedMonsters, bool interrupted)
    {
        string root = Root();
        LessonDocument document = LessonDocument.Parse(File.ReadAllBytes(Path.Combine(root, "herald-nibiru.ygolesson")));
        using var session = new Session(root, document, variant);
        LessonView view = session.View;
        Assert.That(view.Error, Is.Empty);
        string[] opening = Snapshot(view);
        Assert.That(opening.Length, Is.EqualTo(5));
        Assert.That(view.Cards.Any(x => x.Seat == 1 && x.Zone == "hand"), Is.False);
        Assert.That(view.OpponentHandCount, Is.EqualTo(1));
        long originalId = view.PromptId;
        int wrong = Choice(view, "Normal Summon Junk Forward");
        int correct = Choice(view, "Special Summon Junk Forward");
        session.Choose(originalId, wrong);
        Assert.That(view.Held, Is.True);
        session.Choose(originalId, correct);
        Assert.That(view.Held, Is.True);
        CollectionAssert.AreEqual(opening, Snapshot(view));
        session.Retry();
        Assert.That(view.Held, Is.False);
        Assert.That(view.PromptId, Is.Not.EqualTo(originalId));
        session.Choose(originalId, correct);
        CollectionAssert.AreEqual(opening, Snapshot(view));
        long retryId = view.PromptId;
        session.Restart();
        Assert.That(view.PromptId, Is.Not.EqualTo(retryId));
        CollectionAssert.AreEqual(opening, Snapshot(view));
        session.Choose(retryId, correct);
        CollectionAssert.AreEqual(opening, Snapshot(view));
        bool chainDeviation = false;
        for (int step = 0; step < 80 && !view.Complete; step++)
        {
            Assert.That(view.Error, Is.Empty, "Native practice stopped: " + view.Error);
            Assert.That(view.Held, Is.False, view.Status);
            Assert.That(view.Cards.Any(x => x.Seat == 1 && x.Zone == "hand"), Is.False);
            int choice;
            if (view.Prompt == "Choose an action")
            {
                int summons = view.Log.Count(x => x.StartsWith("Summoned ", StringComparison.Ordinal));
                string target = summons == 0 ? "Special Summon Junk Forward" : summons == 1 || summons == 2 ? "Special Summon Gilasaurus" : summons == 3 ? "Normal Summon Effect Veiler" : summons == 4 ? "Special Summon Herald of the Arc Light" : "Special Summon Performage Hat Tricker";
                choice = Choice(view, target);
            }
            else if (view.Prompt == "Choose a monster zone")
            {
                int summons = view.Log.Count(x => x.StartsWith("Summoned ", StringComparison.Ordinal));
                choice = Choice(view, summons == 4 ? "Your monster zone 6" : "Your monster zone");
            }
            else if (view.Prompt == "Choose a position") choice = Choice(view, "Face-up Attack");
            else if (view.Prompt == "Choose material") choice = Choice(view, "Junk Forward");
            else if (view.Prompt == "Respond to the chain")
            {
                if (!chainDeviation && view.Choices.Any(x => x == "Pass"))
                {
                    long id = view.PromptId;
                    session.Choose(id, Choice(view, "Pass"));
                    Assert.That(view.Held, Is.True);
                    session.Retry();
                    session.Choose(id, Choice(view, "Activate Herald"));
                    Assert.That(view.PromptId, Is.Not.EqualTo(id));
                    chainDeviation = true;
                }
                choice = Choice(view, "Activate Herald");
            }
            else { Assert.Fail("Unexpected prompt: " + view.Prompt); return; }
            session.Choose(view.PromptId, choice);
        }
        Assert.That(view.Error, Is.Empty, view.Error);
        Assert.That(view.Complete, Is.True, "Lesson did not complete");
        Assert.That(view.Cards.Count(c => c.Seat == 0 && c.Zone == "monster"), Is.EqualTo(expectedMonsters));
        Assert.That(view.Log.Any(x => x.Contains("Opponent activated Nibiru")), Is.EqualTo(interrupted));
        Assert.That(view.Log.Any(x => x.Contains("activation was negated")), Is.EqualTo(interrupted));
        Assert.That(view.Log.Any(x => x.Contains("Stable final field verified")), Is.True);
        if (!interrupted) Assert.That(view.Cards.Any(c => c.Seat == 0 && c.Zone == "monster" && c.Sequence == 5 && c.Name == "Herald of the Arc Light"), Is.True, "Herald should remain in extra monster zone 6");
        if (interrupted) Assert.That(chainDeviation, Is.True, "Expected a legal pass at the Herald chain");
    }
    [TestCase("lucina-ash")]
    [TestCase("lucina-droll")]
    public void LucinaInterruptionCompletesWithObservedOutcome(string variant)
    {
        string root = Root();
        string fixtures = Environment.GetEnvironmentVariable("LESSON_LUCINA_FIXTURES");
        LessonDocument document = LessonDocument.Parse(File.ReadAllBytes(Path.Combine(fixtures, variant + ".ygolesson")));
        using var session = new Session(root, document, variant);
        LessonView view = session.View;
        for (int step = 0; step < 40 && !view.Complete; step++)
        {
            Assert.That(view.Error, Is.Empty, view.Error);
            string target = view.Prompt == "Choose an action" ? (view.Log.Any(x => x.StartsWith("Summoned ")) ? "Activate Elfnote Lucina" : "Special Summon Elfnote Lucina") : view.Prompt == "Choose a monster zone" ? "Your monster zone 3" : view.Prompt == "Choose a position" ? "Face-up Attack" : view.Prompt == "Choose a card" ? "Elfnote Power Patron" : "UNEXPECTED";
            session.Choose(view.PromptId, Choice(view, target));
        }
        Assert.That(view.Error, Is.Empty, view.Error);
        Assert.That(view.Complete, Is.True);
        Assert.That(view.Log.Any(x => x.Contains("Opponent activated")), Is.True);
    }
    [Test]
    public void LucinaTutorialLeavesBothMonstersOnField()
    {
        string root = Root();
        string fixtures = Environment.GetEnvironmentVariable("LESSON_LUCINA_FIXTURES");
        LessonDocument document = LessonDocument.Parse(File.ReadAllBytes(Path.Combine(fixtures, "tutorial-lucina-peacock.ygolesson")));
        using var session = new Session(root, document, "tutorial-lucina-peacock");
        LessonView view = session.View;
        for (int step = 0; step < 40 && !view.Complete; step++)
        {
            Assert.That(view.Error, Is.Empty, view.Error);
            int summons = view.Log.Count(x => x.StartsWith("Summoned "));
            string target = view.Prompt == "Choose an action" ? (summons == 0 ? "Special Summon Elfnote Lucina" : summons == 1 && !view.Cards.Any(c => c.Passcode == 12375297 && c.Zone == "hand") ? "Activate Elfnote Lucina" : "Normal Summon Elfnote Power Patron") : view.Prompt == "Choose a monster zone" ? (summons == 0 ? "Your monster zone 3" : "Your monster zone") : view.Prompt == "Choose a position" ? "Face-up Attack" : view.Prompt == "Choose a card" ? "Elfnote Power Patron" : "UNEXPECTED";
            session.Choose(view.PromptId, Choice(view, target));
        }
        Assert.That(view.Error, Is.Empty, view.Error);
        Assert.That(view.Complete, Is.True);
        var monsters = view.Cards.Where(c => c.Seat == 0 && c.Zone == "monster").ToArray();
        Assert.That(monsters.Length, Is.EqualTo(2));
        Assert.That(monsters.Any(c => c.Passcode == 13597785 && c.Sequence == 2), Is.True);
        Assert.That(monsters.Any(c => c.Passcode == 12375297), Is.True);
    }

}
