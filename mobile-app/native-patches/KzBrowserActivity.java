package com.k.ikasumi;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.PorterDuff;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.util.HashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * リディ・カカオ・Postype・晋江・AO3・Munpia を開く画面。開いたページにイカ墨翻訳（Munpia はムンピアくんも）を差し込む。
 * 訳した話・Munpia の原文は、アプリの中のイカ墨ノベルと同じ保存場所に入るので、ノベルに戻ると取り込まれる。
 *
 * 画面：上のバー（＜／サイトの切り替え／↻／🌐）＋ 下のタブバー（ノベル／設定／訳す／PC表示／メニュー）
 * 下のタブバーは、下へ読み進めている間は引っこみ、上へ戻すか画面の下の方をタップすると出てくる。
 */
public class KzBrowserActivity extends Activity {
    private static final int TEAL = Color.parseColor("#11b8b8");
    private static final int TEAL_DARK = Color.parseColor("#0b8a8a");
    private static final int INK = Color.parseColor("#2b3a3a");
    private static final int SUB = Color.parseColor("#6b7a7a");
    private static final int LINE = Color.parseColor("#e6eeee");
    private static final int SEG = Color.parseColor("#eef5f5");

    /** サイト：表示名・最初に開くページ・ホスト名の終わり */
    private static final String[][] SITES = {
        {"リディ", "https://ridibooks.com/", "ridibooks.com"},
        {"カカオ", "https://page.kakao.com/", "kakao.com"},
        {"Postype", "https://www.postype.com/", "postype.com"},
        {"晋江", "https://www.jjwxc.net/", "jjwxc.net"},
        {"起点", "https://www.qidian.com/", "qidian.com"},
        {"AO3", "https://archiveofourown.org/", "archiveofourown.org"},
        {"Munpia", "https://www.munpia.com/", "munpia.com"},
    };

    /** PC表示（UAがWindows）のときだけ、navigator の端末情報をPCのものにする */
    private static final String PC_LOOK_JS =
        "(function(){try{if(!/Windows NT/.test(navigator.userAgent))return;" +
        "var v=(navigator.userAgent.match(/Chrome\\/(\\d+)/)||[])[1]||'120';" +
        "var br=[{brand:'Chromium',version:v},{brand:'Google Chrome',version:v},{brand:'Not_A Brand',version:'24'}];" +
        "var d={brands:br,mobile:false,platform:'Windows'," +
        "getHighEntropyValues:function(){return Promise.resolve({brands:br,mobile:false,platform:'Windows',platformVersion:'10.0.0',architecture:'x86',bitness:'64',model:'',uaFullVersion:v+'.0.0.0',fullVersionList:br});}," +
        "toJSON:function(){return {brands:br,mobile:false,platform:'Windows'};}};" +
        "var P=Navigator.prototype;" +
        "Object.defineProperty(P,'userAgentData',{get:function(){return d;},configurable:true});" +
        "Object.defineProperty(P,'platform',{get:function(){return 'Win32';},configurable:true});" +
        "}catch(e){}})();";

    private WebView wv;
    private ProgressBar bar;
    private KzBridge bridge;
    private String trCode, mpCode, gbCode;
    private SharedPreferences prefs;
    private String mobileUa, desktopUa;
    private final TextView[] chips = new TextView[SITES.length];
    private FrameLayout bottomWrap;
    private TextView trLabel;
    private ImageView trIcon;
    private LinearLayout trCircle;
    private ImageView pcIcon, srcIcon;
    private TextView srcLabel;
    private boolean bottomShown = true, busyNow = false;
    private ValueCallback<Uri[]> fileCb;
    private static final int FILE_REQ = 7301;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private int dp(float v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }

    private int icon(String name) { return getResources().getIdentifier(name, "drawable", getPackageName()); }

    private ImageView iconBtn(String name, String desc, View.OnClickListener l) {
        ImageView b = new ImageView(this);
        int id = icon(name);
        if (id != 0) b.setImageResource(id);
        b.setColorFilter(INK, PorterDuff.Mode.SRC_IN);
        b.setScaleType(ImageView.ScaleType.CENTER);
        b.setContentDescription(desc);
        b.setOnClickListener(l);
        b.setBackgroundResource(android.R.drawable.list_selector_background);
        return b;
    }

