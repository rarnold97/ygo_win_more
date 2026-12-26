using System;
using System.Collections.Generic;
using System.Data;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using Mono.Data.Sqlite;

namespace MDPro3.Lessons
{
    public enum CardSourceKind { Omega, Cdb }
    public sealed class CardSelection
    {
        public readonly string Locale;
        public readonly HashSet<int> Ids;
        // A null ID list selects the entire database; release selections must be explicit ID lists.
        public CardSelection(string locale, IEnumerable<int> ids)
        {
            if (string.IsNullOrWhiteSpace(locale)) throw new ArgumentException("A locale is required.");
            Locale = locale; Ids = ids == null ? null : new HashSet<int>(ids);
            if (Ids != null && Ids.Any(id => id <= 0)) throw new ArgumentException("IDs must be positive.");
        }
        public bool Includes(int id) => Ids == null || Ids.Contains(id);
    }
    public sealed class CardRecord
    {
        public int Id, Alias, Attack, Defense;
        public long Ot, Type, Race, Attribute, Category;
        public uint Level;
        public ushort[] SetCodes;
        public string Name, Text, Locale, Source, Revision, Digest, PackageDigest, PackageEntry;
        public string[] Effects;
    }
    public sealed class SourceReport
    {
        public readonly Dictionary<int, CardRecord> Records = new Dictionary<int, CardRecord>();
        public readonly List<string> Diagnostics = new List<string>();
        public readonly HashSet<int> Conflicts = new HashSet<int>();
        // Exact data IDs observed even when their row cannot be normalized.
        public readonly HashSet<int> ObservedIds = new HashSet<int>();
        public string Locale;
        public bool IsReadable;
    }
    public interface ICardSource { SourceReport Inspect(CardSelection selection); }

