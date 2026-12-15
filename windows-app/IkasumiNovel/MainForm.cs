using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace IkasumiNovel
{
    /// <summary>アプリの最初の画面（イカ墨ノベル）。Web版のイカ墨ノベルを開いて、イカ墨翻訳・ムンピアくん・イカ墨原文と、保存・通信のしくみを足す</summary>
    sealed class MainForm : Form
    {
        readonly WebView2 view = new WebView2();
        KzBridge bridge;
        BrowserView browser;
        string[] pendingArgs;
        bool ready;
        public CoreWebView2Environment Env { get; private set; }

        public MainForm(string[] args)
        {
            Text = "イカ墨ノベル";
            var ic = App.AppIcon();
            if (ic != null) Icon = ic;
            BackColor = Color.FromArgb(0xF6, 0xF3, 0xEE);
            App.RestoreBounds(this, "main", new Size(1100, 820));
            view.Dock = DockStyle.Fill;
            view.DefaultBackgroundColor = BackColor;
            Controls.Add(view);
            pendingArgs = args;
            Load += async (s, e) => await InitAsync();
            FormClosing += (s, e) => App.SaveBounds(this, "main");
        }

        async Task InitAsync()
        {
            try
            {
                App.Log("画面の部品（WebView2）を準備");
                App.TellLoaderFolder();
                Env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(App.DataDir, "WebView2"));
                await view.EnsureCoreWebView2Async(Env);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                App.Log("WebView2 ランタイムがない");
                if (MessageBox.Show(this, "Edge の部品（WebView2 ランタイム）が見つかりませんでした。\nダウンロードのページを開きますか？", "イカ墨ノベル", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes)
                    App.OpenExternal("https://developer.microsoft.com/microsoft-edge/webview2/");
                Close();
                return;
            }
            catch (Exception ex)
            {
                App.Log("画面の準備に失敗：" + ex);
                MessageBox.Show(this, "画面の準備ができませんでした：" + ex.Message, "イカ墨ノベル", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
                return;
            }
            App.Log("画面の部品の準備できた");
            var core = view.CoreWebView2;
            bridge = new KzBridge(view, true, this);
            bridge.OnOpen = url => OpenBrowser(url);
            core.AddHostObjectToScript("kz", new KzHost(bridge.Token));
            await core.AddScriptToExecuteOnDocumentCreatedAsync(KzInject.PcBridgeJS());
            // イカ墨翻訳（ボタンを隠すしくみ入り）→ ムンピアくん → イカ墨原文 の順に入れる（イカ墨ノベルのページだけ）
            foreach (var name in new[] { KzInject.Translator, KzInject.Munpia, KzInject.Genbun })
            {
                var js = KzInject.Build(bridge.Token, name);
                if (js.Length == 0) continue;
                await core.AddScriptToExecuteOnDocumentCreatedAsync(KzInject.AtDocumentEnd("if(location.hostname!=='ikazu23.github.io')return;", js));
            }
            core.WebMessageReceived += (s, e) => bridge.OnMessage(e);
            core.NewWindowRequested += (s, e) =>
            {
                e.Handled = true;
                Uri u;
                if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out u)) return;
                if (u.Scheme != "http" && u.Scheme != "https") return;
                if (u.Host == "ikazu23.github.io" || u.Host == "accounts.google.com") App.OpenExternal(u.AbsoluteUri);
                else OpenBrowser(u.AbsoluteUri);
            };
            core.NavigationStarting += (s, e) =>
            {
                Uri u;
                if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out u)) return;
                if (u.Scheme != "http" && u.Scheme != "https") return;
                if (u.Host == "ikazu23.github.io") return;
                // イカ墨ノベルの外へは、この画面では行かない（リディなどは「開く画面」、Googleのログインはいつものブラウザ）
                e.Cancel = true;
                if (u.Host == "accounts.google.com") App.OpenExternal(u.AbsoluteUri);
                else OpenBrowser(u.AbsoluteUri);
            };
            core.ProcessFailed += (s, e) =>
            {
                Toast.Show(this, "画面が止まったので、開き直しました");
                try { core.Reload(); } catch { }
            };
            core.ContainsFullScreenElementChanged += (s, e) => SetFullScreen(core.ContainsFullScreenElement);
            KzInject.UpdateAsync();
            var start = App.NovelUrl;
            foreach (var a in pendingArgs ?? new string[0]) if (a != null && a.StartsWith("--url=", StringComparison.Ordinal)) start = a.Substring(6);
            core.Navigate(start);
            core.NavigationCompleted += FirstLoaded;
        }

        void FirstLoaded(object s, CoreWebView2NavigationCompletedEventArgs e)
        {
            view.CoreWebView2.NavigationCompleted -= FirstLoaded;
            ready = true;
            var a = pendingArgs; pendingArgs = null;
            if (a != null) HandleArgs(a);
        }

        FormBorderStyle oldBorder;
        FormWindowState oldState;
        bool full;
        public void SetFullScreen(bool on)
        {
            if (on == full) return;
            full = on;
            if (on) { oldBorder = FormBorderStyle; oldState = WindowState; FormBorderStyle = FormBorderStyle.None; WindowState = FormWindowState.Normal; WindowState = FormWindowState.Maximized; }
            else { FormBorderStyle = oldBorder; WindowState = oldState; }
        }

        /// <summary>2つめに開かれたときの引数（ikasumi-novel://auth?... ＝ Googleのログインから戻ってきた）</summary>
        public void HandleArgs(string[] args)
        {
            if (!ready) { pendingArgs = args; return; }
            foreach (var a in args ?? new string[0])
            {
                if (a == null || !a.StartsWith(App.Scheme + "://", StringComparison.OrdinalIgnoreCase)) continue;
                Uri u;
                if (!Uri.TryCreate(a.Trim(), UriKind.Absolute, out u)) continue;
                if (u.Host.Equals("auth", StringComparison.OrdinalIgnoreCase))
                {
                    var q = u.Query.TrimStart('?');
                    var js = "window.kzPcAuth?window.kzPcAuth(" + new JavaScriptSerializer().Serialize(q) + "):false";
                    var _ = view.CoreWebView2.ExecuteScriptAsync(js);
                }
            }
            BringFront();
        }

        void BringFront()
        {
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Show();
            TopMost = true; TopMost = false;
            Activate();
        }

        /// <summary>リディ・カカオなどを開く画面</summary>
        public void OpenBrowser(string url)
        {
            if (Env == null) return;
            if (browser == null || browser.IsDisposed) { browser = new BrowserView(this); Controls.Add(browser); }
            browser.ShowAndGo(string.IsNullOrEmpty(url) || !url.StartsWith("http", StringComparison.Ordinal) ? null : url);
        }

        /// <summary>窓の題名（サイトを開いているときはページの題名も）</summary>
        public void SetTitle(string page) { Text = string.IsNullOrEmpty(page) ? "イカ墨ノベル" : page + " - イカ墨ノベル"; }

        /// <summary>開く画面を閉じてノベルに戻ってきたとき：訳した話を取り込んでもらう</summary>
        public void OnBrowserHidden()
        {
            BringFront();
            try { var _ = view.CoreWebView2.ExecuteScriptAsync("try{window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));}catch(e){}"); } catch { }
        }
    }
}
