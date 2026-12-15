using System;
using System.Drawing;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace IkasumiNovel
{
    /// <summary>
    /// リディ・カカオ・Postype・晋江・AO3・Munpia を開く画面。開いたページにイカ墨翻訳・イカ墨原文（Munpia はムンピアくんも）を差し込む。
    /// 訳した話・原文は、イカ墨ノベルと同じ保存場所に入るので、ノベルに戻ると取り込まれる。
    /// </summary>
    sealed class BrowserForm : Form
    {
        static readonly Color Teal = Color.FromArgb(0x11, 0xB8, 0xB8), TealDark = Color.FromArgb(0x0B, 0x8A, 0x8A);
        static readonly Color Ink = Color.FromArgb(0x2B, 0x3A, 0x3A), Sub = Color.FromArgb(0x6B, 0x7A, 0x7A), Rec = Color.FromArgb(0xC4, 0x61, 0x3A);

        /// <summary>サイト：表示名・最初に開くページ・ホスト名の終わり</summary>
        static readonly string[][] Sites =
        {
            new[] { "リディ", "https://ridibooks.com/", "ridibooks.com" },
            new[] { "カカオ", "https://page.kakao.com/", "kakao.com" },
            new[] { "Postype", "https://www.postype.com/", "postype.com" },
            new[] { "晋江", "https://www.jjwxc.net/", "jjwxc.net" },
            new[] { "AO3", "https://archiveofourown.org/", "archiveofourown.org" },
            new[] { "Munpia", "https://www.munpia.com/", "munpia.com" },
        };

        readonly MainForm main;
        readonly WebView2 view = new WebView2();
        readonly ToolStrip bar = new ToolStrip();
        readonly ToolStripTextBox address = new ToolStripTextBox();
        readonly ToolStripButton btnTr, btnSrc, btnBack;
        readonly ToolStripButton[] chips = new ToolStripButton[Sites.Length];
        readonly Timer tick = new Timer { Interval = 1000 };
        KzBridge bridge;
        Task initTask;
        bool reallyClose;
        string pendingUrl;

        public BrowserForm(MainForm main)
        {
            this.main = main;
            Text = "イカ墨ノベル - サイトを開く";
            var ic = App.AppIcon();
            if (ic != null) Icon = ic;
            Font = new Font("Meiryo UI", 9.75f);
            App.RestoreBounds(this, "browser", new Size(1200, 860));

            bar.GripStyle = ToolStripGripStyle.Hidden;
            bar.Padding = new Padding(6, 4, 6, 4);
            bar.ImageScalingSize = new Size(16, 16);
            bar.BackColor = Color.White;
            bar.RenderMode = ToolStripRenderMode.System;
            bar.Font = new Font("Meiryo UI", 10f);
            bar.CanOverflow = true;

            var novel = Btn("◀ ノベル", "イカ墨ノベルに戻る", (s, e) => HideToNovel());
            novel.ForeColor = TealDark;
            novel.Font = new Font(bar.Font, FontStyle.Bold);
            btnBack = Btn("←", "前のページ", (s, e) => { if (view.CoreWebView2 != null && view.CoreWebView2.CanGoBack) view.CoreWebView2.GoBack(); });
            var reload = Btn("⟳", "読み込み直す", (s, e) => { if (view.CoreWebView2 != null) view.CoreWebView2.Reload(); });
            bar.Items.Add(novel);
            bar.Items.Add(new ToolStripSeparator());
            bar.Items.Add(btnBack);
            bar.Items.Add(reload);
            bar.Items.Add(new ToolStripSeparator());
            for (int i = 0; i < Sites.Length; i++)
            {
                int k = i;
                chips[i] = Btn(Sites[i][0], Sites[i][1], (s, e) => OpenSite(k));
                chips[i].ForeColor = Sub;
                bar.Items.Add(chips[i]);
            }
            bar.Items.Add(new ToolStripSeparator());
            address.AutoSize = false;
            address.Width = 320;
            address.ToolTipText = "開くページのURL（Enterで開く）";
            address.KeyDown += (s, e) => { if (e.KeyCode == Keys.Enter) { e.SuppressKeyPress = true; GoTyped(); } };
            bar.Items.Add(address);
            bar.Items.Add(Btn("開く", "URLを開く", (s, e) => GoTyped()));

            var menu = Btn("≡ メニュー", "イカ墨翻訳・イカ墨原文のメニュー", (s, e) => Js("window.__kzMenu&&window.__kzMenu()"));
            var gear = Btn("⚙ 設定", "イカ墨翻訳の設定", (s, e) => Js("window.__kzGear&&window.__kzGear()"));
            btnTr = Btn("訳す", "訳す（右クリックで、この話の「挿絵あり」の切り替え）", (s, e) => TapTranslate());
            btnTr.Font = new Font(bar.Font, FontStyle.Bold);
            btnTr.ForeColor = Color.White;
            btnTr.BackColor = Teal;
            btnTr.Padding = new Padding(10, 0, 10, 0);
            btnTr.MouseUp += (s, e) => { if (e.Button == MouseButtons.Right) Js("window.__kzLong&&window.__kzLong()"); };
            btnSrc = Btn("原文", "原文を取り出す（右クリックでメニュー）", (s, e) => TapSource());
            btnSrc.MouseUp += (s, e) => { if (e.Button == MouseButtons.Right) Js("window.__kzSrcLong&&window.__kzSrcLong()"); };
            foreach (var it in new ToolStripItem[] { menu, gear, btnTr, btnSrc }) { it.Alignment = ToolStripItemAlignment.Right; bar.Items.Add(it); }

            view.Dock = DockStyle.Fill;
            Controls.Add(view);
            Controls.Add(bar);
            bar.Dock = DockStyle.Top;

            tick.Tick += (s, e) => LabelTick();
            Resize += (s, e) => FitAddress();
            FormClosing += (s, e) =>
            {
                App.SaveBounds(this, "browser");
                if (!reallyClose && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; HideToNovel(); }
            };
            initTask = InitAsync();
        }

        ToolStripButton Btn(string text, string tip, EventHandler click)
        {
            var b = new ToolStripButton(text) { ToolTipText = tip, DisplayStyle = ToolStripItemDisplayStyle.Text, ForeColor = Ink, Margin = new Padding(1, 0, 1, 0) };
            b.Click += click;
            return b;
        }

        void FitAddress()
        {
            int used = 0;
            foreach (ToolStripItem it in bar.Items) if (it != address && it.Visible) used += it.Width + it.Margin.Horizontal;
            address.Width = Math.Max(160, Math.Min(520, bar.ClientSize.Width - used - 40));
        }

        async Task InitAsync()
        {
            try { await view.EnsureCoreWebView2Async(main.Env); }
            catch (Exception ex) { Toast.Show(this, "画面の準備ができませんでした：" + ex.Message); return; }
            var core = view.CoreWebView2;
            bridge = new KzBridge(view, false, this);
            bridge.OnBack = HideToNovel;
            core.AddHostObjectToScript("kz", new KzHost(bridge.Token));
            await core.AddScriptToExecuteOnDocumentCreatedAsync(KzInject.PcBridgeJS());
            // Munpia：ムンピアくんは、ページが本文を描く前（いちばん最初）に入れる必要がある
            var mp = KzInject.Build(bridge.Token, KzInject.Munpia);
            if (mp.Length > 0)
                await core.AddScriptToExecuteOnDocumentCreatedAsync("if(window.top===window.self&&/(^|\\.)munpia\\.com$/.test(location.hostname)){\n" + mp + "\n}");
            // イカ墨翻訳を先に入れる（丸いボタンを隠すしくみが先に動く）→ イカ墨原文。ログインの画面には入れない
            var skip = "var h=location.hostname.toLowerCase();if(!/^https?:$/.test(location.protocol)||/^(accounts|login)\\./.test(h)||h==='ikazu23.github.io')return;";
            foreach (var name in new[] { KzInject.Translator, KzInject.Genbun })
            {
                var js = KzInject.Build(bridge.Token, name);
                if (js.Length > 0) await core.AddScriptToExecuteOnDocumentCreatedAsync(KzInject.AtDocumentEnd(skip, js));
            }
            core.WebMessageReceived += (s, e) => bridge.OnMessage(e);
            core.NewWindowRequested += (s, e) =>
            {
                // 新しいタブで開くリンクは、この画面で開く
                e.Handled = true;
                if (!string.IsNullOrEmpty(e.Uri) && e.Uri.StartsWith("http", StringComparison.Ordinal)) core.Navigate(e.Uri);
            };
            core.NavigationStarting += (s, e) =>
            {
                Uri u;
                if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out u)) return;
                var sch = u.Scheme.ToLowerInvariant();
                if (sch == "http" || sch == "https" || sch == "about" || sch == "blob" || sch == "data" || sch == "javascript") return;
                e.Cancel = true;   // アプリを開くリンク（kakaotalk: など）は開かない
            };
            core.SourceChanged += (s, e) => MarkSite();
            core.HistoryChanged += (s, e) => btnBack.Enabled = core.CanGoBack;
            core.DocumentTitleChanged += (s, e) => Text = (string.IsNullOrEmpty(core.DocumentTitle) ? "" : core.DocumentTitle + " - ") + "イカ墨ノベル";
            core.NavigationCompleted += (s, e) =>
            {
                MarkSite();
                var url = core.Source;
                if (url != null && url.StartsWith("http", StringComparison.Ordinal))
                {
                    Prefs.Set("kzb.last", url);
                    var i = SiteOf(url);
                    if (i >= 0) Prefs.Set("kzb.last:" + i, url);
                }
            };
            core.ProcessFailed += (s, e) =>
            {
                Toast.Show(this, "ページが重すぎて止まったので、開き直しました");
                try { core.Reload(); } catch { }
            };
            core.ContainsFullScreenElementChanged += (s, e) => SetFullScreen(core.ContainsFullScreenElement);
            var first = pendingUrl ?? Prefs.Get("kzb.last") ?? Sites[0][1];
            pendingUrl = null;
            if (!first.StartsWith("http", StringComparison.Ordinal)) first = Sites[0][1];
            core.Navigate(first);
        }

        public async void ShowAndGo(string url)
        {
            if (!Visible) Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            tick.Start();
            FitAddress();
            if (view.CoreWebView2 == null)
            {
                if (url != null) pendingUrl = url;
                if (initTask != null) await initTask;
                return;
            }
            if (url != null) view.CoreWebView2.Navigate(url);
        }

        void HideToNovel()
        {
            tick.Stop();
            Hide();
            main.OnBrowserHidden();
        }

        public void CloseForReal() { reallyClose = true; try { Close(); } catch { } }

        void Js(string code) { if (view.CoreWebView2 != null) { var _ = view.CoreWebView2.ExecuteScriptAsync(code); } }

        async void TapTranslate()
        {
            if (view.CoreWebView2 == null) return;
            var r = await view.CoreWebView2.ExecuteScriptAsync("window.__kzTap?window.__kzTap():false");
            if (r != "true") Toast.Show(this, "このページでは、まだ翻訳の準備ができていません");
        }
        async void TapSource()
        {
            if (view.CoreWebView2 == null) return;
            var r = await view.CoreWebView2.ExecuteScriptAsync("window.__kzSrc?window.__kzSrc():''");
            if (r == "\"\"" || r == "null") Toast.Show(this, "このページでは、まだ原文を取り出す準備ができていません");
        }

        bool ticking;
        async void LabelTick()
        {
            if (ticking || view.CoreWebView2 == null || !Visible) return;
            ticking = true;
            try
            {
                var r = await view.CoreWebView2.ExecuteScriptAsync("(function(){try{return [window.__kzLabel?window.__kzLabel():'',window.__kzSrcState?window.__kzSrcState():'none'];}catch(e){return ['','none'];}})()");
                var a = new JavaScriptSerializer().DeserializeObject(r) as object[];
                var lab = a != null && a.Length > 0 ? a[0] as string ?? "" : "";
                var src = a != null && a.Length > 1 ? a[1] as string ?? "" : "";
                // 訳すボタン：訳す／原文に戻す／訳している最中
                btnTr.Text = lab.Contains("busy") ? "訳し中…" : lab.Contains("orig") ? "原文に戻す" : "訳す";
                btnTr.BackColor = lab.Length == 0 ? Color.FromArgb(0x9C, 0xD8, 0xD8) : lab.Contains("busy") ? TealDark : Teal;
                bool rec = src.Contains("rec");
                btnSrc.Text = src.Contains("mp") ? "読む" : rec ? "● 記録中" : "原文";
                btnSrc.ForeColor = rec ? Rec : Ink;
            }
            catch { }
            finally { ticking = false; }
        }

        static int SiteOf(string url)
        {
            Uri u;
            if (!Uri.TryCreate(url, UriKind.Absolute, out u)) return -1;
            var h = u.Host.ToLowerInvariant();
            for (int i = 0; i < Sites.Length; i++) if (h == Sites[i][2] || h.EndsWith("." + Sites[i][2], StringComparison.Ordinal)) return i;
            return -1;
        }

        void MarkSite()
        {
            var url = view.CoreWebView2 != null ? view.CoreWebView2.Source : null;
            if (!address.Focused) address.Text = url ?? "";
            var cur = SiteOf(url);
            for (int i = 0; i < chips.Length; i++)
            {
                chips[i].Checked = i == cur;
                chips[i].ForeColor = i == cur ? TealDark : Sub;
                chips[i].Font = new Font(bar.Font, i == cur ? FontStyle.Bold : FontStyle.Regular);
            }
            btnBack.Enabled = view.CoreWebView2 != null && view.CoreWebView2.CanGoBack;
        }

        void OpenSite(int i) { Go(Prefs.Get("kzb.last:" + i) ?? Sites[i][1]); }

        void GoTyped()
        {
            var u = (address.Text ?? "").Trim();
            if (u.Length == 0) return;
            if (!u.StartsWith("http", StringComparison.OrdinalIgnoreCase)) u = "https://" + u;
            Go(u);
        }

        void Go(string url)
        {
            if (view.CoreWebView2 == null) { pendingUrl = url; return; }
            try { view.CoreWebView2.Navigate(url); } catch (Exception ex) { Toast.Show(this, "開けませんでした：" + ex.Message); }
        }

        FormBorderStyle oldBorder;
        FormWindowState oldState;
        bool full;
        void SetFullScreen(bool on)
        {
            if (on == full) return;
            full = on;
            bar.Visible = !on;
            if (on) { oldBorder = FormBorderStyle; oldState = WindowState; FormBorderStyle = FormBorderStyle.None; WindowState = FormWindowState.Normal; WindowState = FormWindowState.Maximized; }
            else { FormBorderStyle = oldBorder; WindowState = oldState; }
        }
    }
}
