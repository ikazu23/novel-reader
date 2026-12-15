using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace IkasumiNovel
{
    /// <summary>
    /// イカ墨翻訳などの保存場所（GM_getValue / GM_setValue の代わり）。Android版・iPhone版と同じ形：
    /// 1つの値＝1つのファイル（名前はキーのSHA-1）。1行目にキー（JSONの配列）、2行目から値（JSON文字列）。
    /// </summary>
    sealed class KzStore
    {
        static KzStore shared;
        public static KzStore Shared { get { if (shared == null) shared = new KzStore(); return shared; } }

        readonly string dir;
        readonly Dictionary<string, string> files = new Dictionary<string, string>();   // キー → ファイル名
        readonly Dictionary<string, string> cache = new Dictionary<string, string>();   // 小さい値だけ覚えておく
        const int CacheMaxLen = 64 * 1024;
        readonly object gate = new object();
        static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);

        KzStore()
        {
            dir = Path.Combine(App.DataDir, "kzgm");
            Directory.CreateDirectory(dir);
            foreach (var p in Directory.GetFiles(dir))
            {
                var n = Path.GetFileName(p);
                if (n.EndsWith(".tmp", StringComparison.Ordinal)) { TryDelete(p); continue; }
                var k = ReadKey(p);
                if (k != null) files[k] = n;
            }
        }

        static void TryDelete(string p) { try { File.Delete(p); } catch { } }

        static string ReadKey(string path)
        {
            try
            {
                using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    var ms = new MemoryStream();
                    int b;
                    while ((b = fs.ReadByte()) >= 0 && b != 0x0A && ms.Length < 4 * 1024 * 1024) ms.WriteByte((byte)b);
                    var line = Utf8.GetString(ms.ToArray());
                    var arr = new JavaScriptSerializer().DeserializeObject(line) as object[];
                    return arr != null && arr.Length > 0 ? arr[0] as string : null;
                }
            }
            catch { return null; }
        }

        static string NameOf(string key)
        {
            using (var sha = SHA1.Create())
            {
                var h = sha.ComputeHash(Utf8.GetBytes(key));
                var sb = new StringBuilder(40);
                foreach (var x in h) sb.Append(x.ToString("x2"));
                return sb.ToString();
            }
        }

        public string Get(string key)
        {
            lock (gate)
            {
                string c;
                if (cache.TryGetValue(key, out c)) return c;
                string n;
                if (!files.TryGetValue(key, out n)) return null;
                byte[] d;
                try { d = File.ReadAllBytes(Path.Combine(dir, n)); } catch { return null; }
                int i = Array.IndexOf(d, (byte)0x0A);
                if (i < 0) return "";
                var v = Utf8.GetString(d, i + 1, d.Length - i - 1);
                if (v.Length <= CacheMaxLen) Remember(key, v);
                return v;
            }
        }

        public bool Set(string key, string value)
        {
            lock (gate)
            {
                string n;
                if (!files.TryGetValue(key, out n)) n = NameOf(key);
                var path = Path.Combine(dir, n);
                var tmp = path + ".tmp";
                try
                {
                    var head = Utf8.GetBytes(new JavaScriptSerializer().Serialize(new[] { key }));
                    var body = Utf8.GetBytes(value ?? "");
                    using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        fs.Write(head, 0, head.Length);
                        fs.WriteByte(0x0A);
                        fs.Write(body, 0, body.Length);
                    }
                    if (File.Exists(path)) File.Replace(tmp, path, null, true); else File.Move(tmp, path);
                }
                catch
                {
                    TryDelete(tmp);
                    return false;
                }
                files[key] = n;
                if ((value ?? "").Length <= CacheMaxLen) Remember(key, value ?? ""); else cache.Remove(key);
                return true;
            }
        }

        public void Del(string key)
        {
            lock (gate)
            {
                cache.Remove(key);
                string n;
                if (files.TryGetValue(key, out n)) { files.Remove(key); TryDelete(Path.Combine(dir, n)); }
            }
        }

        public string ListJson()
        {
            lock (gate)
            {
                var keys = new List<string>(files.Keys);
                var js = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
                return js.Serialize(keys);
            }
        }

        void Remember(string k, string v)
        {
            if (cache.Count > 400) cache.Clear();
            cache[k] = v;
        }
    }
}
