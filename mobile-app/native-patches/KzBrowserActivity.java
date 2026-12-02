package com.k.ikasumi;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/**
 * リディ・カカオなどを開く画面。開いたページにイカ墨翻訳を差し込む。
 * 訳した話は、アプリの中のイカ墨ノベルと同じ保存場所に入るので、ノベルに戻ると取り込まれる。
 */
public class KzBrowserActivity extends Activity {
    private static final String RIDI = "https://ridibooks.com/";
    private static final String KAKAO = "https://page.kakao.com/";
    private static final int TEAL = Color.parseColor("#11d1d1");

    private WebView wv;
    private ProgressBar bar;
    private KzBridge bridge;
    private String trCode;
    private SharedPreferences prefs;
    private android.webkit.ValueCallback<Uri[]> fileCb;
    private static final int FILE_REQ = 7301;

    private int dp(float v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }

    private TextView btn(String label, View.OnClickListener l) {
        TextView b = new TextView(this);
        b.setText(label);
        b.setTextColor(Color.parseColor("#333333"));
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setGravity(Gravity.CENTER);
        b.setPadding(dp(12), 0, dp(12), 0);
        b.setOnClickListener(l);
        b.setBackgroundResource(android.R.drawable.list_selector_background);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT);
        b.setLayoutParams(lp);
        return b;
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        prefs = getSharedPreferences("kzbrowser", MODE_PRIVATE);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setFitsSystemWindows(true);
        root.setBackgroundColor(Color.WHITE);

        HorizontalScrollView sc = new HorizontalScrollView(this);
        sc.setHorizontalScrollBarEnabled(false);
        sc.setBackgroundColor(Color.parseColor("#f4fbfb"));
        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.addView(btn("◀ ノベル", v -> finish()));
        top.addView(btn("リディ", v -> wv.loadUrl(RIDI)));
        top.addView(btn("カカオ", v -> wv.loadUrl(KAKAO)));
        top.addView(btn("↻", v -> wv.reload()));
        top.addView(btn("URL", v -> askUrl()));
        top.addView(btn("≡ 翻訳メニュー", v -> wv.evaluateJavascript("window.__kzMenu&&window.__kzMenu()", null)));
        sc.addView(top, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(44)));
        root.addView(sc, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)));

        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        bar.setProgressTintList(android.content.res.ColorStateList.valueOf(TEAL));
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)));

        wv = new WebView(this);
        root.addView(wv, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        // アプリの中の画面だと分からないようにする（ふつうのChromeと同じ見え方）
        String ua = s.getUserAgentString();
        s.setUserAgentString(ua.replace("; wv)", ")").replace(" Version/4.0", ""));
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(wv, true);

        trCode = KzInject.translator(this);
        bridge = new KzBridge(this, wv, false);
        wv.addJavascriptInterface(bridge, "kzNative");

        wv.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                String sch = u.getScheme();
                if ("http".equals(sch) || "https".equals(sch)) return false;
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

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                inject(view, url);
                if (url != null && url.startsWith("http")) prefs.edit().putString("last", url).apply();
            }
        });
        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, android.webkit.ValueCallback<Uri[]> cb, FileChooserParams params) {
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
        if (url == null) url = prefs.getString("last", RIDI);
        wv.loadUrl(url);
    }

    private void inject(WebView view, String url) {
        if (!KzInject.allowed(url, false)) return;
        String js = KzInject.build(this, bridge.token, trCode);
        if (js.isEmpty()) return;
        view.evaluateJavascript(js, null);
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
                wv.loadUrl(u);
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

    @Override protected void onPause() { super.onPause(); if (wv != null) wv.onPause(); CookieManager.getInstance().flush(); }
    @Override protected void onResume() { super.onResume(); if (wv != null) wv.onResume(); }
    @Override protected void onDestroy() {
        if (wv != null) { wv.removeJavascriptInterface("kzNative"); wv.destroy(); wv = null; }
        super.onDestroy();
    }
}
