using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using Percy;

namespace MDPro3.Lessons
{
    public sealed class HandTestDuel : IDisposable
    {
        private static HandTestDuel owner;
        private readonly string root, firstYdk, secondYdk;
        private readonly bool ordered;
        private readonly Action<byte[]> receive;
        private LessonResources resources;
        private Ygopro wrapper;
        private IntPtr duel;
        private bool waiting, disposed;

        public HandTestDuel(string root, string firstYdk, string secondYdk, bool ordered, Action<byte[]> receive)
        {
            this.root = root ?? throw new ArgumentNullException(nameof(root));
            this.firstYdk = firstYdk ?? throw new ArgumentNullException(nameof(firstYdk));
            this.secondYdk = secondYdk ?? throw new ArgumentNullException(nameof(secondYdk));
            this.ordered = ordered;
            this.receive = receive ?? throw new ArgumentNullException(nameof(receive));
            if (owner != null) throw new InvalidOperationException("Another hand test is active");
            owner = this;
        }

        public void Start()
        {
            if (disposed) throw new ObjectDisposedException(nameof(HandTestDuel));
            if (duel != IntPtr.Zero) throw new InvalidOperationException("Duel already started");
            var random = new Random();
            resources = new LessonResources(root);
            resources.Register();
            duel = Dll.create_duel((uint)random.Next(1, int.MaxValue));
            if (duel == IntPtr.Zero) throw new InvalidOperationException("Could not create duel");
            for (int seat = 0; seat < 2; seat++)
            {
                var main = new List<uint>(); var extra = new List<uint>(); var side = new List<uint>();
                List<uint> section = null;
                foreach (string line in File.ReadAllLines(seat == 0 ? firstYdk : secondYdk))
                {
                    string value = line.Trim();
                    if (value == "#main") { section = main; continue; }
                    if (value == "#extra") { section = extra; continue; }
                    if (value == "!side") { section = side; continue; }
                    if (value.Length == 0 || value.StartsWith("#created by", StringComparison.OrdinalIgnoreCase)) continue;
                    if (section == null || !uint.TryParse(value, out uint code) || code == 0) throw new InvalidDataException("Invalid YDK line: " + value);
                    section.Add(code);
                }
                if (main.Count < 5 || main.Count > 60 || extra.Count > 15 || side.Count > 15) throw new InvalidDataException("Invalid YDK deck size");
                if (!ordered) for (int i = main.Count - 1; i > 0; i--) { int j = random.Next(i + 1); uint card = main[i]; main[i] = main[j]; main[j] = card; }
                Dll.set_player_info(duel, seat, 8000, 5, 1);
                foreach (uint code in main.AsEnumerable().Reverse()) Dll.new_card(duel, code, (byte)seat, (byte)seat, 1, 0, 8);
                foreach (uint code in extra) Dll.new_card(duel, code, (byte)seat, (byte)seat, 64, 0, 8);
            }
            resources.ThrowIfFailed();
            Dll.start_duel(duel, 0);
            resources.ThrowIfFailed();
            wrapper = new Ygopro(duel, receive);
            LessonFieldPackets.Start(duel, receive);
            wrapper.ProcessHandTest(() => waiting = true);
            resources.ThrowIfFailed();
        }

        public void Respond(byte[] response)
        {
            if (disposed || !waiting || wrapper == null) return;
            if (response == null || response.Length > 512) throw new ArgumentException("Invalid response", nameof(response));
            waiting = false;
            IntPtr buffer = Marshal.AllocHGlobal(512);
            try { byte[] padded = new byte[512]; Array.Copy(response, padded, response.Length); Marshal.Copy(padded, 0, buffer, 512); Dll.set_responseb(duel, buffer); }
            finally { Marshal.FreeHGlobal(buffer); }
            resources.ThrowIfFailed();
            wrapper.ProcessHandTest(() => waiting = true);
            resources.ThrowIfFailed();
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            wrapper?.ReleaseBorrowed();
            if (duel != IntPtr.Zero) { Dll.end_duel(duel); duel = IntPtr.Zero; }
            resources?.Dispose();
            if (owner == this) owner = null;
        }
    }
}
