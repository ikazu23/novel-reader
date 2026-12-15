using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace IkasumiNovel
{
    /// <summary>
    /// ページの中の window.kzNative（kz_pc.js）の相手。合図（token）が合わないものは何もしない。
    /// 値を返すもの（get・set・list・saveBegin・saveChunk）は KzHost を直接呼んでもらい、返さないものはメッセージで受け取る。
    /// </summary>
    sealed class KzBridge
    {
        public readonly string Token;
        public readonly bool IsMain;
        readonly WebView2 view;
        readonly Form host;
        public Action<string> OnOpen;
        public Action OnBack;

        readonly Dictionary<int, CancellationTokenSource> tasks = new Dictionary<int, CancellationTokenSource>();

        public KzBridge(WebView2 view, bool isMain, Form host)
        {
            this.view = view;
            this.IsMain = isMain;
            this.host = host;
            var b = new byte[16];
            using (var r = RandomNumberGenerator.Create()) r.GetBytes(b);
            Token = BitConverter.ToString(b).Replace("-", "").ToLowerInvariant();
        }

        public bool Ok(string t) { return t == Token; }

        static JavaScriptSerializer Json() { return new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 64 }; }
        static string Str(object[] a, int i) { return i < a.Length && a[i] != null ? Convert.ToString(a[i], System.Globalization.CultureInfo.InvariantCulture) : ""; }
        static int Int(object[] a, int i) { int r; return i < a.Length && a[i] != null && int.TryParse(Convert.ToString(a[i], System.Globalization.CultureInfo.InvariantCulture), out r) ? r : -1; }
        static bool Bool(object[] a, int i) { return i < a.Length && a[i] is bool && (bool)a[i]; }

        // ── 返さないもの（メッセージ） ──
        public void OnMessage(CoreWebView2WebMessageReceivedEventArgs e)
        {
            string s;
            try { s = e.TryGetWebMessageAsString(); } catch { return; }
            Dictionary<string, object> o;
            try { o = Json().DeserializeObject(s) as Dictionary<string, object>; } catch { return; }
            if (o == null || !o.ContainsKey("op") || !(o["a"] is object[])) return;
            var op = o["op"] as string;
            var a = (object[])o["a"];
            // Googleのログインだけは合図なし（いつものブラウザで開くだけ。Googleのページ以外は開かない）
            if (op == "ext")
            {
                var u = Str(a, 1);
                if (u.StartsWith("https://accounts.google.com/", StringComparison.Ordinal)) App.OpenExternal(u);
                return;
            }
            if (!Ok(Str(a, 0))) return;
            switch (op)
            {
                case "clip":
                    try { Clipboard.SetText(Str(a, 1)); Toast.Show(host, "コピーしました"); } catch { }
                    break;
                case "save":
                    {
                        byte[] data;
                        try { data = Convert.FromBase64String(Str(a, 3)); } catch { data = new byte[0]; }
                        var id = Saver.Begin(Str(a, 1));
                        if (id > 0) Saver.Write(id, data);
                        Saver.End(host, id, id > 0);
                        break;
                    }
                case "saveEnd": Saver.End(host, Int(a, 1), Bool(a, 2)); break;
                case "open": if (IsMain && OnOpen != null) OnOpen(Str(a, 1)); break;
                case "back": if (!IsMain && OnBack != null) OnBack(); break;
                case "abort":
                    {
                        CancellationTokenSource c;
                        var aid = Int(a, 1);
                        if (tasks.TryGetValue(aid, out c)) { MarkAborted(aid); try { c.Cancel(); } catch { } }
                        break;
                    }
                case "xhr": Xhr(Int(a, 1), Str(a, 2)); break;
            }
        }

        // ── 通信（GM_xmlhttpRequest の代わり。サイトのログイン情報（Cookie）も付ける） ──
        async void Xhr(int id, string json)
        {
            Dictionary<string, object> o = null;
            try { o = Json().DeserializeObject(json) as Dictionary<string, object>; } catch { }
            Uri url = null;
            var us = o != null && o.ContainsKey("url") ? o["url"] as string : null;
            if (us == null || !Uri.TryCreate(us, UriKind.Absolute, out url) || (url.Scheme != "https" && url.Scheme != "http"))
            {
                Reply(id, new Dictionary<string, object> { { "error", "bad url" } });
                return;
            }
            var method = ((o.ContainsKey("method") ? o["method"] as string : null) ?? "GET").ToUpperInvariant();
            double timeout = 0;
            try { if (o.ContainsKey("timeout") && o["timeout"] != null) timeout = Convert.ToDouble(o["timeout"], System.Globalization.CultureInfo.InvariantCulture); } catch { }
            var rt = o.ContainsKey("responseType") ? (o["responseType"] as string ?? "") : "";
            bool binary = rt == "arraybuffer" || rt == "blob";
            bool anonymous = o.ContainsKey("anonymous") && o["anonymous"] is bool && (bool)o["anonymous"];
            var req = new HttpRequestMessage(new HttpMethod(method), url);
            string contentType = null;
            bool hasCookie = false, hasUa = false;
            var hs = o.ContainsKey("headers") ? o["headers"] as Dictionary<string, object> : null;
            if (hs != null)
            {
                foreach (var kv in hs)
                {
                    var v = Convert.ToString(kv.Value, System.Globalization.CultureInfo.InvariantCulture) ?? "";
                    var k = kv.Key.ToLowerInvariant();
                    if (k == "cookie") hasCookie = true;
                    if (k == "user-agent") hasUa = true;
                    if (k == "content-type") { contentType = v; continue; }
                    if (k == "content-length" || k == "host") continue;
                    req.Headers.TryAddWithoutValidation(kv.Key, v);
                }
            }
            var body = o.ContainsKey("data") ? o["data"] as string : null;
            if (body != null && method != "GET" && method != "HEAD")
            {
                req.Content = new ByteArrayContent(Encoding.UTF8.GetBytes(body));
                if (contentType != null) req.Content.Headers.TryAddWithoutValidation("Content-Type", contentType);
                else req.Content.Headers.TryAddWithoutValidation("Content-Type", "text/plain;charset=UTF-8");
            }
            if (!hasUa)
            {
                try { var ua = view.CoreWebView2 != null ? view.CoreWebView2.Settings.UserAgent : null; if (!string.IsNullOrEmpty(ua)) req.Headers.TryAddWithoutValidation("User-Agent", ua); } catch { }
            }
            if (!anonymous && !hasCookie)
            {
                try
                {
                    var list = await view.CoreWebView2.CookieManager.GetCookiesAsync(url.AbsoluteUri);
                    if (list != null && list.Count > 0)
                        req.Headers.TryAddWithoutValidation("Cookie", string.Join("; ", list.Select(c => c.Name + "=" + c.Value)));
                }
                catch { }
            }
            var cts = new CancellationTokenSource(timeout > 0 ? TimeSpan.FromMilliseconds(timeout) : TimeSpan.FromSeconds(300));
            tasks[id] = cts;
            var res = new Dictionary<string, object>();
            try
            {
                using (var r = await Net.Xhr.SendAsync(req, HttpCompletionOption.ResponseContentRead, cts.Token))
                {
                    var bytes = await r.Content.ReadAsByteArrayAsync();
                    res["status"] = (int)r.StatusCode;
                    res["statusText"] = r.ReasonPhrase ?? "";
                    res["finalUrl"] = r.RequestMessage != null && r.RequestMessage.RequestUri != null ? r.RequestMessage.RequestUri.AbsoluteUri : url.AbsoluteUri;
                    var sb = new StringBuilder();
                    foreach (var h in r.Headers) sb.Append(h.Key.ToLowerInvariant()).Append(": ").Append(string.Join(", ", h.Value)).Append("\r\n");
                    foreach (var h in r.Content.Headers) sb.Append(h.Key.ToLowerInvariant()).Append(": ").Append(string.Join(", ", h.Value)).Append("\r\n");
                    res["headers"] = sb.ToString();
                    var ct = r.Content.Headers.ContentType;
                    if (binary)
                    {
                        res["b64"] = Convert.ToBase64String(bytes);
                        res["type"] = ct != null ? ct.ToString() : "";
                    }
                    else
                    {
                        Encoding enc = Encoding.UTF8;
                        try { if (ct != null && !string.IsNullOrEmpty(ct.CharSet)) enc = Encoding.GetEncoding(ct.CharSet.Trim('"')); } catch { enc = Encoding.UTF8; }
                        res["text"] = enc.GetString(bytes);
                    }
                }
            }
            catch (OperationCanceledException)
            {
                if (WasAborted(id)) res["aborted"] = true;
                else if (cts.IsCancellationRequested) res["timeout"] = true;
                else res["error"] = "canceled";
            }
            catch (Exception ex)
            {
                res["error"] = ex.GetBaseException().Message;
            }
            finally
            {
                tasks.Remove(id);
                aborted.Remove(id);
            }
            Reply(id, res);
        }

        readonly HashSet<int> aborted = new HashSet<int>();
        bool WasAborted(int id) { return aborted.Contains(id); }
        public void MarkAborted(int id) { aborted.Add(id); }

        void Reply(int id, Dictionary<string, object> res)
        {
            try
            {
                var js = Json();
                var inner = js.Serialize(res);
                var quoted = js.Serialize(inner);
                var code = "window.__kzX&&window.__kzX(" + id + "," + quoted + ")";
                if (view.IsDisposed || view.CoreWebView2 == null) return;
                if (view.InvokeRequired) view.BeginInvoke((Action)(() => { var _ = view.CoreWebView2.ExecuteScriptAsync(code); }));
                else { var _ = view.CoreWebView2.ExecuteScriptAsync(code); }
            }
            catch { }
        }
    }

    /// <summary>ページから直接呼ぶ部品（chrome.webview.hostObjects.sync.kz）。値を返すものだけ</summary>
    [ComVisible(true)]
    [ClassInterface(ClassInterfaceType.AutoDual)]
    public class KzHost
    {
        readonly string token;
        internal KzHost(string token) { this.token = token; }

        bool Ok(string t) { return t == token; }

        public string Get(string t, string k)
        {
            if (!Ok(t) || k == null) return "0";
            var v = KzStore.Shared.Get(k);
            return v == null ? "0" : "1" + v;
        }
        public string Set(string t, string k, string v)
        {
            if (!Ok(t) || k == null) return "0";
            return KzStore.Shared.Set(k, v ?? "") ? "1" : "0";
        }
        public string Del(string t, string k)
        {
            if (!Ok(t) || k == null) return "0";
            KzStore.Shared.Del(k);
            return "1";
        }
        public string List(string t)
        {
            if (!Ok(t)) return "[]";
            return KzStore.Shared.ListJson();
        }
        public string SaveBegin(string t, string name, string mime)
        {
            if (!Ok(t)) return "-1";
            return Saver.Begin(name).ToString();
        }
        public string SaveChunk(string t, string id, string b64)
        {
            if (!Ok(t)) return "0";
            int i;
            if (!int.TryParse(id, out i)) return "0";
            byte[] d;
            try { d = Convert.FromBase64String(b64 ?? ""); } catch { return "0"; }
            return Saver.Write(i, d) ? "1" : "0";
        }
    }

    /// <summary>書き出し：少しずつ一時ファイルに書いて、最後に「名前を付けて保存」で置き場所を選んでもらう</summary>
    static class Saver
    {
        static int seq;
        static readonly Dictionary<int, string> paths = new Dictionary<int, string>();
        static readonly object gate = new object();

        public static int Begin(string name)
        {
            var fn = string.IsNullOrEmpty(name) ? "download" : name;
            foreach (var ch in Path.GetInvalidFileNameChars()) fn = fn.Replace(ch, '_');
            lock (gate)
            {
                seq++;
                var id = seq;
                try
                {
                    var dir = Path.Combine(Path.GetTempPath(), "IkasumiNovel", "save", id.ToString());
                    Directory.CreateDirectory(dir);
                    var p = Path.Combine(dir, fn);
                    File.WriteAllBytes(p, new byte[0]);
                    paths[id] = p;
                    return id;
                }
                catch { return -1; }
            }
        }

        public static bool Write(int id, byte[] data)
        {
            lock (gate)
            {
                string p;
                if (!paths.TryGetValue(id, out p)) return false;
                try
                {
                    using (var fs = new FileStream(p, FileMode.Append, FileAccess.Write, FileShare.None)) fs.Write(data, 0, data.Length);
                    return true;
                }
                catch { return false; }
            }
        }

        public static void End(Form host, int id, bool good)
        {
            string p;
            lock (gate)
            {
                if (!paths.TryGetValue(id, out p)) { Toast.Show(host, "保存できませんでした"); return; }
                paths.Remove(id);
            }
            if (!good) { TryDelete(p); Toast.Show(host, "保存できませんでした：" + Path.GetFileName(p)); return; }
            Action ask = () =>
            {
                var name = Path.GetFileName(p);
                var ext = Path.GetExtension(name);
                using (var dlg = new SaveFileDialog())
                {
                    dlg.FileName = name;
                    dlg.Filter = (string.IsNullOrEmpty(ext) ? "" : ext.TrimStart('.').ToUpperInvariant() + " ファイル (*" + ext + ")|*" + ext + "|") + "すべてのファイル (*.*)|*.*";
                    dlg.OverwritePrompt = true;
                    var last = Prefs.Get("saveDir");
                    if (!string.IsNullOrEmpty(last) && Directory.Exists(last)) dlg.InitialDirectory = last;
                    else dlg.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                    if (dlg.ShowDialog(host) == DialogResult.OK)
                    {
                        try
                        {
                            File.Copy(p, dlg.FileName, true);
                            Prefs.Set("saveDir", Path.GetDirectoryName(dlg.FileName));
                            Toast.Show(host, "保存しました：" + Path.GetFileName(dlg.FileName));
                        }
                        catch (Exception ex) { Toast.Show(host, "保存できませんでした：" + ex.Message); }
                    }
                }
                TryDelete(p);
            };
            try { host.BeginInvoke(ask); } catch { TryDelete(p); }
        }

        static void TryDelete(string p) { try { File.Delete(p); Directory.Delete(Path.GetDirectoryName(p)); } catch { } }
    }

    /// <summary>画面の下に少し出るお知らせ</summary>
    static class Toast
    {
        public static void Show(Control host, string text, int ms = 2500)
        {
            if (host == null || host.IsDisposed) return;
            Action a = () =>
            {
                var l = new Label
                {
                    Text = text,
                    AutoSize = true,
                    ForeColor = System.Drawing.Color.White,
                    BackColor = System.Drawing.Color.FromArgb(30, 34, 34),
                    Padding = new Padding(14, 9, 14, 9),
                    Font = new System.Drawing.Font("Meiryo UI", 10f),
                    MaximumSize = new System.Drawing.Size(Math.Max(200, host.ClientSize.Width - 60), 0),
                };
                host.Controls.Add(l);
                l.BringToFront();
                l.Left = Math.Max(10, (host.ClientSize.Width - l.PreferredWidth) / 2);
                l.Top = host.ClientSize.Height - l.PreferredHeight - 40;
                var t = new System.Windows.Forms.Timer { Interval = ms };
                t.Tick += (s, e) => { t.Stop(); t.Dispose(); host.Controls.Remove(l); l.Dispose(); };
                t.Start();
            };
            try { if (host.InvokeRequired) host.BeginInvoke(a); else a(); } catch { }
        }
    }
}
