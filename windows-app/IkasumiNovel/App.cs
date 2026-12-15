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

        [STAThread]
        static void Main(string[] args)
        {
            DataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "IkasumiNovel");
            Directory.CreateDirectory(DataDir);
            try { ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; } catch { }

            // 2つめを開いたとき（Googleのログインから戻ってきたときなど）は、開いている方に渡して終わる
            bool first;
            mutex = new Mutex(true, "IkasumiNovel-single-" + Environment.UserName, out first);
            if (!first)
            {
                SendToFirst(string.Join("\n", args));
                return;
            }
            RegisterScheme();

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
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

        static void SendToFirst(string msg)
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
            }
            catch { }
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
