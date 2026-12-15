using System;
using System.IO;
using System.Net.Http;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace IkasumiNovel
{
    /// <summary>
    /// ページに差し込むもの（GM_* の代わり＋イカ墨翻訳・ムンピアくん・イカ墨原文）を作る。
    /// スクリプトは GitHub Pages の最新版を起動のたびに裏で取りに行き、次の起動から使う（取れなければアプリに入っている版）。
    /// </summary>
    static class KzInject
    {
        public const string UpdateBase = "https://ikazu23.github.io/novel-reader/app/";
        public const string Translator = "translator", Munpia = "munpia", Genbun = "genbun";
        static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);

        static string RemoteName(string name)
        {
            return name == Munpia ? "ikasumi-munpia.user.js" : name == Genbun ? "ikasumi-genbun.user.js" : "ikasumi-translator.user.js";
        }
        static string GuardOf(string name) { return name == Munpia ? "__kzShimM" : name == Genbun ? "__kzShimG" : "__kzShim"; }
        static string NsOf(string name) { return name == Munpia ? "mp" : name == Genbun ? "gb" : ""; }

        public static string Resource(string logical)
        {
            try
            {
                using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(logical))
                {
                    if (s == null) return "";
                    using (var r = new StreamReader(s, Encoding.UTF8)) return r.ReadToEnd();
                }
            }
            catch { return ""; }
        }

        static string CacheDir { get { return Path.Combine(App.DataDir, "kz"); } }
        static string CachedPath(string name) { return Path.Combine(CacheDir, name + ".user.js"); }

        static string pcBridge, shimText;
        public static string PcBridgeJS() { return pcBridge ?? (pcBridge = Resource("kz_pc.js")); }
        static string Shim() { return shimText ?? (shimText = Resource("kz_shim.js")); }

        /// <summary>1.2.3 の形の版を比べる（a が新しければ正）</summary>
        public static int CmpVer(string a, string b)
        {
            var x = (a ?? "").Split('.');
            var y = (b ?? "").Split('.');
            for (int i = 0; i < Math.Max(x.Length, y.Length); i++)
            {
                int p = i < x.Length ? Num(x[i]) : 0, q = i < y.Length ? Num(y[i]) : 0;
                if (p != q) return p - q;
            }
            return 0;
        }
        static int Num(string s)
        {
            var d = Regex.Replace(s ?? "", "[^0-9]", "");
            int r;
            return int.TryParse(d, out r) ? r : 0;
        }
        public static string VersionOf(string code)
        {
            var m = Regex.Match(code ?? "", @"//\s*@version\s+(\S+)");
            return m.Success ? m.Groups[1].Value : "0";
        }
        static bool LooksOk(string code)
        {
            return code != null && code.Length > 10000 && code.Contains("==UserScript==") && code.Contains("==/UserScript==");
        }

        /// <summary>使うスクリプト：取ってきた版とアプリに入っている版の、新しい方</summary>
        public static string Script(string name)
        {
            var b = Resource(name + ".user.js");
            try
            {
                var p = CachedPath(name);
                if (File.Exists(p))
                {
                    var d = File.ReadAllText(p, Encoding.UTF8);
                    if (LooksOk(d) && CmpVer(VersionOf(d), VersionOf(b)) >= 0) return d;
                }
            }
            catch { }
            return b;
        }

        /// <summary>差し込む文（毎回の合図入り）</summary>
        public static string Build(string token, string name)
        {
            var s = Shim();
            var code = Script(name);
            if (string.IsNullOrEmpty(s) || string.IsNullOrEmpty(code)) return "";
            return s.Replace("__KZ_TOKEN__", token)
                    .Replace("__KZ_GUARD__", GuardOf(name))
                    .Replace("__KZ_MAIN__", name == Translator ? "true" : "false")
                    .Replace("__KZ_NS__", NsOf(name))
                    .Replace("/*__KZ_TRANSLATOR__*/", code);
        }

        /// <summary>ページができたら（DOMContentLoaded）動かす形にする。いちばん外のページだけ</summary>
        public static string AtDocumentEnd(string cond, string js)
        {
            return "(function(){if(window.top!==window.self)return;" + cond + "\nvar __run=function(){\n" + js +
                   "\n};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',__run,{once:true});else __run();})();";
        }

        /// <summary>最新のスクリプトを取りに行く（起動のたび・裏で）</summary>
        public static void UpdateAsync()
        {
            Task.Run(async () =>
            {
                foreach (var name in new[] { Translator, Munpia, Genbun })
                {
                    try
                    {
                        long t = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 600;
                        var res = await Net.Client.GetAsync(UpdateBase + RemoteName(name) + "?t=" + t).ConfigureAwait(false);
                        if (!res.IsSuccessStatusCode) continue;
                        var bytes = await res.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
                        var code = Utf8.GetString(bytes);
                        if (!LooksOk(code) || CmpVer(VersionOf(code), VersionOf(Resource(name + ".user.js"))) < 0) continue;
                        Directory.CreateDirectory(CacheDir);
                        var p = CachedPath(name);
                        File.WriteAllBytes(p + ".tmp", bytes);
                        if (File.Exists(p)) File.Replace(p + ".tmp", p, null, true); else File.Move(p + ".tmp", p);
                    }
                    catch { }
                }
            });
        }
    }

    /// <summary>通信の共通部品</summary>
    static class Net
    {
        static HttpClient client, plain;
        /// <summary>スクリプトの更新など（Cookie なし・自動でリダイレクト）</summary>
        public static HttpClient Client
        {
            get
            {
                if (client != null) return client;
                var h = new HttpClientHandler { UseCookies = false, AllowAutoRedirect = true, AutomaticDecompression = System.Net.DecompressionMethods.GZip | System.Net.DecompressionMethods.Deflate };
                client = new HttpClient(h) { Timeout = TimeSpan.FromSeconds(30) };
                return client;
            }
        }
        /// <summary>GM_xmlhttpRequest の代わり（時間切れは1回ごとに決める）</summary>
        public static HttpClient Xhr
        {
            get
            {
                if (plain != null) return plain;
                var h = new HttpClientHandler { UseCookies = false, AllowAutoRedirect = true, AutomaticDecompression = System.Net.DecompressionMethods.GZip | System.Net.DecompressionMethods.Deflate };
                plain = new HttpClient(h) { Timeout = System.Threading.Timeout.InfiniteTimeSpan };
                return plain;
            }
        }
    }
}