    public sealed class SqliteCardSource : ICardSource
    {
        private readonly string path, revision, locale;
        private readonly CardSourceKind kind;
        public SqliteCardSource(string path, CardSourceKind kind, string revision, string locale)
        {
            if (string.IsNullOrWhiteSpace(path) || string.IsNullOrWhiteSpace(revision) || string.IsNullOrWhiteSpace(locale)) throw new ArgumentException("Source, revision and declared locale are required.");
            if (!Enum.IsDefined(typeof(CardSourceKind), kind)) throw new ArgumentException("Unknown source encoding.");
            this.path = path; this.kind = kind; this.revision = revision; this.locale = locale;
        }
        private static byte[] ConvertHex(string hex)
        {
            byte[] result = new byte[hex.Length / 2];
            for (int i = 0; i < result.Length; i++) result[i] = Convert.ToByte(hex.Substring(i * 2, 2), 16);
            return result;
        }
        public SourceReport Inspect(CardSelection selection)
        {
            if (selection == null) throw new ArgumentNullException(nameof(selection));
            var report = new SourceReport { Locale = selection.Locale };
            if (!string.Equals(locale, selection.Locale, StringComparison.Ordinal)) { report.Diagnostics.Add("locale-mismatch"); return report; }
            string snapshot = null;
            try
            {
                if (!File.Exists(path)) { report.Diagnostics.Add("missing-source"); return report; }
                if (File.Exists(path + "-wal") || File.Exists(path + "-journal")) { report.Diagnostics.Add("active-sqlite-journal-unsupported"); return report; }
                // SQLite may need writable sidecars merely to open a WAL-format header. Only
                // the bounded disposable snapshot is opened read/write; source stays read-only.
                snapshot = Path.GetTempFileName();
                const long maximumBytes = 512L * 1024 * 1024;
                using (var input = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var output = File.Open(snapshot, FileMode.Truncate, FileAccess.Write, FileShare.None))
                {
                    byte[] buffer = new byte[65536]; long total = 0; int count;
                    while ((count = input.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        total += count; if (total > maximumBytes) throw new IOException("source exceeds snapshot limit");
                        output.Write(buffer, 0, count);
                    }
                }
                string digest;
                using (var stream = File.OpenRead(snapshot))
                using (var hash = SHA256.Create()) digest = BitConverter.ToString(hash.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
                var builder = new SqliteConnectionStringBuilder { DataSource = snapshot, ReadOnly = false, FailIfMissing = true, Pooling = false };
                using (var connection = new SqliteConnection(builder.ConnectionString))
                {
                    connection.Open();
                    using (var command = connection.CreateCommand()) { command.CommandText = "PRAGMA query_only=ON"; command.ExecuteNonQuery(); command.CommandText = "PRAGMA encoding"; if (!string.Equals(Convert.ToString(command.ExecuteScalar()), "UTF-8", StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Unsupported SQLite encoding."); }
                    using (var tx = connection.BeginTransaction(true))
                    {
                        var texts = new Dictionary<int, (string name, string text, string[] effects)>();
                        var badText = new HashSet<int>();
                        using (var cmd = connection.CreateCommand())
                        {
                            cmd.Transaction = tx;
                            var effectNames = new List<string>();
                            cmd.CommandText = "PRAGMA table_info(texts)";
                            using (var schema = cmd.ExecuteReader()) while (schema.Read()) {
                                string col = schema.GetString(1);
                                if (col.StartsWith("str", StringComparison.Ordinal) && int.TryParse(col.Substring(3), out int n) && n >= 1 && n <= 16 && col == "str" + n) effectNames.Add(col);
                            }
                            cmd.CommandText = "SELECT *, typeof(id) AS __idtype, typeof(name) AS __nametype, typeof(\"desc\") AS __desctype" + string.Concat(effectNames.Select(n => ", typeof(" + n + ") AS __type_" + n)) + ", hex(CAST(name AS BLOB)) AS __namebytes, hex(CAST(\"desc\" AS BLOB)) AS __descbytes" + string.Concat(effectNames.Select(n => ", hex(CAST(" + n + " AS BLOB)) AS __bytes_" + n)) + " FROM texts";
                            using (var reader = cmd.ExecuteReader())
                            {
                                int idCol = reader.GetOrdinal("id"), nameCol = reader.GetOrdinal("name"), textCol = reader.GetOrdinal("desc");
                                var effectCols = new List<int>();
                                for (int i = 0; i < reader.FieldCount; i++)
                                    if (reader.GetName(i).StartsWith("str", StringComparison.Ordinal) && int.TryParse(reader.GetName(i).Substring(3), out int n) && n >= 1 && n <= 16) effectCols.Add(i);
                                effectCols.Sort((a,b) => int.Parse(reader.GetName(a).Substring(3)).CompareTo(int.Parse(reader.GetName(b).Substring(3))));
                                while (reader.Read())
                                {
                                    int id = 0;
                                    try {
                                        if (reader.GetString(reader.GetOrdinal("__idtype")) != "integer") throw new FormatException();
                                        id = checked((int)Convert.ToInt64(reader.GetValue(idCol)));
                                        if (id <= 0 || !selection.Includes(id)) continue;
                                        if (texts.ContainsKey(id) || badText.Contains(id)) { texts.Remove(id); badText.Add(id); report.Conflicts.Add(id); report.Diagnostics.Add("duplicate-text:" + id); continue; }
                                        if (reader.GetString(reader.GetOrdinal("__nametype")) != "text" || reader.GetString(reader.GetOrdinal("__desctype")) != "text" || !(reader.GetValue(nameCol) is string name) || string.IsNullOrWhiteSpace(name) || !(reader.GetValue(textCol) is string text)) { badText.Add(id); report.Diagnostics.Add("invalid-text:" + id); continue; }
                                        var utf8 = new UTF8Encoding(false, true);
                                        if (utf8.GetString(ConvertHex(reader.GetString(reader.GetOrdinal("__namebytes")))) != name || utf8.GetString(ConvertHex(reader.GetString(reader.GetOrdinal("__descbytes")))) != text) throw new FormatException();
                                        var effects = Enumerable.Repeat("", 16).ToArray();
                                        foreach (int i in effectCols) {
                                            string col = reader.GetName(i); string storage = reader.GetString(reader.GetOrdinal("__type_" + col));
                                            if (storage != "null" && storage != "text") throw new FormatException();
                                            effects[int.Parse(col.Substring(3)) - 1] = reader.IsDBNull(i) ? "" : utf8.GetString(ConvertHex(reader.GetString(reader.GetOrdinal("__bytes_" + col))));
                                        }
                                        if (effects.Any(e => e == null)) { badText.Add(id); report.Diagnostics.Add("invalid-effects:" + id); continue; }
                                        texts.Add(id, (name, text, effects));
                                    } catch (Exception ex) when (ex is FormatException || ex is InvalidCastException || ex is OverflowException || ex is DecoderFallbackException) { if (id > 0) { if (texts.Remove(id)) report.Conflicts.Add(id); badText.Add(id); } report.Diagnostics.Add("invalid-text"); }
                                }
                            }
                        }
                        var seen = new HashSet<int>();
                        using (var cmd = connection.CreateCommand())
                        {
                            cmd.Transaction = tx; cmd.CommandText = "SELECT id,ot,alias,setcode,type,atk,def,level,race,attribute,category,typeof(id),typeof(ot),typeof(alias),typeof(setcode),typeof(type),typeof(atk),typeof(def),typeof(level),typeof(race),typeof(attribute),typeof(category) FROM datas";
                            using (var reader = cmd.ExecuteReader()) while (reader.Read())
                            {
                                int id = 0;
                                try
                                {
                                    // Record identity before validating payload, so malformed duplicates are still conflicts.
                                    if (reader.GetString(11) != "integer") throw new FormatException();
                                    id = checked((int)Convert.ToInt64(reader.GetValue(0))); if (id <= 0) throw new FormatException();
                                    if (!selection.Includes(id)) continue;
                                    report.ObservedIds.Add(id);
                                    if (!seen.Add(id)) { report.Records.Remove(id); report.Conflicts.Add(id); report.Diagnostics.Add("duplicate-data:" + id); continue; }
                                    // SQLite providers can coerce malformed storage classes based on declared affinity.
                                    foreach (int i in new[]{0,1,2,4,5,6,7,8,9,10}) if (reader.GetString(11 + i) != "integer") throw new FormatException();
                                    string setType = reader.GetString(14);
                                    if (kind == CardSourceKind.Omega ? setType != "blob" && setType != "null" : setType != "integer") throw new FormatException();
                                    long[] values = new long[11];
                                    foreach (int i in new[]{0,1,2,4,5,6,7,8,9,10})
                                    { object value = reader.GetValue(i); if (!(value is long) && !(value is int)) throw new FormatException(); values[i] = Convert.ToInt64(value); }
                                    if (values[1] < 0 || values[1] > int.MaxValue || values[2] < 0 || values[4] < 0 || values[4] > uint.MaxValue || values[8] < 0 || values[8] > int.MaxValue || values[9] < 0 || values[9] > int.MaxValue || values[7] < int.MinValue || values[7] > uint.MaxValue) throw new FormatException();
                                    uint packedLevel = unchecked((uint)values[7]);
                                    if ((packedLevel & 0x0000ff00U) != 0 || ((values[4] & 0x4000000L) != 0 && (values[6] < 0 || (values[6] & ~0x1efL) != 0))) throw new FormatException();
                                    ushort[] codes;
                                    object raw = reader.GetValue(3);
                                    if (kind == CardSourceKind.Omega)
                                    {
                                        if (raw == DBNull.Value) raw = new byte[0];
                                        if (!(raw is byte[] bytes) || bytes.Length % 2 != 0) throw new FormatException();
                                        var list = new List<ushort>();
                                        for (int i = 0; i < bytes.Length; i += 2) { ushort code = (ushort)(bytes[i] | bytes[i + 1] << 8); if (code != 0) list.Add(code); }
                                        codes = list.ToArray();
                                    }
                                    else
                                    {
                                        if (!(raw is long) && !(raw is int)) throw new FormatException();
                                        ulong packed = unchecked((ulong)Convert.ToInt64(raw)); var list = new List<ushort>();
                                        for (int i = 0; i < 4; i++) { ushort code = (ushort)(packed >> (i * 16)); if (code != 0) list.Add(code); }
                                        codes = list.ToArray();
                                    }
                                    if (!texts.TryGetValue(id, out var text) || badText.Contains(id)) { report.Diagnostics.Add("missing-text:" + id); continue; }
                                    report.Records.Add(id, new CardRecord { Id = id, Ot = values[1], Alias = checked((int)values[2]), SetCodes = codes, Type = values[4], Attack = checked((int)values[5]), Defense = checked((int)values[6]), Level = unchecked((uint)values[7]), Race = values[8], Attribute = values[9], Category = values[10], Name = text.name, Text = text.text, Effects = text.effects, Locale = selection.Locale, Source = kind.ToString(), Revision = revision, Digest = digest });
                                }
                                catch (Exception ex) when (ex is FormatException || ex is InvalidCastException || ex is OverflowException || ex is ArgumentException)
                                { if (id > 0) report.Records.Remove(id); report.Diagnostics.Add("invalid-data:" + id); }
                            }
                        }
                        foreach (int id in texts.Keys) if (!seen.Contains(id)) report.Diagnostics.Add("unmatched-text:" + id);
                        tx.Commit();
                    }
                }
                // A changing file cannot be attributed reliably to the earlier digest.
                string after;
                using (var stream = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var hash = SHA256.Create()) after = BitConverter.ToString(hash.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
                if (after != digest || File.Exists(path + "-wal") || File.Exists(path + "-journal")) { report.Records.Clear(); report.Diagnostics.Add("source-changed-during-read"); }
                else report.IsReadable = true;
            }
            catch (SqliteException ex)
            { report.Records.Clear(); report.Diagnostics.Add("sqlite-error:" + (int)ex.ErrorCode); }
            catch (Exception ex) when (ex is IOException || ex is InvalidDataException || ex is UnauthorizedAccessException || ex is IndexOutOfRangeException || ex is ArgumentException)
            { report.Records.Clear(); report.Diagnostics.Add("unreadable-or-incompatible:" + ex.GetType().Name); }
            finally
            {
                if (snapshot != null)
                    foreach (string suffix in new[] { "", "-wal", "-shm", "-journal" })
                        try { File.Delete(snapshot + suffix); }
                        catch (IOException) { report.Diagnostics.Add("snapshot-cleanup-failed"); }
                        catch (UnauthorizedAccessException) { report.Diagnostics.Add("snapshot-cleanup-failed"); }
            }
            return report;
        }
    }
    public sealed class ExpansionCardSource : ICardSource
    {
        private readonly string[] files;
        private readonly string revision, locale;
        public ExpansionCardSource(IEnumerable<string> cdbFiles, string revision, string locale)
        {
            if (cdbFiles == null) throw new ArgumentNullException(nameof(cdbFiles));
            if (string.IsNullOrWhiteSpace(revision) || string.IsNullOrWhiteSpace(locale)) throw new ArgumentException("Revision and declared locale are required.");
            files = cdbFiles.ToArray(); this.revision = revision; this.locale = locale;
        }
        public SourceReport Inspect(CardSelection selection)
        {
            var result = new SourceReport { Locale = selection.Locale, IsReadable = true };
            foreach (string file in files)
            {
                var reports = new List<SourceReport>();
                if (file.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) || file.EndsWith(".ypk", StringComparison.OrdinalIgnoreCase))
                {
                    try
                    {
                        using (var input = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read))
                        using (var archive = new ZipArchive(input, ZipArchiveMode.Read, true))
                        {
                            if (input.Length > 256L * 1024 * 1024) throw new InvalidDataException();
                            string packageDigest;
                            input.Position = 0;
                            using (var hash = SHA256.Create()) { packageDigest = BitConverter.ToString(hash.ComputeHash(input)).Replace("-", "").ToLowerInvariant(); input.Position = 0; }
                            long total = 0; var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                            if (archive.Entries.Count > 256) throw new InvalidDataException();
                            foreach (var entry in archive.Entries)
                            {
                                string name = entry.FullName.Replace('\\', '/');
                                if (name.StartsWith("/", StringComparison.Ordinal) || name.Split('/').Any(part => part == ".." || part == ".") || name.Contains(":") || name.Any(char.IsControl) || !names.Add(name)) throw new InvalidDataException();
                                if (entry.Length < 0 || entry.Length > 64L * 1024 * 1024 || (total += entry.Length) > 256L * 1024 * 1024) throw new InvalidDataException();
                            }
                            foreach (var entry in archive.Entries.Where(e => e.FullName.EndsWith(".cdb", StringComparison.OrdinalIgnoreCase)))
                            {
                                string temp = Path.GetTempFileName();
                                try {
                                    using (var source = entry.Open()) using (var target = File.Open(temp, FileMode.Truncate, FileAccess.Write, FileShare.None)) {
                                        var buffer = new byte[65536]; long count = 0; int n;
                                        while ((n = source.Read(buffer, 0, buffer.Length)) > 0) { count += n; if (count > entry.Length || count > 64L * 1024 * 1024) throw new InvalidDataException(); target.Write(buffer, 0, n); }
                                        if (count != entry.Length) throw new InvalidDataException();
                                    }
                                    var report = new SqliteCardSource(temp, CardSourceKind.Cdb, revision, locale).Inspect(selection);
                                    if (!report.IsReadable) throw new InvalidDataException();
                                    foreach (var card in report.Records.Values) { card.Source = "package"; card.PackageDigest = packageDigest; card.PackageEntry = entry.FullName; }
                                    reports.Add(report);
                                } finally { File.Delete(temp); }
                            }
                            if (reports.Count == 0) throw new InvalidDataException();
                            input.Position = 0;
                            using (var hash = SHA256.Create()) if (BitConverter.ToString(hash.ComputeHash(input)).Replace("-", "").ToLowerInvariant() != packageDigest) throw new InvalidDataException();
                        }
                    }
                    catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException || ex is InvalidDataException || ex is ArgumentException)
                    { result.Records.Clear(); result.Conflicts.Clear(); result.ObservedIds.Clear(); result.IsReadable = false; result.Diagnostics.Add("invalid-package"); return result; }
                }
                else reports.Add(new SqliteCardSource(file, CardSourceKind.Cdb, revision, locale).Inspect(selection));
                foreach (var next in reports) {
                result.IsReadable &= next.IsReadable;
                result.Diagnostics.AddRange(next.Diagnostics);
                foreach (int id in next.ObservedIds)
                    if (!result.ObservedIds.Add(id)) { result.Records.Remove(id); result.Conflicts.Add(id); result.Diagnostics.Add("duplicate-expansion:" + id); }
                foreach (int id in next.Conflicts) { result.Records.Remove(id); result.Conflicts.Add(id); }
                foreach (var row in next.Records)
                {
                    if (result.Conflicts.Contains(row.Key) || result.Records.ContainsKey(row.Key))
                    { result.Records.Remove(row.Key); result.Conflicts.Add(row.Key); result.Diagnostics.Add("duplicate-expansion:" + row.Key); }
                    else result.Records.Add(row.Key, row.Value);
                }
                }
            }
            return result;
        }
    }
    public sealed class CardDifference
    {
        public int Id;
        public string Status;
        public readonly List<string> Fields = new List<string>();
        public bool RequiresReplacement => Status == "changed";
    }
    public static class CardComparison
    {
        // Orders come from a separately trusted release manifest, never from the provider itself.
        public static string CompareReleaseOrder(long? installedOrder, long? candidateOrder)
        {
            if (!installedOrder.HasValue || !candidateOrder.HasValue) return "unknown";
            return candidateOrder.Value < installedOrder.Value ? "downgrade" : candidateOrder.Value > installedOrder.Value ? "upgrade" : "same";
        }
        public static List<CardDifference> Compare(SourceReport installed, SourceReport candidate)
        {
            if (installed == null || candidate == null) throw new ArgumentNullException();
            if (!installed.IsReadable || !candidate.IsReadable) throw new InvalidOperationException("Cannot compare unreadable or incomplete sources.");
            var result = new List<CardDifference>();
            var ids = new SortedSet<int>(installed.Records.Keys); ids.UnionWith(candidate.Records.Keys); ids.UnionWith(installed.Conflicts); ids.UnionWith(candidate.Conflicts);
            foreach (int id in ids)
            {
                var item = new CardDifference { Id = id };
                if (installed.Conflicts.Contains(id) || candidate.Conflicts.Contains(id)) item.Status = "conflict";
                else if (!installed.Records.TryGetValue(id, out var a)) item.Status = "added";
                else if (!candidate.Records.TryGetValue(id, out var b)) item.Status = "retained";
                else
                {
                    if (a.Alias != b.Alias) item.Fields.Add("alias");
                    if (a.Ot != b.Ot) item.Fields.Add("ot");
                    if (!a.SetCodes.SequenceEqual(b.SetCodes)) item.Fields.Add("setcode");
                    if (a.Type != b.Type) item.Fields.Add("type");
                    if (a.Attack != b.Attack) item.Fields.Add("attack");
                    if (a.Defense != b.Defense) item.Fields.Add("defense");
                    if (a.Level != b.Level) item.Fields.Add("level");
                    if (a.Race != b.Race) item.Fields.Add("race");
                    if (a.Attribute != b.Attribute) item.Fields.Add("attribute");
                    if (a.Category != b.Category) item.Fields.Add("category");
                    if (a.Locale != b.Locale) item.Fields.Add("locale");
                    else { if (a.Name != b.Name) item.Fields.Add("name"); if (a.Text != b.Text) item.Fields.Add("text"); if (!a.Effects.SequenceEqual(b.Effects)) item.Fields.Add("effects"); }
                    item.Status = item.Fields.Count == 0 ? "unchanged" : "changed";
                }
                result.Add(item);
            }
            return result;
        }
    }
    public sealed class CardDependencyEvidence
    {
        // Supplied by a separately reviewed manifest. This never executes or validates scripts.
        public readonly HashSet<int> ScriptedIds = new HashSet<int>();
        public readonly HashSet<int> NoIndividualScriptIds = new HashSet<int>();
        public readonly HashSet<string> AvailableHelpers = new HashSet<string>();
        public readonly Dictionary<int, string[]> RequiredHelpers = new Dictionary<int, string[]>();
        public readonly Dictionary<int, int[]> RequiredCards = new Dictionary<int, int[]>();
        public bool TrustedAndCompatible;
        public List<string> Diagnose(int id, ISet<int> availableCards)
        {
            var result = new List<string>();
            if (!TrustedAndCompatible) result.Add("unverified-script-set");
            if (!ScriptedIds.Contains(id) && !NoIndividualScriptIds.Contains(id)) result.Add("missing-script:" + id);
            if (RequiredHelpers.TryGetValue(id, out var helpers)) foreach (string helper in helpers) if (!AvailableHelpers.Contains(helper)) result.Add("missing-helper:" + helper);
            if (RequiredCards.TryGetValue(id, out var cards)) foreach (int card in cards) if (!availableCards.Contains(card)) result.Add("missing-card:" + card);
            return result;
        }
    }
    public static class CardCatalog
    {
        public static string Export(SourceReport source, string revision)
        {
            if (source == null || string.IsNullOrWhiteSpace(revision)) throw new ArgumentException("Source and revision are required.");
            var json = new StringBuilder();
            json.Append("{\"format\":\"ygolesson-catalog\",\"version\":1,\"locale\":").Append(Quote(source.Locale)).Append(",\"revision\":").Append(Quote(revision)).Append(",\"cards\":[");
            bool first = true;
            foreach (var row in source.Records.OrderBy(pair => pair.Key))
            {
                if (!first) json.Append(','); first = false;
                var card = row.Value;
                json.Append("{\"passcode\":").Append(card.Id).Append(",\"name\":").Append(Quote(card.Name)).Append(",\"text\":").Append(Quote(card.Text)).Append(",\"availability\":\"catalog-only\"}");
            }
            return json.Append("]}").ToString();
        }
        private static string Quote(string value)
        {
            if (value == null) return "null";
            var result = new StringBuilder("\"");
            foreach (char c in value)
            {
                switch (c)
                {
                    case '"': result.Append("\\\""); break;
                    case '\\': result.Append("\\\\"); break;
                    case '\b': result.Append("\\b"); break;
                    case '\f': result.Append("\\f"); break;
                    case '\n': result.Append("\\n"); break;
                    case '\r': result.Append("\\r"); break;
                    case '\t': result.Append("\\t"); break;
                    default: if (c < 32 || char.IsSurrogate(c)) result.Append("\\u").Append(((int)c).ToString("x4")); else result.Append(c); break;
                }
            }
            return result.Append('"').ToString();
        }
    }
}