    private GradientDrawable round(int color, float radiusDp) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(radiusDp));
        return g;
    }

    // ── 下のタブバーの1つ（アイコン＋小さい文字） ──
    private LinearLayout tabItem(String iconName, String label, View.OnClickListener l, ImageView[] outIcon, TextView[] outLabel) {
        LinearLayout it = new LinearLayout(this);
        it.setOrientation(LinearLayout.VERTICAL);
        it.setGravity(Gravity.CENTER);
        it.setOnClickListener(l);
        it.setBackgroundResource(android.R.drawable.list_selector_background);
        ImageView iv = new ImageView(this);
        int id = icon(iconName);
        if (id != 0) iv.setImageResource(id);
        iv.setColorFilter(SUB, PorterDuff.Mode.SRC_IN);
        it.addView(iv, new LinearLayout.LayoutParams(dp(24), dp(24)));
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(SUB);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        tv.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(2);
        it.addView(tv, lp);
        if (outIcon != null) outIcon[0] = iv;
        if (outLabel != null) outLabel[0] = tv;
        return it;
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        prefs = getSharedPreferences("kzbrowser", MODE_PRIVATE);

        FrameLayout root = new FrameLayout(this);
        root.setFitsSystemWindows(true);
        root.setBackgroundColor(Color.WHITE);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        root.addView(col, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // ── 上のバー ──
        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setBackgroundColor(Color.WHITE);
        top.setPadding(dp(4), 0, dp(4), 0);
        top.addView(iconBtn("kz_ic_back", "ノベルに戻る", v -> finish()), new LinearLayout.LayoutParams(dp(42), dp(42)));

        HorizontalScrollView sc = new HorizontalScrollView(this);
        sc.setHorizontalScrollBarEnabled(false);
        LinearLayout seg = new LinearLayout(this);
        seg.setOrientation(LinearLayout.HORIZONTAL);
        seg.setBackground(round(SEG, 11));
        seg.setPadding(dp(3), dp(3), dp(3), dp(3));
        for (int i = 0; i < SITES.length; i++) {
            final int idx = i;
            TextView c = new TextView(this);
            c.setText(SITES[i][0]);
            c.setSingleLine(true);
            c.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            c.setTypeface(Typeface.DEFAULT_BOLD);
            c.setTextColor(SUB);
            c.setGravity(Gravity.CENTER);
            c.setPadding(dp(11), 0, dp(11), 0);
            c.setOnClickListener(v -> openSite(idx));
            seg.addView(c, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(30)));
            chips[i] = c;
        }
        sc.addView(seg, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        LinearLayout.LayoutParams scLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        scLp.leftMargin = dp(2);
        scLp.rightMargin = dp(4);
        top.addView(sc, scLp);
        top.addView(iconBtn("kz_ic_reload", "読み込み直す", v -> wv.reload()), new LinearLayout.LayoutParams(dp(40), dp(42)));
        pcIcon = iconBtn("kz_ic_pc", "PC表示の切り替え", v -> togglePc());
        top.addView(pcIcon, new LinearLayout.LayoutParams(dp(40), dp(42)));
        top.addView(iconBtn("kz_ic_globe", "URLを開く", v -> askUrl()), new LinearLayout.LayoutParams(dp(40), dp(42)));
        col.addView(top, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(50)));
        View line = new View(this);
        line.setBackgroundColor(LINE);
        col.addView(line, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1));

        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        bar.setProgressTintList(ColorStateList.valueOf(TEAL));
        col.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(2)));

        wv = new WebView(this);
        col.addView(wv, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        // ── 下のタブバー（本文の上に重ねる。読んでいる間は下に引っこむ） ──
        bottomWrap = new FrameLayout(this);
        bottomWrap.setClipChildren(false);
        LinearLayout tabs = new LinearLayout(this);
        tabs.setOrientation(LinearLayout.HORIZONTAL);
        tabs.setGravity(Gravity.CENTER_VERTICAL);
        tabs.setBackgroundColor(Color.WHITE);
        tabs.setElevation(dp(6));
        FrameLayout.LayoutParams tabsLp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(60), Gravity.BOTTOM);
        bottomWrap.addView(tabs, tabsLp);
        tabs.addView(tabItem("kz_ic_book", "ノベル", v -> finish(), null, null), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));
        // 原文：イカ墨原文の「原」（Munpia ではムンピアくんの「読」）。長押しは「挿絵あり」の印（Munpia はムンピアのメニュー）
        ImageView[] srcI = new ImageView[1];
        TextView[] srcL = new TextView[1];
        LinearLayout srcTab = tabItem("kz_ic_src", "原文", v -> tapSource(), srcI, srcL);
        srcTab.setOnLongClickListener(v -> { js("window.__kzSrcLong&&window.__kzSrcLong()"); return true; });
        tabs.addView(srcTab, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));
        srcIcon = srcI[0];
        srcLabel = srcL[0];
        tabs.addView(new View(this), new LinearLayout.LayoutParams(dp(76), ViewGroup.LayoutParams.MATCH_PARENT)); // 真ん中の「訳す」の場所
        tabs.addView(tabItem("kz_ic_gear", "設定", v -> js("window.__kzGear&&window.__kzGear()"), null, null), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));
        tabs.addView(tabItem("kz_ic_menu", "メニュー", v -> js("window.__kzMenu&&window.__kzMenu()"), null, null), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));

        // 真ん中の丸い「訳す」（少し上に飛び出す）
        trCircle = new LinearLayout(this);
        trCircle.setOrientation(LinearLayout.VERTICAL);
        trCircle.setGravity(Gravity.CENTER);
        GradientDrawable circle = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[]{Color.parseColor("#14c7c7"), TEAL_DARK});
        circle.setShape(GradientDrawable.OVAL);
        circle.setStroke(dp(4), Color.WHITE);
        trCircle.setBackground(circle);
        trCircle.setElevation(dp(10));
        trIcon = new ImageView(this);
        int trId = icon("kz_ic_tr");
        if (trId != 0) trIcon.setImageResource(trId);
        trIcon.setColorFilter(Color.WHITE, PorterDuff.Mode.SRC_IN);
        trCircle.addView(trIcon, new LinearLayout.LayoutParams(dp(22), dp(22)));
        trLabel = new TextView(this);
        trLabel.setText("訳す");
        trLabel.setTextColor(Color.WHITE);
        trLabel.setTypeface(Typeface.DEFAULT_BOLD);
        trLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        trLabel.setGravity(Gravity.CENTER);
        trCircle.addView(trLabel);
        trCircle.setOnClickListener(v -> tapTranslate());
        trCircle.setOnLongClickListener(v -> { js("window.__kzLong&&window.__kzLong()"); return true; });
        FrameLayout.LayoutParams cLp = new FrameLayout.LayoutParams(dp(66), dp(66), Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        cLp.bottomMargin = dp(18);
        bottomWrap.addView(trCircle, cLp);

        root.addView(bottomWrap, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(90), Gravity.BOTTOM));
        root.setClipChildren(false);
        setContentView(root);

        // ── 本文の画面 ──
        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        // アプリの中の画面だと分からないようにする（ふつうのChromeと同じ見え方）
        mobileUa = s.getUserAgentString().replace("; wv)", ")").replace(" Version/4.0", "");
        String chromeVer = "120.0.0.0";
        Matcher m = Pattern.compile("Chrome/([\\d.]+)").matcher(mobileUa);
        if (m.find()) chromeVer = m.group(1);
        desktopUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + chromeVer + " Safari/537.36";
        s.setUserAgentString(mobileUa);
        setUaMeta(s, false);
        // アプリの中の画面は、ふつう「X-Requested-With: アプリ名」をサイトに送る。
        // Munpia などはこれを見て「モバイルアプリを使ってください」（400 A002_19019）と断るので、送らないようにする
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
                WebSettingsCompat.setRequestedWithHeaderOriginAllowList(s, new HashSet<String>());
            }
        } catch (Exception ignored) { }
        // PC表示のときは、ページの中から見える端末の情報もPCに合わせる（アプリの中の画面・スマホだと分からないように）
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                Set<String> all = new HashSet<>();
                all.add("*");
                WebViewCompat.addDocumentStartJavaScript(wv, PC_LOOK_JS, all);
            }
        } catch (Exception ignored) { }
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(wv, true);

        trCode = KzInject.translator(this);
        mpCode = KzInject.script(this, KzInject.MUNPIA);
        gbCode = KzInject.script(this, KzInject.GENBUN);
        bridge = new KzBridge(this, wv, false);
        bridge.scrollListener = dir -> showBottom(dir <= 0);
        wv.addJavascriptInterface(bridge, "kzNative");

        // Munpia：ムンピアくんは、ページが本文を描く前（いちばん最初）に入れる必要がある
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                String mp = KzInject.buildFor(this, bridge.token, mpCode, KzInject.MUNPIA);
                if (!mp.isEmpty()) {
                    Set<String> rules = new HashSet<>();
                    rules.add("https://munpia.com");
                    rules.add("https://*.munpia.com");
                    WebViewCompat.addDocumentStartJavaScript(wv, mp, rules);
                }
            }
        } catch (Exception ignored) { }

        wv.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                String sch = u.getScheme();
                if ("http".equals(sch) || "https".equals(sch)) {
                    // PC表示にするサイトと、スマホ表示のサイトを行き来したら、見え方を切り替えて開き直す
                    if (req.isForMainFrame() && fixUa(u.toString())) { view.loadUrl(u.toString()); return true; }
                    return false;
                }
                try {
                    Intent i;
                    if ("intent".equals(sch)) {
                        i = Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME);
                        try { startActivity(i); return true; } catch (Exception e) {
                            String fb = i.getStringExtra("browser_fallback_url");
                            if (fb != null) view.loadUrl(fb);
                            return true;
                        }
                    }
                    i = new Intent(Intent.ACTION_VIEW, u);
                    startActivity(i);
                } catch (Exception ignored) { }
                return true;
            }

            // 画面の中身（WebView）が落ちたとき：アプリごと止まらないように、記録してこの画面を閉じる
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                boolean crashed = false;
                try { crashed = detail != null && detail.didCrash(); } catch (Throwable ignored) { }
                KzCrash.write(KzBrowserActivity.this, "[サイトの画面が落ちた] " + (crashed ? "中でエラー" : "メモリ不足でAndroidに止められた") + "  " + view.getUrl());
                try { ((ViewGroup) view.getParent()).removeView(view); view.destroy(); } catch (Throwable ignored) { }
                wv = null;
                finish();
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                inject(view, url);
                markSite(url);
                showBottom(true);
                if (url != null && url.startsWith("http")) {
                    SharedPreferences.Editor ed = prefs.edit().putString("last", url);
                    int si = siteOf(url);
                    if (si >= 0) ed.putString("last@" + SITES[si][2], url); // サイトごとの最後のページ（並び順ではなくサイト名で覚える）
                    ed.apply();
                }
            }
        });
        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                try {
                    Intent i = params.createIntent();
                    i.setType("*/*");   // .json が選べない端末があるので、全部のファイルを出す
                    startActivityForResult(Intent.createChooser(i, "ファイルを選ぶ"), FILE_REQ);
                } catch (Exception e) {
                    fileCb = null;
                    cb.onReceiveValue(null);
                    return false;
                }
                return true;
            }

            @Override
            public void onProgressChanged(WebView view, int p) {
                bar.setProgress(p);
                bar.setVisibility(p >= 100 ? View.INVISIBLE : View.VISIBLE);
            }
        });

        String url = getIntent().getStringExtra("url");
        if (url == null || url.isEmpty()) url = prefs.getString("last", SITES[0][1]);
        go(url);
    }

    private void js(String code) { if (wv != null) wv.evaluateJavascript(code, null); }

    private void inject(WebView view, String url) {
        if (!KzInject.allowed(url, false)) return;
        // イカ墨翻訳を先に入れる（丸いボタンを隠すしくみが先に動くので、あとから出るボタンも一瞬も見えない）
        String tr = KzInject.buildFor(this, bridge.token, trCode, KzInject.TRANSLATOR);
        if (!tr.isEmpty()) view.evaluateJavascript(tr, null);
        if (KzInject.isMunpia(url)) {
            String mp = KzInject.buildFor(this, bridge.token, mpCode, KzInject.MUNPIA);
            if (!mp.isEmpty()) view.evaluateJavascript(mp, null);   // 最初に入れられなかったときの予備（入っていれば何もしない）
        }
        String gb = KzInject.buildFor(this, bridge.token, gbCode, KzInject.GENBUN);   // イカ墨原文
        if (!gb.isEmpty()) view.evaluateJavascript(gb, null);
    }

    // ── サイト ──
    private int siteOf(String url) {
        if (url == null) return -1;
        String h = Uri.parse(url).getHost();
        if (h == null) return -1;
        h = h.toLowerCase();
        for (int i = 0; i < SITES.length; i++) if (h.equals(SITES[i][2]) || h.endsWith("." + SITES[i][2])) return i;
        return -1;
    }

    private void openSite(int i) {
        String u = prefs.getString("last@" + SITES[i][2], null);
        // 前の版は並び順の番号で覚えていた：そのサイトのページのときだけ使う（タブを足して番号がずれても、別のサイトを開かない）
        if (u == null) { String old = prefs.getString("last:" + i, null); if (old != null && siteOf(old) == i) u = old; }
        go(u != null ? u : SITES[i][1]);
    }

    private void markSite(String url) {
        int cur = siteOf(url);
        for (int i = 0; i < chips.length; i++) {
            boolean on = i == cur;
            chips[i].setTextColor(on ? TEAL_DARK : SUB);
            chips[i].setBackground(on ? round(Color.WHITE, 8) : null);
            chips[i].setElevation(on ? dp(1) : 0);
        }
        boolean pc = isPc(url);
        pcIcon.setColorFilter(pc ? TEAL_DARK : INK, PorterDuff.Mode.SRC_IN);
        pcIcon.setAlpha(pc ? 1f : 0.55f);
    }

    // ── PC表示（サイトごとに覚える。Munpia は最初からPC表示） ──
    private String hostOf(String url) {
        if (url == null) return "";
        String h = Uri.parse(url).getHost();
        if (h == null) return "";
        h = h.toLowerCase();
        int si = siteOf(url);
        return si >= 0 ? SITES[si][2] : h;
    }

    private boolean isPc(String url) {
        String h = hostOf(url);
        if (h.isEmpty()) return false;
        return prefs.getBoolean("pc:" + h, h.equals("munpia.com"));
    }

    /** 見え方（UA）をそのページ用にする。変えたら true */
    private boolean fixUa(String url) {
        boolean pc = isPc(url);
        String want = pc ? desktopUa : mobileUa;
        WebSettings s = wv.getSettings();
        if (want.equals(s.getUserAgentString())) return false;
        s.setUserAgentString(want);
        setUaMeta(s, pc);
        return true;
    }

    /**
     * サイトに送る「端末の情報」（Sec-CH-UA など）も、見え方に合わせる。
     * アプリの中の画面は何もしないと「Android WebView・スマホ」と送るので、PC表示にしても
     * Munpia などに「アプリの中の画面だ」と分かって断られる（400 A002_19019）。
     * 新しい部品（androidx.webkit 1.12 以降）の機能なので、なければ何もしない（名前で呼んで、ビルドが止まらないようにする）
     */
    private void setUaMeta(WebSettings s, boolean pc) {
        try {
            if (!WebViewFeature.isFeatureSupported("USER_AGENT_METADATA")) return;
            String ver = "120.0.0.0";
            Matcher m = Pattern.compile("Chrome/([\\d.]+)").matcher(mobileUa);
            if (m.find()) ver = m.group(1);
            String major = ver.split("\\.")[0];
            Class<?> bvB = Class.forName("androidx.webkit.UserAgentMetadata$BrandVersion$Builder");
            java.util.List<Object> brands = new java.util.ArrayList<>();
            String[][] names = {{"Chromium", major, ver}, {"Google Chrome", major, ver}, {"Not_A Brand", "24", "24.0.0.0"}};
            for (String[] n : names) {
                Object b = bvB.getConstructor().newInstance();
                bvB.getMethod("setBrand", String.class).invoke(b, n[0]);
                bvB.getMethod("setMajorVersion", String.class).invoke(b, n[1]);
                bvB.getMethod("setFullVersion", String.class).invoke(b, n[2]);
                brands.add(bvB.getMethod("build").invoke(b));
            }
            Class<?> uaB = Class.forName("androidx.webkit.UserAgentMetadata$Builder");
            Object u = uaB.getConstructor().newInstance();
            uaB.getMethod("setBrandVersionList", java.util.List.class).invoke(u, brands);
            uaB.getMethod("setFullVersion", String.class).invoke(u, ver);
            uaB.getMethod("setPlatform", String.class).invoke(u, pc ? "Windows" : "Android");
            uaB.getMethod("setPlatformVersion", String.class).invoke(u, pc ? "10.0.0" : "14.0.0");
            uaB.getMethod("setArchitecture", String.class).invoke(u, pc ? "x86" : "");
            uaB.getMethod("setModel", String.class).invoke(u, pc ? "" : "K");
            uaB.getMethod("setMobile", boolean.class).invoke(u, !pc);
            try { uaB.getMethod("setBitness", int.class).invoke(u, pc ? 64 : 0); } catch (Exception ignored) { }
            Object meta = uaB.getMethod("build").invoke(u);
            Class<?> wsc = Class.forName("androidx.webkit.WebSettingsCompat");
            wsc.getMethod("setUserAgentMetadata", WebSettings.class, Class.forName("androidx.webkit.UserAgentMetadata")).invoke(null, s, meta);
        } catch (Throwable ignored) { }
    }

    private void go(String url) {
        fixUa(url);
        wv.loadUrl(url);
    }

    private void togglePc() {
        String url = wv.getUrl();
        String h = hostOf(url);
        if (h.isEmpty()) return;
        boolean now = !isPc(url);
        prefs.edit().putBoolean("pc:" + h, now).apply();
        Toast.makeText(this, now ? "PC表示にしました" : "スマホ表示にしました", Toast.LENGTH_SHORT).show();
        fixUa(url);
        markSite(url);
        wv.reload();
    }

    // ── 訳す ──
    private void tapTranslate() {
        showBottom(true);
        wv.evaluateJavascript("window.__kzTap?window.__kzTap():false", v -> {
            if (v == null || !v.contains("true")) Toast.makeText(this, "このページでは、まだ翻訳の準備ができていません", Toast.LENGTH_SHORT).show();
        });
    }

    private void tapSource() {
        showBottom(true);
        wv.evaluateJavascript("window.__kzSrc?window.__kzSrc():''", v -> {
            if (v == null || v.equals("\"\"") || v.equals("null")) Toast.makeText(this, "このページでは、まだ原文を取り出す準備ができていません", Toast.LENGTH_SHORT).show();
        });
    }

    private final Runnable labelTick = new Runnable() {
        @Override public void run() {
            if (wv == null) return;
            wv.evaluateJavascript("window.__kzLabel?window.__kzLabel():''", v -> {
                if (trLabel == null || v == null) return;
                // 丸いボタンの状態（訳す／原文に戻す／訳している最中）を、真ん中のボタンに出す
                busyNow = v.contains("busy");
                if (busyNow) { trLabel.setText("訳し中"); showBottom(true); }
                else if (v.contains("orig")) trLabel.setText("原文");
                else trLabel.setText("訳す");
                trCircle.setAlpha(v.equals("\"\"") ? 0.75f : 1f);
            });
            wv.evaluateJavascript("window.__kzSrcState?window.__kzSrcState():'none'", v -> {
                if (srcLabel == null || v == null) return;
                boolean rec = v.contains("rec");
                srcLabel.setText(v.contains("mp") ? "読む" : rec ? "記録中" : "原文");
                int col = rec ? Color.parseColor("#c4613a") : SUB;
                srcLabel.setTextColor(col);
                srcIcon.setColorFilter(col, PorterDuff.Mode.SRC_IN);
            });
            handler.postDelayed(this, 1000);
        }
    };

    // ── 下のタブバーを出す・隠す ──
    private void showBottom(boolean show) {
        if (bottomWrap == null) return;
        if (!show && busyNow) return;          // 訳している間は出したまま
        if (show == bottomShown) return;
        bottomShown = show;
        bottomWrap.animate().translationY(show ? 0 : bottomWrap.getHeight()).setDuration(180).start();
    }

    private void askUrl() {
        final EditText et = new EditText(this);
        et.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        et.setText(wv.getUrl());
        et.setSelectAllOnFocus(true);
        new AlertDialog.Builder(this)
            .setTitle("開くページのURL")
            .setView(et)
            .setPositiveButton("開く", (d, w) -> {
                String u = et.getText().toString().trim();
                if (u.isEmpty()) return;
                if (!u.startsWith("http")) u = "https://" + u;
                go(u);
            })
            .setNegativeButton("やめる", null)
            .show();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req != FILE_REQ || fileCb == null) return;
        Uri[] r = null;
        if (res == RESULT_OK && data != null && data.getData() != null) r = new Uri[]{ data.getData() };
        fileCb.onReceiveValue(r);
        fileCb = null;
    }

    @Override
    public void onBackPressed() {
        if (wv != null && wv.canGoBack()) wv.goBack();
        else super.onBackPressed();
    }

    @Override protected void onPause() { super.onPause(); handler.removeCallbacks(labelTick); if (wv != null) wv.onPause(); CookieManager.getInstance().flush(); }
    @Override protected void onResume() { super.onResume(); if (wv != null) wv.onResume(); handler.removeCallbacks(labelTick); handler.postDelayed(labelTick, 1000); }
    @Override protected void onDestroy() {
        handler.removeCallbacks(labelTick);
        if (wv != null) { wv.removeJavascriptInterface("kzNative"); wv.destroy(); wv = null; }
        super.onDestroy();
    }
}
