using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;

namespace MDPro3.Lessons
{
    // Values are display-only; no gameplay card or script is touched.
    public sealed class OverlayEntry
    {
        public readonly int Id;
        public readonly string Locale, Text, Art, Provenance;
        public readonly DateTime CachedAt;
        public OverlayEntry(int id, string locale, string text, string art, string provenance, DateTime cachedAt)
        {
            if (id <= 0 || string.IsNullOrWhiteSpace(locale) || string.IsNullOrWhiteSpace(provenance))
                throw new ArgumentException("An exact ID, locale and provenance are required.");
            Id = id; Locale = locale; Text = text; Art = art; Provenance = provenance; CachedAt = cachedAt;
        }
    }

    public sealed class OverlaySelection
    {
        public string Text, Art, EngineText, TextProvenance, ArtProvenance;
        public TimeSpan? CacheAge, ArtCacheAge;
        public bool TextDiffers;
    }

    public sealed class RenderOverlayCache
    {
        private const long MaxCacheBytes = 10L * 1024 * 1024;
        private readonly Dictionary<(int, string), OverlayEntry> texts = new Dictionary<(int, string), OverlayEntry>();
        private readonly Dictionary<(int, string), OverlayEntry> arts = new Dictionary<(int, string), OverlayEntry>();
        public void Remember(OverlayEntry entry)
        {
            if (entry == null) throw new ArgumentNullException(nameof(entry));
            var key = (entry.Id, entry.Locale);
            if (entry.Text != null && (!texts.TryGetValue(key, out var oldText) || entry.CachedAt >= oldText.CachedAt)) texts[key] = entry;
            if (entry.Art != null && (!arts.TryGetValue(key, out var oldArt) || entry.CachedAt >= oldArt.CachedAt)) arts[key] = entry;
        }
        [DllImport("libc", SetLastError = true)]
        private static extern int chmod(string path, uint mode);

        // Caller explicitly chooses a private local cache path and only supplies approved entries.
        public void Save(string path)
        {
            if (string.IsNullOrWhiteSpace(path) || !Path.IsPathRooted(path)) throw new ArgumentException("A private absolute cache path is required.");
            string directory = Path.GetDirectoryName(path);
            string privateDirectory = Path.Combine(directory, ".lesson-overlay-" + Guid.NewGuid().ToString("N"));
            string temp = Path.Combine(privateDirectory, "cache");
            try
            {
                Directory.CreateDirectory(privateDirectory);
                if (chmod(privateDirectory, 448) != 0) throw new IOException("Cannot protect cache directory.");
                if (texts.Count + arts.Count > 10000) throw new InvalidDataException("Too many cache entries.");
                using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    if (chmod(temp, 384) != 0) throw new IOException("Cannot protect cache file.");
                    using (var writer = new BinaryWriter(stream, new System.Text.UTF8Encoding(false, true)))
                    {
                        writer.Write("MDPRO3-OVERLAY-1"); writer.Write(texts.Count + arts.Count);
                        foreach (var entry in texts.Values) WriteEntry(writer, entry, true);
                        foreach (var entry in arts.Values) WriteEntry(writer, entry, false);
                    }
                }
                if (new FileInfo(temp).Length > MaxCacheBytes) throw new InvalidDataException("Cache is too large.");
                if (File.Exists(path)) File.Replace(temp, path, null); else File.Move(temp, path);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); if (Directory.Exists(privateDirectory)) Directory.Delete(privateDirectory); }
        }
        private static void WriteEntry(BinaryWriter writer, OverlayEntry entry, bool text)
        {
            string value = text ? entry.Text : entry.Art;
            if (entry.Locale.Length > 100 || entry.Provenance.Length > 1000 || value.Length > 100000 ||
                (!text && (!Path.IsPathRooted(value) || value.Contains("://")))) throw new InvalidDataException("Unsafe cache entry.");
            writer.Write(text); writer.Write(entry.Id); writer.Write(entry.Locale); writer.Write(value); writer.Write(entry.Provenance); writer.Write(entry.CachedAt.ToBinary());
        }
        public void Load(string path)
        {
            var pending = new List<OverlayEntry>();
            using (var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (stream.Length > MaxCacheBytes) throw new InvalidDataException("Cache is too large.");
                using (var reader = new BinaryReader(stream, new System.Text.UTF8Encoding(false, true)))
                {
                    if (reader.ReadString() != "MDPRO3-OVERLAY-1") throw new InvalidDataException("Unknown cache format.");
                    int count = reader.ReadInt32(); if (count < 0 || count > 10000) throw new InvalidDataException("Invalid cache count.");
                    for (int i = 0; i < count; i++)
                    {
                        bool text = reader.ReadBoolean(); int id = reader.ReadInt32(); string locale = reader.ReadString(); string value = reader.ReadString(); string provenance = reader.ReadString(); var date = DateTime.FromBinary(reader.ReadInt64());
                        var entry = new OverlayEntry(id, locale, text ? value : null, text ? null : value, provenance, date);
                        using (var sink = new MemoryStream()) using (var validator = new BinaryWriter(sink)) WriteEntry(validator, entry, text);
                        pending.Add(entry);
                    }
                    if (stream.Position != stream.Length) throw new InvalidDataException("Trailing cache data.");
                }
            }
            foreach (var entry in pending) Remember(entry);
        }
        public OverlaySelection Select(int id, string locale, string engineText, string engineArt, DateTime now)
        {
            var result = new OverlaySelection { Text = engineText, EngineText = engineText, Art = engineArt,
                TextProvenance = "engine", ArtProvenance = "engine" };
            if (id <= 0 || string.IsNullOrWhiteSpace(locale)) return result;
            var key = (id, locale);
            if (texts.TryGetValue(key, out var text))
            {
                result.Text = text.Text; result.TextProvenance = text.Provenance;
                result.CacheAge = now - text.CachedAt; result.TextDiffers = text.Text != engineText;
            }
            if (arts.TryGetValue(key, out var art))
            {
                result.Art = art.Art; result.ArtProvenance = art.Provenance; result.ArtCacheAge = now - art.CachedAt;
            }
            return result;
        }
    }
}
