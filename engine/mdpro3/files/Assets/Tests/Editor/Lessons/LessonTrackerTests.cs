using System;
using System.IO;
using System.Linq;
using MDPro3.Lessons;
using NUnit.Framework;

public class LessonTrackerTests
{
    static LessonTracker Tracker()
    {
        string path = Environment.GetEnvironmentVariable("LESSON_HERALD");
        if (string.IsNullOrEmpty(path) || !File.Exists(path)) Assert.Ignore("Private Herald lesson unavailable");
        return new LessonTracker(LessonDocument.Parse(File.ReadAllBytes(path)));
    }
    [Test]
    public void DuplicateCopiesRemainDistinctAcrossMoves()
    {
        var t = Tracker();
        Assert.AreEqual("gilasaurus-one", t.Find(0, 2, 1));
        Assert.AreEqual("gilasaurus-two", t.Find(0, 2, 2));
        t.Move(0, 2, 0, 0, 4, 0, 1);
        Assert.AreEqual("gilasaurus-one", t.Find(0, 2, 0));
        Assert.AreEqual("gilasaurus-two", t.Find(0, 2, 1));
        t.Move(0, 2, 1, 0, 4, 1, 1);
        Assert.AreEqual("gilasaurus-two", t.Find(0, 4, 1));
        t.Move(0, 4, 0, 0, 16, 0, 5);
        Assert.AreEqual("junk-forward", t.Find(0, 16, 0));
        Assert.AreEqual("gilasaurus-two", t.Find(0, 4, 1));
    }
    [Test]
    public void RemainingDeckUsesNativeInsertionOrder()
    {
        string path = Environment.GetEnvironmentVariable("LESSON_HERALD");
        if (string.IsNullOrEmpty(path) || !File.Exists(path)) Assert.Ignore("Private Herald lesson unavailable");
        var document = LessonDocument.Parse(File.ReadAllBytes(path));
        var main = (Newtonsoft.Json.Linq.JArray)document.Data["setup"]["player"]["main"];
        main.Add(new Newtonsoft.Json.Linq.JObject { ["id"] = "test-filler-one", ["passcode"] = 56410040 });
        main.Add(new Newtonsoft.Json.Linq.JObject { ["id"] = "test-filler-two", ["passcode"] = 31292357 });
        var t = new LessonTracker(document);
        Assert.AreEqual("test-filler-two", t.Find(0, 1, 0));
        Assert.AreEqual("test-filler-one", t.Find(0, 1, 1));
        t.Move(0, 1, 0, 0, 2, 5, 10);
        Assert.AreEqual("test-filler-one", t.Find(0, 1, 0));
        Assert.AreEqual("test-filler-two", t.Find(0, 2, 5));
    }
    [Test]
    public void HidesOpponentHandAndFacedownCardsAndRejectsUnknownMovement()
    {
        var t = Tracker();
        Assert.AreEqual(1, t.OpponentHandCount);
        Assert.False(t.VisibleCards().Any(c => c.Name == "nibiru"));
        t.Move(1, 2, 0, 1, 4, 0, 8);
        Assert.AreEqual(0, t.OpponentHandCount);
        Assert.False(t.VisibleCards().Any(c => c.Name == "nibiru"));
        t.Move(1, 4, 0, 1, 16, 0, 5);
        Assert.True(t.VisibleCards().Any(c => c.Name == "nibiru"));
        Assert.Throws<InvalidDataException>(() => t.Move(0, 4, 6, 0, 16, 0));
    }
}
