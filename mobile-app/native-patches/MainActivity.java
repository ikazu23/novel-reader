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
  private String kzCode;
  private boolean kzReloaded = false;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(PlaybackPlugin.class);
    super.onCreate(savedInstanceState);
    try { setupKz(); } catch (Exception ignored) { }
  }

  /** イカ墨翻訳をアプリの中のイカ墨ノベルにも入れる（訳した話の受け取り・アプリの中での翻訳） */
  private void setupKz() {
    final WebView wv = getBridge().getWebView();
    kz = new KzBridge(this, wv, true);
    kzCode = KzInject.translator(this);
    wv.addJavascriptInterface(kz, "kzNative");
    KzInject.updateAsync(this);
    getBridge().addWebViewListener(new WebViewListener() {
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
          String js = KzInject.build(MainActivity.this, kz.token, kzCode);
          if (!js.isEmpty()) view.evaluateJavascript(js, null);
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
