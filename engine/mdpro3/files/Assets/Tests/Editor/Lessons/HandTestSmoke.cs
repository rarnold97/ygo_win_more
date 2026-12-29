using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using MDPro3.Lessons;
using NUnit.Framework;

public class HandTestSmoke
{
    [Test]
    public void TerraformingCanBeAnsweredByFarSeat()
    {
        string root = Environment.GetEnvironmentVariable("LESSON_PREVIEW_ROOT");
        string examples = Path.Combine(root ?? "", "Hand Test Examples");
        if (!Directory.Exists(examples)) Assert.Ignore("Requires a staged two-seat package.");
        var packets = new List<byte[]>();
        Type type = Type.GetType("MDPro3.Lessons.HandTestDuel, Assembly-CSharp", true);
        using var session = (IDisposable)Activator.CreateInstance(type, root, Path.Combine(examples, "toon.ydk"), Path.Combine(examples, "alexander.ydk"), true, (Action<byte[]>)(p => packets.Add(p)));
        type.GetMethod("Start").Invoke(session, null);
        var prompt = PromptCodec.Decode(packets.Last(p => p.Length > 1 && p[0] == 11));
        Assert.That(prompt.Player, Is.EqualTo(0));
        var terraform = prompt.Options.Single(o => o.Code == 73628505 && (o.Value & 0xffff) == 5);
        type.GetMethod("Respond").Invoke(session, new object[] { BitConverter.GetBytes(terraform.Value) });
        var place = PromptCodec.Decode(packets.Last(p => p.Length > 1 && p[0] == 18));
        int zone = Enumerable.Range(0, 5).First(i => ((uint)place.Mask & (1u << (8 + i))) != 0);
        type.GetMethod("Respond").Invoke(session, new object[] { PromptCodec.PlaceResponse(place, 0, 8, zone) });
        var chain = PromptCodec.Decode(packets.Last(p => p.Length > 1 && p[0] == 16));
        Assert.That(chain.Player, Is.EqualTo(1));
        Assert.That(chain.Options, Is.Not.Empty);
        var ash = chain.Options.First(o => o.Code == 14558127);
        int count = packets.Count;
        type.GetMethod("Respond").Invoke(session, new object[] { BitConverter.GetBytes(ash.Value) });
        Assert.That(packets.Count, Is.GreaterThan(count));
    }
}
