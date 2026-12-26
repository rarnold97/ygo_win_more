using System;
using NUnit.Framework;
using MDPro3.Lessons;

namespace MDPro3.Lessons.Tests
{
public class CardSourcesTests
{
    [Test]
    public void OverlayUsesExactIdAndLocaleAndPreservesIndependentFallbacks()
    {
        var cache = new RenderOverlayCache();
        var now = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        cache.Remember(new OverlayEntry(10, "en", "Omega", "local-art", "omega", now));
        var selected = cache.Select(10, "en", "Engine", "engine-art", now.AddHours(1));
        Assert.AreEqual("Omega", selected.Text);
        Assert.AreEqual("Engine", selected.EngineText);
        Assert.AreEqual("local-art", selected.Art);
        Assert.IsTrue(selected.TextDiffers);
        Assert.AreEqual(TimeSpan.FromHours(1), selected.CacheAge);
        Assert.AreEqual("Engine", cache.Select(11, "en", "Engine", "engine-art", now).Text);
        Assert.AreEqual("Engine", cache.Select(10, "ja", "Engine", "engine-art", now).Text);
        cache.Remember(new OverlayEntry(10, "en", null, "new-art", "omega", now));
        selected = cache.Select(10, "en", "Engine", "engine-art", now);
        Assert.AreEqual("Omega", selected.Text);
        Assert.AreEqual("new-art", selected.Art);
    }
}

public class DatabaseSourceTests
{
    private static string Database(bool omega, bool malformed = false)
    {
        string path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), Guid.NewGuid() + ".cdb");
        using (var connection = new Mono.Data.Sqlite.SqliteConnection("Data Source=" + path))
        {
            connection.Open();
            using (var cmd = connection.CreateCommand())
            {
                cmd.CommandText = "CREATE TABLE datas(id INTEGER,ot INTEGER,alias INTEGER,setcode " + (omega ? "BLOB" : "INTEGER") + ",type INTEGER,atk INTEGER,def INTEGER,level INTEGER,race INTEGER,attribute INTEGER,category INTEGER); CREATE TABLE texts(id INTEGER,name TEXT,desc TEXT,str1 TEXT);";
                cmd.ExecuteNonQuery();
                cmd.CommandText = "INSERT INTO datas VALUES(100,2,0,@setcode,1,1000,500,4,1,1,0); INSERT INTO texts VALUES(100,'Card','Text','Effect');";
                cmd.Parameters.AddWithValue("@setcode", omega ? (object)(malformed ? new byte[]{1} : new byte[]{0x34,0x12}) : 0x1234L);
                cmd.ExecuteNonQuery();
            }
        }
        return path;
    }
    [Test]
    public void SupportedSourcesNormalizeAndCompare()
    {
        var omega = Database(true); var cdb = Database(false);
        try {
            var selection = new CardSelection("en", new int[]{100});
            var a = new SqliteCardSource(omega, CardSourceKind.Omega, "r1", "en").Inspect(selection);
            var b = new SqliteCardSource(cdb, CardSourceKind.Cdb, "r2", "en").Inspect(selection);
            Assert.AreEqual(1, a.Records.Count); Assert.AreEqual(0x1234, (int)a.Records[100].SetCodes[0]);
            Assert.AreEqual(1, b.Records.Count);
            Assert.AreEqual("unchanged", CardComparison.Compare(b, a)[0].Status);
            Assert.IsTrue(CardCatalog.Export(b, "r2").Contains("\"passcode\":100"));
            var expansion = new ExpansionCardSource(new[]{cdb}, "r2", "en").Inspect(selection);
            Assert.AreEqual(1, expansion.Records.Count);
            Assert.AreEqual(0, new SqliteCardSource(cdb, CardSourceKind.Cdb, "r2", "en").Inspect(new CardSelection("en", new int[]{101})).Records.Count);
        } finally { System.IO.File.Delete(omega); System.IO.File.Delete(cdb); }
    }
    [Test]
    public void BadInputsReturnDiagnostics()
    {
        var invalid = Database(true, true); var unreadable = System.IO.Path.GetTempFileName();
        try {
            System.IO.File.WriteAllText(unreadable, "not a database");
            Assert.AreEqual(0, new SqliteCardSource(invalid, CardSourceKind.Omega, "r", "en").Inspect(new CardSelection("en", null)).Records.Count);
            Assert.IsTrue(new SqliteCardSource(invalid, CardSourceKind.Omega, "r", "en").Inspect(new CardSelection("en", null)).Diagnostics.Count > 0);
            Assert.IsTrue(new SqliteCardSource(unreadable, CardSourceKind.Omega, "r", "en").Inspect(new CardSelection("en", null)).Diagnostics.Count > 0);
        } finally { System.IO.File.Delete(invalid); System.IO.File.Delete(unreadable); }
    }
}

