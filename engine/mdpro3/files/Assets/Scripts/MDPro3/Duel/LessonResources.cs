using System;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using Mono.Data.Sqlite;
using Percy;

namespace MDPro3.Lessons
{
    public sealed class LessonResources : IDisposable
    {
        const int Limit = 1024 * 1024;
        readonly SqliteConnection database;
        readonly FileStream scriptFile;
        readonly ZipArchive scripts;
        readonly IntPtr buffer;
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        delegate uint CardReader(uint code, IntPtr destination);
        [DllImport("ocgcore", CallingConvention = CallingConvention.Cdecl)]
        static extern void set_card_reader(CardReader reader);
        static readonly CardReader nativeCardReader = ReadNativeCard;
        static LessonResources active;
        readonly Ygopro.ScriptHandler scriptHandler;
        readonly Ygopro.ChatHandler logHandler;
        string failure = "";
        bool disposed;
        public LessonResources(string dataRoot)
        {
            ILessonCardAssets assets = new LessonCardAssets(dataRoot);
            string dbPath = assets.Catalog;
            string zipPath = assets.Scripts;
            if (!File.Exists(dbPath) || !File.Exists(zipPath)) throw new FileNotFoundException("Lesson card database or script archive missing.");
            var builder = new SqliteConnectionStringBuilder { DataSource = dbPath, ReadOnly = true, FailIfMissing = true, Pooling = false };
            database = new SqliteConnection(builder.ConnectionString);
            try
            {
                database.Open();
                scriptFile = File.OpenRead(zipPath);
                try { scripts = new ZipArchive(scriptFile, ZipArchiveMode.Read); }
                catch { scriptFile.Dispose(); throw; }
                buffer = Marshal.AllocHGlobal(Limit);
            }
            catch { database.Dispose(); throw; }
            scriptHandler = ReadScript; logHandler = ReadLog;
        }
        public void Register()
        {
            if (disposed) throw new ObjectDisposedException(nameof(LessonResources));
            active = this; set_card_reader(nativeCardReader); Dll.Set_script_api(scriptHandler); Dll.Set_chat_api(logHandler);
        }
        [AOT.MonoPInvokeCallback(typeof(CardReader))]
        static unsafe uint ReadNativeCard(uint code, IntPtr destination)
        {
            try
            {
                CardData data = active != null ? active.ReadCard(code) : default;
                byte[] bytes = new byte[76];
                Marshal.Copy((IntPtr)(&data), bytes, 0, bytes.Length);
                Marshal.Copy(bytes, 0, destination, bytes.Length);
                return code;
            }
            catch (Exception ex)
            {
                if (active != null) active.failure = "Card callback: " + ex.Message;
                return 0;
            }
        }
        CardData ReadCard(long code)
        {
            try
            {
                using var cmd = database.CreateCommand();
                cmd.CommandText = "SELECT id,alias,setcode,type,atk,def,level,race,attribute FROM datas WHERE id=@id";
                cmd.Parameters.AddWithValue("@id", code);
                using var r = cmd.ExecuteReader();
                if (!r.Read()) throw new InvalidDataException("Missing card data: " + code);
                long level = Convert.ToInt64(r.GetValue(6));
                var data = new CardData { Code = Convert.ToInt32(r.GetValue(0)), Alias = Convert.ToInt32(r.GetValue(1)), Type = Convert.ToInt32(r.GetValue(3)), Attack = Convert.ToInt32(r.GetValue(4)), Defense = Convert.ToInt32(r.GetValue(5)), Level = (int)(level & 255), LScale = (int)((level >> 24) & 255), RScale = (int)((level >> 16) & 255), Race = Convert.ToInt32(r.GetValue(7)), Attribute = Convert.ToInt32(r.GetValue(8)), LinkMarker = (Convert.ToInt32(r.GetValue(3)) & 0x4000000) != 0 ? Convert.ToInt32(r.GetValue(5)) : 0 };
                ulong setcode = unchecked((ulong)Convert.ToInt64(r.GetValue(2)));
                unsafe
                {
                    int index = 0;
                    for (int part = 0; part < 4; part++)
                    {
                        ushort value = (ushort)(setcode >> (part * 16));
                        if (value != 0) data.Setcode[index++] = unchecked((short)value);
                    }
                }
                if (r.Read()) throw new InvalidDataException("Duplicate card data: " + code);
                return data;
            }
            catch (Exception ex) { failure = "Card callback: " + ex.Message; return default; }
        }
        ScriptData ReadScript(string name)
        {
            try
            {
                string path = name.Replace('\\', '/');
                while (path.StartsWith("./", StringComparison.Ordinal)) path = path.Substring(2);
                if (path.StartsWith("/", StringComparison.Ordinal) || path.Contains("..") || path.Contains(":")) throw new InvalidDataException("Invalid script path");
                ZipArchiveEntry entry = scripts.GetEntry(path);
                if (entry == null || entry.Length < 0 || entry.Length > Limit) throw new InvalidDataException("Missing or oversized script: " + path);
                byte[] bytes = new byte[(int)entry.Length];
                using var stream = entry.Open(); int offset = 0, n;
                while (offset < bytes.Length && (n = stream.Read(bytes, offset, bytes.Length - offset)) > 0) offset += n;
                if (offset != bytes.Length) throw new EndOfStreamException("Truncated script: " + path);
                Marshal.Copy(bytes, 0, buffer, bytes.Length);
                return new ScriptData { buffer = buffer, len = bytes.Length };
            }
            catch (Exception ex) { failure = "Script callback: " + ex.Message; return default; }
        }
        void ReadLog(string message) { if (!string.IsNullOrWhiteSpace(message)) failure = "Native engine: " + message; }
        public string Name(int passcode)
        {
            using var cmd = database.CreateCommand(); cmd.CommandText = "SELECT name FROM texts WHERE id=@id"; cmd.Parameters.AddWithValue("@id", passcode);
            object name = cmd.ExecuteScalar();
            if (name == null || name == DBNull.Value) throw new InvalidDataException("Missing card name: " + passcode);
            return Convert.ToString(name);
        }
        public void ThrowIfFailed() { if (failure != "") throw new InvalidDataException(failure); }
        public void Dispose()
        {
            if (disposed) return;
            disposed = true; if (active == this) active = null; scripts.Dispose(); scriptFile.Dispose(); database.Dispose(); Marshal.FreeHGlobal(buffer);
        }
    }
}
