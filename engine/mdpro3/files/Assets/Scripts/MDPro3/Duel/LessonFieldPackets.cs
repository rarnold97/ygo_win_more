using System;
using System.IO;
using System.Runtime.InteropServices;
using Percy;

namespace MDPro3.Lessons
{
    // Produces the same public-field updates as the native local duel wrapper.
    internal static class LessonFieldPackets
    {
        internal static void Start(IntPtr duel, Action<byte[]> receive)
        {
            IntPtr buffer = Marshal.AllocHGlobal(262144);
            try
            {
                int length = Dll.query_field_info(duel, buffer);
                if (length <= 0 || length > 262144) throw new InvalidDataException("Invalid field information length");
                byte[] packet = new byte[length];
                Marshal.Copy(buffer, packet, 0, length);
                if (packet[0] != 162) throw new InvalidDataException("Invalid field information packet");
                receive(packet);
            }
            finally { Marshal.FreeHGlobal(buffer); }
            Refresh(duel, receive);
        }

        internal static void Event(IntPtr duel, Action<byte[]> receive, byte[] bytes, int offset, int size)
        {
            byte[] packet = new byte[size];
            Array.Copy(bytes, offset, packet, 0, size);
            if (packet[0] == 33 && packet[1] == 1) Array.Clear(packet, 3, packet.Length - 3);
            if (packet[0] == 50 && ((packet[10] & 3) != 0 || (packet[12] & 10) != 0))
                Array.Clear(packet, 1, 4);
            receive(packet);
            switch (packet[0])
            {
                case 61: case 63: case 73: case 74: case 75: case 76:
                    Refresh(duel, receive);
                    break;
            }
        }

        private static void Refresh(IntPtr duel, Action<byte[]> receive)
        {
            IntPtr buffer = Marshal.AllocHGlobal(262144);
            try
            {
                // Opponent hand, deck, extra and banished cards are never queried.
                int[] locations = { 4, 8, 16, 2, 64, 32 };
                foreach (int location in locations)
                for (int player = 0; player < 2; player++)
                {
                    if (player == 1 && (location == 2 || location == 64 || location == 32)) continue;
                    int flag = location == 4 ? 0x91fff : location == 8 ? 0x681fff : location == 2 ? 0x181fff : 0x81fff;
                    int length = Dll.query_field_card(duel, (byte)player, (byte)location, flag, buffer, 0);
                    if (length < 0 || length > 262144) throw new InvalidDataException("Invalid field query length");
                    byte[] raw = new byte[length]; Marshal.Copy(buffer, raw, 0, length);
                    using (var stream = new MemoryStream())
                    using (var writer = new BinaryWriter(stream))
                    {
                        writer.Write((byte)6); writer.Write((byte)player); writer.Write((byte)location);
                        if (player == 1 && (location == 4 || location == 8))
                        {
                            using (var reader = new BinaryReader(new MemoryStream(raw, false)))
                            for (int i = 0; i < (location == 4 ? 7 : 8); i++)
                            {
                                int size = reader.ReadInt32();
                                if (size < 4 || size - 4 > reader.BaseStream.Length - reader.BaseStream.Position) throw new InvalidDataException("Invalid field card query");
                                byte[] card = reader.ReadBytes(size - 4);
                                if (size > 4 && (card.Length < 12 || (card[11] & 10) != 0)) { writer.Write(8); writer.Write(0); }
                                else { writer.Write(size); writer.Write(card); }
                            }
                        }
                        else writer.Write(raw);
                        receive(stream.ToArray());
                    }
                }
            }
            finally { Marshal.FreeHGlobal(buffer); }
        }
    }
}
