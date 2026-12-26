using System;
using System.Collections.Generic;
using System.IO;

namespace MDPro3.Lessons
{
    // Decodes only the waiting families supported by the local lesson preview.
    public sealed class PromptOption
    {
        public int Code, Controller, Location, Sequence, Position, Description, Value;
        public bool Forced;
    }

    public sealed class LessonPrompt
    {
        public int Message, Player, Minimum, Maximum, Mask, Sum;
        public bool Cancelable;
        public readonly List<PromptOption> Options = new List<PromptOption>();
        public readonly List<PromptOption> Mandatory = new List<PromptOption>();
    }

    public static class PromptCodec
    {
        public static int IdleResponse(LessonPrompt prompt, PromptOption option)
        {
            if (prompt == null || prompt.Message != 11 || !prompt.Options.Contains(option)) throw new InvalidDataException("Option is not in this idle prompt");
            return option.Value;
        }

        public static int ChainResponse(LessonPrompt prompt, PromptOption option)
        {
            if (prompt == null || prompt.Message != 16) throw new InvalidDataException("Not a chain prompt");
            if (option == null)
            {
                if (prompt.Options.Exists(item => item.Forced)) throw new InvalidDataException("Forced chain cannot be passed");
                return -1;
            }
            if (!prompt.Options.Contains(option)) throw new InvalidDataException("Option is not in this chain prompt");
            return option.Value;
        }

        public static byte[] PlaceResponse(LessonPrompt prompt, int controller, int location, int sequence)
        {
            if (prompt == null || prompt.Message != 18 || prompt.Minimum != 1 || controller < 0 || controller > 1 || sequence < 0) throw new InvalidDataException("Unsupported placement");
            int offset = controller * 16 + (location == 4 ? 0 : location == 8 ? 8 : -100);
            int bit = offset + sequence;
            if (bit < 0 || bit >= 32 || ((uint)prompt.Mask & (1u << bit)) == 0) throw new InvalidDataException("Zone is unavailable");
            return new byte[] { (byte)controller, (byte)location, (byte)sequence };
        }

        public static int PositionResponse(LessonPrompt prompt, int position)
        {
            if (prompt == null || prompt.Message != 19 || (position != 1 && position != 2 && position != 4 && position != 8) || (prompt.Mask & position) == 0) throw new InvalidDataException("Position is unavailable");
            return position;
        }

        public static byte[] CardResponse(LessonPrompt prompt, params int[] indices)
        {
            if (prompt == null || indices == null || (prompt.Message != 15 && prompt.Message != 20 && prompt.Message != 23)) throw new InvalidDataException("Not a supported card prompt");
            int mandatory = prompt.Message == 23 ? prompt.Mandatory.Count : 0;
            if (indices.Length + mandatory < prompt.Minimum || (prompt.Maximum != 0 && indices.Length + mandatory > prompt.Maximum) || indices.Length + mandatory > 255) throw new InvalidDataException("Invalid selection count");
            var seen = new HashSet<int>(); byte[] result = new byte[1 + mandatory + indices.Length]; result[0] = (byte)(mandatory + indices.Length);
            for (int i = 0; i < mandatory; i++) result[1 + i] = (byte)i;
            for (int i = 0; i < indices.Length; i++)
            {
                int index = indices[i]; if (index < 0 || index >= prompt.Options.Count || !seen.Add(index)) throw new InvalidDataException("Invalid selection index");
                result[1 + mandatory + i] = (byte)index;
            }
            return result;
        }

        public static LessonPrompt Decode(byte[] packet)
        {
            if (packet == null || packet.Length == 0) throw new InvalidDataException("Empty prompt");
            try
            {
                using (var stream = new MemoryStream(packet, false))
                using (var reader = new BinaryReader(stream))
                {
                    var prompt = new LessonPrompt { Message = reader.ReadByte() };
                    if (prompt.Message == 11)
                    {
                        prompt.Player = reader.ReadByte();
                        for (int action = 0; action < 6; action++)
                        {
                            int count = reader.ReadByte();
                            for (int index = 0; index < count; index++)
                            {
                                var option = new PromptOption { Code = reader.ReadInt32(), Controller = reader.ReadByte(), Location = reader.ReadByte(), Sequence = reader.ReadByte(), Value = (index << 16) | action };
                                if (action == 5) option.Description = reader.ReadInt32();
                                prompt.Options.Add(option);
                            }
                        }
                        if (reader.ReadByte() != 0) prompt.Options.Add(new PromptOption { Value = 6 });
                        if (reader.ReadByte() != 0) prompt.Options.Add(new PromptOption { Value = 7 });
                        reader.ReadByte();
                    }
                    else if (prompt.Message == 16)
                    {
                        prompt.Player = reader.ReadByte(); int count = reader.ReadByte(); reader.ReadByte(); reader.ReadInt32(); reader.ReadInt32();
                        for (int index = 0; index < count; index++)
                        {
                            reader.ReadByte(); bool forced = reader.ReadByte() != 0;
                            var option = new PromptOption { Forced = forced, Code = reader.ReadInt32(), Controller = reader.ReadByte(), Location = reader.ReadByte(), Sequence = reader.ReadByte(), Position = reader.ReadByte(), Description = reader.ReadInt32(), Value = index };
                            prompt.Options.Add(option);
                        }
                    }
                    else if (prompt.Message == 15 || prompt.Message == 20)
                    {
                        prompt.Player = reader.ReadByte(); prompt.Cancelable = reader.ReadByte() != 0; prompt.Minimum = reader.ReadByte(); prompt.Maximum = reader.ReadByte(); int count = reader.ReadByte();
                        for (int index = 0; index < count; index++) prompt.Options.Add(new PromptOption { Code = reader.ReadInt32(), Controller = reader.ReadByte(), Location = reader.ReadByte(), Sequence = reader.ReadByte(), Position = reader.ReadByte(), Value = index });
                    }
                    else if (prompt.Message == 18)
                    {
                        prompt.Player = reader.ReadByte(); prompt.Minimum = reader.ReadByte(); prompt.Mask = ~reader.ReadInt32();
                    }
                    else if (prompt.Message == 19)
                    {
                        prompt.Player = reader.ReadByte(); prompt.Sum = reader.ReadInt32(); prompt.Mask = reader.ReadByte();
                    }
                    else if (prompt.Message == 23)
                    {
                        prompt.Mask = reader.ReadByte(); prompt.Player = reader.ReadByte(); prompt.Sum = reader.ReadInt32(); prompt.Minimum = reader.ReadByte(); prompt.Maximum = reader.ReadByte();
                        for (int group = 0; group < 2; group++)
                        {
                            int count = reader.ReadByte();
                            for (int index = 0; index < count; index++)
                            {
                                var option = new PromptOption { Code = reader.ReadInt32(), Controller = reader.ReadByte(), Location = reader.ReadByte(), Sequence = reader.ReadByte(), Description = reader.ReadInt32(), Value = index };
                                (group == 0 ? prompt.Mandatory : prompt.Options).Add(option);
                            }
                        }
                    }
                    else throw new InvalidDataException("Unsupported waiting message " + prompt.Message);
                    if (stream.Position != stream.Length) throw new InvalidDataException("Trailing prompt bytes");
                    return prompt;
                }
            }
            catch (EndOfStreamException ex) { throw new InvalidDataException("Truncated prompt", ex); }
        }
    }
}
