using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace IkasumiNovel
{
    static class App
    {
        public const string NovelUrl = "https://ikazu23.github.io/novel-reader/";
        public const string Scheme = "ikasumi-novel";
        public static string DataDir { get; private set; }
        static Mutex mutex;
        static MainForm main;
        static string PipeName { get { return "IkasumiNovel-" + Environment.UserName; } }

        // ── exe の中に入れた部品（WebView2 のDLL）を、最初に取り出して使えるようにする ──
        // Main のいちばん最初に動かす（WebView2 の型を使う前に、探し方を教えておく。Main 自体は WebView2 の型にさわらない）
        static string libDir;
        static void SetupLibs()
        {
            try { PrepareLibs(); } catch { }
            AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
            {
                try
                {
                    var name = new System.Reflection.AssemblyName(e.Name).Name;
                    if (libDir == null || !name.StartsWith("Microsoft.Web.WebView2", StringComparison.Ordinal)) return null;
                    var p = Path.Combine(libDir, name + ".dll");
                    return File.Exists(p) ? System.Reflection.Assembly.LoadFrom(p) : null;
                }
                catch { return null; }
            };
        }

        [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, SetLastError = true)]
        static extern bool SetDllDirectory(string path);

        static void PrepareLibs()
        {
            var asm = System.Reflection.Assembly.GetExecutingAssembly();
            var names = new[] { "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll" };
            // 版ごとに別の場所へ（使っている最中のDLLを上書きしない）
            string ver;
            try { ver = File.GetLastWriteTimeUtc(asm.Location).Ticks.ToString("x") + "-" + new FileInfo(asm.Location).Length.ToString("x"); }
            catch { ver = "0"; }
            var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "IkasumiNovel", "lib", ver);
            Directory.CreateDirectory(dir);
            foreach (var n in names)
            {
                var dst = Path.Combine(dir, n);
                if (File.Exists(dst)) continue;
                using (var src = asm.GetManifestResourceStream("lib/" + n))
                {
                    if (src == null) continue;   // 部品をexeの外に置いて作った場合は、いつも通りexeの横から読む
                    var tmp = dst + "." + System.Diagnostics.Process.GetCurrentProcess().Id + ".tmp";
                    using (var fs = File.Create(tmp)) src.CopyTo(fs);
                    try { File.Move(tmp, dst); } catch { try { File.Delete(tmp); } catch { } }
                }
            }
            if (!File.Exists(Path.Combine(dir, "Microsoft.Web.WebView2.Core.dll"))) return;
            libDir = dir;
            SetDllDirectory(dir);   // WebView2Loader.dll もここから探してもらう
            // 古い版の取り出し先は消す
            try
            {
                foreach (var d in Directory.GetDirectories(Path.GetDirectoryName(dir)))
                    if (!string.Equals(d, dir, StringComparison.OrdinalIgnoreCase)) { try { Directory.Delete(d, true); } catch { } }
            }
            catch { }
        }

        /// <summary>WebView2 に、取り出した WebView2Loader.dll の場所を教える（ある版だけ。なければ SetDllDirectory で探してもらう）</summary>
        public static void TellLoaderFolder()
        {
            if (libDir == null) return;
            try
            {
                var t = Type.GetType("Microsoft.Web.WebView2.Core.CoreWebView2Environment, Microsoft.Web.WebView2.Core");
                var m = t != null ? t.GetMethod("SetLoaderDllFolderPath", new[] { typeof(string) }) : null;
                if (m != null) m.Invoke(null, new object[] { libDir });
            }
            catch { }
        }

        [STAThread]
        static void Main(string[] args)
        {
            Log("起動 " + string.Join(" ", args ?? new string[0]));
            AppDomain.CurrentDomain.UnhandledException += (s, e) => Fatal(e.ExceptionObject as Exception);
            Application.ThreadException += (s, e) => Fatal(e.Exception);
            try
            {
                SetupLibs();
                Log("部品の準備：" + (libDir ?? "exeの横"));
                Run(args);
            }
            catch (Exception ex) { Fatal(ex); }
        }

        /// <summary>動きの記録（%LOCALAPPDATA%\IkasumiNovel\startup.log）。困ったときに送ってもらう用</summary>
        public static void Log(string msg)
        {
            try
            {
                var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "IkasumiNovel");
                Directory.CreateDirectory(dir);
                var p = Path.Combine(dir, "startup.log");
                if (File.Exists(p) && new FileInfo(p).Length > 200 * 1024) File.Delete(p);
                File.AppendAllText(p, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + "  " + msg + "\r\n", Encoding.UTF8);
            }
            catch { }
        }

        static void Fatal(Exception ex)
        {
            Log("エラー：" + ex);
            try
            {
                MessageBox.Show("イカ墨ノベルでエラーが起きました。\n\n" + (ex != null ? ex.GetBaseException().Message : "不明") +
                    "\n\n記録：%LOCALAPPDATA%\\IkasumiNovel\\startup.log", "イカ墨ノベル", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            catch { }
        }

        [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
        static void Run(string[] args)
        {
            DataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "IkasumiNovel");
            Directory.CreateDirectory(DataDir);
            try { ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; } catch { }

            // 2つめを開いたとき（Googleのログインから戻ってきたときなど）は、開いている方に渡して終わる
            bool first;
            mutex = new Mutex(true, "IkasumiNovel-single-" + Environment.UserName, out first);
            if (!first)
            {
                Log("2つめの起動 → 開いている方に渡す");
                if (!SendToFirst(string.Join("\n", args)))
                {
                    Log("開いている方が応答しない");
                    MessageBox.Show("前に開いたイカ墨ノベルが、まだ動いたまま応答していません。\nタスクマネージャー（Ctrl＋Shift＋Esc）で「IkasumiNovel」を終了してから、もう一度開いてください。",
                        "イカ墨ノベル", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                }
                return;
            }
            RegisterScheme();

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Log("窓を作る");
            main = new MainForm(args);
            StartPipeServer();
            Application.Run(main);
            GC.KeepAlive(mutex);
        }

        /// <summary>ikasumi-novel:// で、このアプリが開くようにする（Googleのログインから戻ってくるため。自分のユーザーだけ）</summary>
        static void RegisterScheme()
        {
            try
            {
                var exe = Application.ExecutablePath;
                using (var k = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + Scheme))
                {
                    k.SetValue("", "URL:イカ墨ノベル");
                    k.SetValue("URL Protocol", "");
                    using (var ic = k.CreateSubKey("DefaultIcon")) ic.SetValue("", "\"" + exe + "\",0");
                    using (var c = k.CreateSubKey(@"shell\open\command")) c.SetValue("", "\"" + exe + "\" \"%1\"");
                }
            }
            catch { }
        }

        static bool SendToFirst(string msg)
        {
            try
            {
                using (var c = new NamedPipeClientStream(".", PipeName, PipeDirection.Out))
                {
                    c.Connect(3000);
                    var b = Encoding.UTF8.GetBytes(msg ?? "");
                    c.Write(b, 0, b.Length);
                    c.Flush();
                }
                return true;
            }
            catch { return false; }
        }

        static void StartPipeServer()
        {
            var th = new Thread(() =>
            {
                while (true)
                {
                    try
                    {
                        using (var s = new NamedPipeServerStream(PipeName, PipeDirection.In, 1, PipeTransmissionMode.Byte))
                        {
                            s.WaitForConnection();
                            var ms = new MemoryStream();
                            s.CopyTo(ms);
                            var msg = Encoding.UTF8.GetString(ms.ToArray());
                            var m = main;
                            if (m != null && !m.IsDisposed) m.BeginInvoke((Action)(() => m.HandleArgs(msg.Split('\n'))));
                        }
                    }
                    catch { Thread.Sleep(500); }
                }
            });
            th.IsBackground = true;
            th.Start();
        }

        public static void OpenExternal(string url)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
        }

        public static System.Drawing.Icon AppIcon()
        {
            try
            {
                using (var s = System.Reflection.Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
                    return s != null ? new System.Drawing.Icon(s) : null;
            }
            catch { return null; }
        }

        /// <summary>窓の位置と大きさを覚える・戻す</summary>
        public static void RestoreBounds(Form f, string key, System.Drawing.Size def)
        {
            var x = Prefs.GetInt(key + ".x", int.MinValue);
            var y = Prefs.GetInt(key + ".y", int.MinValue);
            var w = Prefs.GetInt(key + ".w", def.Width);
            var h = Prefs.GetInt(key + ".h", def.Height);
            f.StartPosition = FormStartPosition.Manual;
            var r = new System.Drawing.Rectangle(x, y, Math.Max(480, w), Math.Max(360, h));
            bool visible = false;
            foreach (var s in Screen.AllScreens) if (s.WorkingArea.IntersectsWith(r) && x != int.MinValue) { visible = true; break; }
            if (!visible)
            {
                var wa = Screen.PrimaryScreen.WorkingArea;
                r = new System.Drawing.Rectangle(wa.Left + (wa.Width - r.Width) / 2, wa.Top + (wa.Height - r.Height) / 2, Math.Min(r.Width, wa.Width), Math.Min(r.Height, wa.Height));
            }
            f.Bounds = r;
            if (Prefs.Get(key + ".max") == "1") f.WindowState = FormWindowState.Maximized;
        }
        public static void SaveBounds(Form f, string key)
        {
            var r = f.WindowState == FormWindowState.Normal ? f.Bounds : f.RestoreBounds;
            Prefs.Set(key + ".x", r.X.ToString());
            Prefs.Set(key + ".y", r.Y.ToString());
            Prefs.Set(key + ".w", r.Width.ToString());
            Prefs.Set(key + ".h", r.Height.ToString());
            Prefs.Set(key + ".max", f.WindowState == FormWindowState.Maximized ? "1" : "0");
        }
    }
}
