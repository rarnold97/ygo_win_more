using System;
using System.IO;
using MDPro3.Lessons;
using NUnit.Framework;

public class PromptCodecTests
{
    private static byte[] Hex(string value)
    {
        string[] fields = value.Split(' '); byte[] bytes = new byte[fields.Length];
        for (int i = 0; i < fields.Length; i++) bytes[i] = Convert.ToByte(fields[i], 16);
        return bytes;
    }

    [Test]
    public void DecodesRealMaterialChoices()
    {
        var prompt = PromptCodec.Decode(Hex("17 00 00 04 00 00 00 01 03 01 b2 32 cc 05 00 04 03 01 00 00 00 03 b8 bf 5c 03 00 04 00 03 00 00 00 52 4b bc 02 00 04 01 03 00 00 00 52 4b bc 02 00 04 02 03 00 00 00"));
        Assert.AreEqual(4, prompt.Sum); Assert.AreEqual(97268402, prompt.Mandatory[0].Code);
        CollectionAssert.AreEqual(new byte[] { 2, 0, 0 }, PromptCodec.CardResponse(prompt, 0));
        Assert.AreEqual(56410040, prompt.Options[0].Code); Assert.AreEqual(1, prompt.Options[1].Sequence); Assert.AreEqual(2, prompt.Options[2].Sequence);
    }

    [Test]
    public void DecodesChainAndPlace()
    {
        var chain = PromptCodec.Decode(Hex("10 01 01 01 00 00 00 00 80 00 00 00 00 00 d7 1a 9f 01 01 02 00 0a 70 ad f1 19"));
        Assert.AreEqual(1, chain.Player); Assert.AreEqual(27204311, chain.Options[0].Code); Assert.AreEqual(0, chain.Options[0].Value); Assert.AreEqual(-1, PromptCodec.ChainResponse(chain, null)); Assert.AreEqual(0, PromptCodec.ChainResponse(chain, chain.Options[0]));
        var place = PromptCodec.Decode(Hex("12 00 01 e0 ff ff ff")); Assert.AreEqual(31, place.Mask); CollectionAssert.AreEqual(new byte[] {0,4,0}, PromptCodec.PlaceResponse(place, 0, 4, 0)); Assert.Throws<InvalidDataException>(() => PromptCodec.PlaceResponse(place, 0, 4, 5));
    }

    [Test]
    public void DecodesIdleCommandsWithoutConflatingNormalAndSpecial()
    {
        var prompt = PromptCodec.Decode(Hex("0b 00 00 02 c5 7b dd 01 00 02 00 35 b4 be 04 00 40 00 00 00 00 00 00 01 00"));
        Assert.AreEqual(2, prompt.Options.Count - 1);
        Assert.AreEqual(1, PromptCodec.IdleResponse(prompt, prompt.Options[0]));
        Assert.AreEqual(65537, PromptCodec.IdleResponse(prompt, prompt.Options[1]));
    }

    [Test]
    public void RejectsMalformedAndUnknown()
    {
        Assert.Throws<InvalidDataException>(() => PromptCodec.Decode(Hex("10 01 01")));
        Assert.Throws<InvalidDataException>(() => PromptCodec.Decode(Hex("fe")));
        Assert.Throws<InvalidDataException>(() => PromptCodec.Decode(Hex("12 00 01 e0 ff ff ff 00")));
    }
}