public class CardSourceEdgeTests
{
    private static string CreateDb()
    {
        string path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), Guid.NewGuid() + ".cdb");
        using (var connection = new Mono.Data.Sqlite.SqliteConnection("Data Source=" + path))
        {
            connection.Open(); using (var cmd = connection.CreateCommand()) {
                cmd.CommandText = "CREATE TABLE datas(id INTEGER,ot INTEGER,alias INTEGER,setcode INTEGER,type INTEGER,atk INTEGER,def INTEGER,level INTEGER,race INTEGER,attribute INTEGER,category INTEGER); CREATE TABLE texts(id INTEGER,name TEXT,desc TEXT,str1 TEXT); INSERT INTO datas VALUES(100,2,0,4660,1,1000,500,4,1,1,0); INSERT INTO texts VALUES(100,'Card','Text','Effect');";
                cmd.ExecuteNonQuery();
            }
        }
        return path;
    }
    private static void Execute(string path, string sql)
    {
        using (var c = new Mono.Data.Sqlite.SqliteConnection("Data Source=" + path)) { c.Open(); using (var cmd = c.CreateCommand()) { cmd.CommandText = sql; cmd.ExecuteNonQuery(); } }
    }
    [Test]
    public void DuplicateRowsAndLocaleMismatchAreNeverSelected()
    {
        var path = CreateDb();
        try {
            var source = new SqliteCardSource(path, CardSourceKind.Cdb, "r", "en");
            Assert.AreEqual("locale-mismatch", source.Inspect(new CardSelection("ja", null)).Diagnostics[0]);
            Execute(path, "INSERT INTO datas SELECT * FROM datas;");
            var report = source.Inspect(new CardSelection("en", null));
            Assert.AreEqual(0, report.Records.Count); Assert.IsTrue(report.Conflicts.Contains(100));
            Assert.AreEqual("conflict", CardComparison.Compare(report, report)[0].Status);
        } finally { System.IO.File.Delete(path); }
    }
    [Test]
    public void ComparisonsKeepInstalledRowsAndShowChangedFields()
    {
        var first = CreateDb(); var second = CreateDb();
        try {
            Execute(second, "UPDATE datas SET atk=2000; UPDATE texts SET name='A' || char(34) || 'B';");
            var selection = new CardSelection("en", null);
            var installed = new SqliteCardSource(first, CardSourceKind.Cdb, "a", "en").Inspect(selection);
            var candidate = new SqliteCardSource(second, CardSourceKind.Cdb, "b", "en").Inspect(selection);
            var change = CardComparison.Compare(installed, candidate)[0];
            Assert.AreEqual("changed", change.Status); Assert.IsTrue(change.RequiresReplacement);
            Assert.IsTrue(change.Fields.Contains("attack")); Assert.IsTrue(change.Fields.Contains("name"));
            Assert.IsTrue(CardCatalog.Export(candidate, "b").Contains("A\\\"B"));
            Execute(second, "DELETE FROM datas; DELETE FROM texts;");
            var empty = new SqliteCardSource(second, CardSourceKind.Cdb, "b", "en").Inspect(selection);
            Assert.IsTrue(empty.IsReadable); Assert.AreEqual("retained", CardComparison.Compare(installed, empty)[0].Status);
        } finally { System.IO.File.Delete(first); System.IO.File.Delete(second); }
    }
    [Test]
    public void HelpersAndTokensUseExplicitEvidence()
    {
        var evidence = new CardDependencyEvidence { TrustedAndCompatible = true };
        evidence.NoIndividualScriptIds.Add(101);
        evidence.RequiredHelpers[101] = new[]{"helper"};
        evidence.RequiredCards[101] = new[]{102};
        var diagnostics = evidence.Diagnose(101, new System.Collections.Generic.HashSet<int>{101});
        Assert.IsTrue(diagnostics.Contains("missing-helper:helper"));
        Assert.IsTrue(diagnostics.Contains("missing-card:102"));
        Assert.IsTrue(!diagnostics.Contains("missing-script:101"));
        Assert.IsTrue(evidence.Diagnose(100, new System.Collections.Generic.HashSet<int>()).Contains("missing-script:100"));
    }
    [Test]
    public void InvalidPackedFieldAndDuplicateExpansionAreRejected()
    {
        var path = CreateDb();
        try {
            var selection = new CardSelection("en", null);
            var duplicate = new ExpansionCardSource(new[]{path, path}, "r", "en").Inspect(selection);
            Assert.AreEqual(0, duplicate.Records.Count); Assert.IsTrue(duplicate.Conflicts.Contains(100));
            Execute(path, "UPDATE datas SET setcode='bad';");
            var report = new SqliteCardSource(path, CardSourceKind.Cdb, "r", "en").Inspect(selection);
            Assert.AreEqual(0, report.Records.Count); Assert.IsTrue(report.Diagnostics.Count > 0);
        } finally { System.IO.File.Delete(path); }
    }
    [Test]
    public void ExactTextIdsSparseEffectsAndNumericBounds()
    {
        var path = CreateDb();
        try {
            Execute(path, "ALTER TABLE texts ADD COLUMN str2 TEXT; UPDATE texts SET str1=NULL,str2='Second';");
            var src = new SqliteCardSource(path, CardSourceKind.Cdb, "r", "en");
            var row = src.Inspect(new CardSelection("en", null)).Records[100];
            Assert.AreEqual(16, row.Effects.Length); Assert.AreEqual("", row.Effects[0]); Assert.AreEqual("Second", row.Effects[1]);
            Execute(path, "UPDATE texts SET id=100.25;");
            Assert.AreEqual(0, src.Inspect(new CardSelection("en", null)).Records.Count);
            Execute(path, "UPDATE texts SET id=100,name=CAST(x'80' AS TEXT);");
            Assert.AreEqual(0, src.Inspect(new CardSelection("en", null)).Records.Count);
            Execute(path, "UPDATE texts SET name='Card'; UPDATE datas SET race=4294967296;");
            Assert.AreEqual(0, src.Inspect(new CardSelection("en", null)).Records.Count);
            Execute(path, "UPDATE datas SET race=1,level=256;");
            Assert.AreEqual(0, src.Inspect(new CardSelection("en", null)).Records.Count);
            Execute(path, "UPDATE datas SET level=4,type=67108864,def=16;");
            Assert.AreEqual(0, src.Inspect(new CardSelection("en", null)).Records.Count);
        } finally { System.IO.File.Delete(path); }
    }
    [Test]
    public void UnsupportedDatabaseEncodingIsRejected()
    {
        var path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), Guid.NewGuid() + ".cdb");
        try {
            Execute(path, "PRAGMA encoding='UTF-16le'; CREATE TABLE test (x TEXT);");
            var report = new SqliteCardSource(path, CardSourceKind.Cdb, "r", "en").Inspect(new CardSelection("en", null));
            Assert.AreEqual(0, report.Records.Count); Assert.IsTrue(report.Diagnostics.Count > 0);
        } finally { System.IO.File.Delete(path); }
    }
    [Test]
    public void PackageReadsCdbAndPersistentOverlaySurvivesRestart()
    {
        var path = CreateDb(); var zip = path + ".zip"; var cachePath = path + ".cache";
        try {
            using (var archive = System.IO.Compression.ZipFile.Open(zip, System.IO.Compression.ZipArchiveMode.Create))
                System.IO.Compression.ZipFileExtensions.CreateEntryFromFile(archive, path, "cards.cdb");
            var result = new ExpansionCardSource(new[]{zip}, "r", "en").Inspect(new CardSelection("en", null));
            Assert.AreEqual(1, result.Records.Count); Assert.AreEqual("cards.cdb", result.Records[100].PackageEntry);
            System.IO.File.Delete(zip);
            using (var archive = System.IO.Compression.ZipFile.Open(zip, System.IO.Compression.ZipArchiveMode.Create)) archive.CreateEntry("../bad.cdb");
            Assert.AreEqual(0, new ExpansionCardSource(new[]{zip}, "r", "en").Inspect(new CardSelection("en", null)).Records.Count);
            var cache = new RenderOverlayCache();
            cache.Remember(new OverlayEntry(100, "en", "saved", null, "user", DateTime.UtcNow));
            cache.Save(cachePath);
            var restored = new RenderOverlayCache(); restored.Load(cachePath);
            Assert.AreEqual("saved", restored.Select(100, "en", "engine", null, DateTime.UtcNow).Text);
            Assert.AreEqual("engine", restored.Select(100, "ja", "engine", null, DateTime.UtcNow).Text);
            System.IO.File.WriteAllText(cachePath, "bad");
            try { restored.Load(cachePath); } catch (System.IO.IOException) { } catch (System.FormatException) { }
            Assert.AreEqual("saved", restored.Select(100, "en", "engine", null, DateTime.UtcNow).Text);
        } finally { System.IO.File.Delete(path); System.IO.File.Delete(zip); System.IO.File.Delete(cachePath); }
    }

    [Test]
    public void PackagedDatabasePreservesDuplicateDiagnosticsAndOtherRows()
    {
        var path = CreateDb(); var zip = path + ".zip";
        try {
            Execute(path, "INSERT INTO datas SELECT * FROM datas; INSERT INTO datas VALUES(101,2,0,0,1,100,100,4,1,1,0); INSERT INTO texts VALUES(101,'Other','Text','');");
            using (var archive = System.IO.Compression.ZipFile.Open(zip, System.IO.Compression.ZipArchiveMode.Create))
                System.IO.Compression.ZipFileExtensions.CreateEntryFromFile(archive, path, "cards.cdb");
            var result = new ExpansionCardSource(new[]{zip}, "r", "en").Inspect(new CardSelection("en", null));
            Assert.IsTrue(result.Conflicts.Contains(100));
            Assert.IsTrue(result.Diagnostics.Contains("duplicate-data:100"));
            Assert.AreEqual(1, result.Records.Count);
            Assert.IsTrue(result.Records.ContainsKey(101));
            Assert.IsTrue(result.IsReadable);
            System.IO.File.Delete(zip);
            using (var archive = System.IO.Compression.ZipFile.Open(zip, System.IO.Compression.ZipArchiveMode.Create))
            using (var output = archive.CreateEntry("broken.cdb").Open()) output.WriteByte(42);
            var invalid = new ExpansionCardSource(new[]{zip}, "r", "en").Inspect(new CardSelection("en", null));
            Assert.IsTrue(!invalid.IsReadable); Assert.IsTrue(invalid.Diagnostics.Contains("invalid-package"));
        } finally { System.IO.File.Delete(path); System.IO.File.Delete(zip); }
    }
    [Test]
    public void OversizedSaveLeavesLastReadableCacheUntouched()
    {
        var path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), Guid.NewGuid() + ".cache");
        try {
            var cache = new RenderOverlayCache();
            cache.Remember(new OverlayEntry(1, "en", "last good", null, "user", DateTime.UtcNow));
            cache.Save(path);
            string before = Convert.ToBase64String(System.IO.File.ReadAllBytes(path));
            var largeText = new string('x', 100000);
            for (int i = 2; i < 110; i++) cache.Remember(new OverlayEntry(i, "en", largeText, null, "user", DateTime.UtcNow));
            bool rejected = false;
            try { cache.Save(path); } catch (System.IO.InvalidDataException) { rejected = true; }
            Assert.IsTrue(rejected);
            Assert.AreEqual(before, Convert.ToBase64String(System.IO.File.ReadAllBytes(path)));
            var restored = new RenderOverlayCache(); restored.Load(path);
            Assert.AreEqual("last good", restored.Select(1, "en", "engine", null, DateTime.UtcNow).Text);
            Assert.AreEqual("engine", restored.Select(2, "en", "engine", null, DateTime.UtcNow).Text);
        } finally { System.IO.File.Delete(path); }
    }

    [Test]
    public void ComparisonsRejectUnreadableOrIncompleteInputs()
    {
        var path = CreateDb(); var missing = path + ".missing";
        try {
            var selection = new CardSelection("en", null);
            var good = new SqliteCardSource(path, CardSourceKind.Cdb, "r", "en").Inspect(selection);
            var unavailable = new SqliteCardSource(missing, CardSourceKind.Cdb, "r", "en").Inspect(selection);
            bool rejectedInstalled = false, rejectedCandidate = false, rejectedMixed = false;
            try { CardComparison.Compare(unavailable, good); } catch (InvalidOperationException) { rejectedInstalled = true; }
            try { CardComparison.Compare(good, unavailable); } catch (InvalidOperationException) { rejectedCandidate = true; }
            var mixed = new ExpansionCardSource(new[]{path, missing}, "r", "en").Inspect(selection);
            try { CardComparison.Compare(good, mixed); } catch (InvalidOperationException) { rejectedMixed = true; }
            Assert.IsTrue(rejectedInstalled); Assert.IsTrue(rejectedCandidate); Assert.IsTrue(rejectedMixed);
        } finally { System.IO.File.Delete(path); }
    }
    [Test]
    public void InvalidDuplicatesRemainConflictsAcrossExpansionFiles()
    {
        var valid = CreateDb(); var invalid = CreateDb();
        try {
            Execute(invalid, "UPDATE datas SET race=4294967296; INSERT INTO datas VALUES(101,2,0,0,1,100,100,4,1,1,0); INSERT INTO texts VALUES(101,'Other','Text','');");
            var selection = new CardSelection("en", null);
            foreach (var files in new[]{new[]{valid, invalid}, new[]{invalid, valid}}) {
                var report = new ExpansionCardSource(files, "r", "en").Inspect(selection);
                Assert.IsTrue(report.IsReadable); Assert.IsTrue(report.Conflicts.Contains(100));
                Assert.IsTrue(!report.Records.ContainsKey(100)); Assert.IsTrue(report.Records.ContainsKey(101));
            }
            Execute(invalid, "DELETE FROM texts WHERE id=100; UPDATE datas SET race=1 WHERE id=100;");
            var missingText = new ExpansionCardSource(new[]{invalid, valid}, "r", "en").Inspect(selection);
            Assert.IsTrue(missingText.Conflicts.Contains(100)); Assert.IsTrue(!missingText.Records.ContainsKey(100));
        } finally { System.IO.File.Delete(valid); System.IO.File.Delete(invalid); }
    }

}

}
