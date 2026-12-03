package com.k.ikasumi;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import com.getcapacitor.PluginHandle;
import com.getcapacitor.Plugin;
import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebView;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {

  private KzBridge kz;
  private String kzCode, kzMpCode, kzGbCode;
  private boolean kzReloaded = false;
  private static long lastGone = 0;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    KzCrash.install(this);
    registerPlugin(PlaybackPlugin.class);
    super.onCreate(savedInstanceState);
    try { setupKz(); } catch (Exception ignored) { }
    KzCrash.showIfAny(this);
  }

  /** イカ墨翻訳をアプリの中のイカ墨ノベルにも入れる（訳した話の受け取り・アプリの中での翻訳） */
  private void setupKz() {
    final WebView wv = getBridge().getWebView();
    kz = new KzBridge(this, wv, true);
    kzCode = KzInject.translator(this);
    kzMpCode = KzInject.script(this, KzInject.MUNPIA);
    kzGbCode = KzInject.script(this, KzInject.GENBUN);
    wv.addJavascriptInterface(kz, "kzNative");
    KzInject.updateAsync(this);
    getBridge().addWebViewListener(new WebViewListener() {
      // 画面の中身（WebView）が落ちたとき：アプリごと止まらないように、記録して開き直す
      @Override
      public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
        boolean crashed = false;
        try { crashed = detail != null && detail.didCrash(); } catch (Throwable ignored) { }
        KzCrash.write(MainActivity.this, "[イカ墨ノベルの画面が落ちた] " + (crashed ? "中でエラー" : "メモリ不足でAndroidに止められた"));
        long now = System.currentTimeMillis();
        final boolean again = now - lastGone < 60000;   // 1分以内に2回目なら、開き直しをくり返さない
        lastGone = now;
        runOnUiThread(() -> { try { if (again) finish(); else recreate(); } catch (Throwable ignored) { } });
        return true;
      }

      @Override
      public void onPageLoaded(WebView view) {
        final String url = view.getUrl();
        if (!KzInject.allowed(url, true)) return;
        view.evaluateJavascript("window.__kzShim?'shim':typeof window.kzNative", v -> {
          if (v == null) return;
          if (v.contains("shim")) return;
          if (v.contains("undefined")) {
            // 最初の読み込みに間に合わなかったときは、1回だけ読み込み直す
            if (!kzReloaded) { kzReloaded = true; view.reload(); }
            return;
          }
          // イカ墨翻訳（ボタンを隠すしくみ入り）→ ムンピアくん・イカ墨原文（原文をノベルに渡す側）の順に入れる
          String js = KzInject.build(MainActivity.this, kz.token, kzCode);
          if (!js.isEmpty()) view.evaluateJavascript(js, null);
          String mp = KzInject.buildFor(MainActivity.this, kz.token, kzMpCode, KzInject.MUNPIA);
          if (!mp.isEmpty()) view.evaluateJavascript(mp, null);
          String gb = KzInject.buildFor(MainActivity.this, kz.token, kzGbCode, KzInject.GENBUN);
          if (!gb.isEmpty()) view.evaluateJavascript(gb, null);
        });
      }
    });
  }

  @Override
  public void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    if (requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN && requestCode < GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX) {
      PluginHandle pluginHandle = getBridge().getPlugin("SocialLogin");
      if (pluginHandle == null) return;
      Plugin plugin = pluginHandle.getInstance();
      if (!(plugin instanceof SocialLoginPlugin)) return;
      ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
    }
  }

  public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {}
}
