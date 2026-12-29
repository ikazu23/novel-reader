package com.k.ikasumi;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * イカ墨翻訳（ユーザースクリプト）が使う GM_* の中身を、アプリ側で用意する。
 * ・ページの中からは window.kzNative で呼ばれる
 * ・呼ぶときは毎回「合図（token）」が要る。合図はアプリが差し込むイカ墨翻訳の中にだけあって、
 *   ほかのスクリプト（サイトの広告など）からは分からない
 */
public final class KzBridge {
    private final Activity act;
    private final WebView wv;
    private final KzStore store;
    final String token;
    private final boolean isMain;
    private final Map<Integer, HttpURLConnection> conns = new ConcurrentHashMap<>();
    private static final ExecutorService pool = Executors.newFixedThreadPool(4);

    public KzBridge(Activity act, WebView wv, boolean isMain) {
        this.act = act;
        this.wv = wv;
        this.isMain = isMain;
        this.store = KzStore.get(act);
        byte[] b = new byte[24];
        new SecureRandom().nextBytes(b);
        this.token = Base64.encodeToString(b, Base64.NO_WRAP | Base64.URL_SAFE | Base64.NO_PADDING);
    }

    private boolean ok(String t) { return t != null && token.equals(t); }

    // ここで止まるとアプリごと落ちるので、どんなエラーも外に出さない
    @JavascriptInterface public String get(String t, String k) { try { return ok(t) ? store.getValue(k) : null; } catch (Throwable e) { return null; } }
    @JavascriptInterface public boolean set(String t, String k, String v) { try { return ok(t) && store.setValue(k, v); } catch (Throwable e) { KzCrashHook.note("保存できない: " + k + " " + e); return false; } }
    @JavascriptInterface public void del(String t, String k) { if (ok(t)) store.deleteValue(k); }
    @JavascriptInterface public String list(String t) { try { return ok(t) ? store.listJson() : "[]"; } catch (Throwable e) { return "[]"; } }

    @JavascriptInterface public void clip(String t, final String text) {
        if (!ok(t)) return;
        act.runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) act.getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("text", text));
            } catch (Exception ignored) { }
        });
    }

    /**
     * コピーしてある文を読む（「訳を貼り付ける」「貼り付け」を押したとき）。
     * リディ・カカオなどのサイトでは、番号付きの訳（[[1]] など）のときだけ渡す。それ以外は中身を渡さず "" にする。
     * 読めなかったときは null
     */
    @JavascriptInterface public String paste(String t) {
        if (!ok(t)) return null;
        try {
            java.util.concurrent.FutureTask<String> f = new java.util.concurrent.FutureTask<>(() -> {
                ClipboardManager cm = (ClipboardManager) act.getSystemService(Context.CLIPBOARD_SERVICE);
                ClipData d = cm == null ? null : cm.getPrimaryClip();
                if (d == null || d.getItemCount() == 0) return "";
                CharSequence s = d.getItemAt(0).getText();
                return s == null ? "" : s.toString();
            });
            act.runOnUiThread(f);
            String s = f.get(3, java.util.concurrent.TimeUnit.SECONDS);
            if (!isMain && !PASTE_OK.matcher(s).find()) return "";
            return s;
        } catch (Throwable e) { return null; }
    }
    private static final java.util.regex.Pattern PASTE_OK = java.util.regex.Pattern.compile("\\[\\[\\d+\\]\\]");

    /** ファイルを「ダウンロード」フォルダに保存する（書き出し） */
    @JavascriptInterface public void save(String t, final String name, final String mime, final String b64) {
        if (!ok(t)) return;
        pool.execute(() -> {
            String msg;
            try {
                byte[] data = Base64.decode(b64 == null ? "" : b64, Base64.DEFAULT);
                String fn = (name == null || name.isEmpty()) ? "download" : name.replaceAll("[\\\\/:*?\"<>|]", "_");
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    android.content.ContentValues cv = new android.content.ContentValues();
                    cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, fn);
                    cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                    cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);
                    android.net.Uri uri = act.getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) throw new Exception("保存先を作れません");
                    try (OutputStream os = act.getContentResolver().openOutputStream(uri)) {
                        if (os == null) throw new Exception("保存先を開けません");
                        os.write(data);
                    }
                } else {
                    java.io.File dir = act.getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) throw new Exception("保存先がありません");
                    dir.mkdirs();
                    try (OutputStream os = new java.io.FileOutputStream(new java.io.File(dir, fn))) { os.write(data); }
                }
                msg = "「ダウンロード」に保存しました：" + fn;
            } catch (Throwable e) {
                msg = "保存できませんでした：" + e.getMessage();
            }
            final String m = msg;
            act.runOnUiThread(() -> android.widget.Toast.makeText(act, m, android.widget.Toast.LENGTH_LONG).show());
        });
    }

    // ── 大きいファイルの書き出し：少しずつ受け取って、そのまま書く（一度に全部受け取るとメモリが足りなくて止まる） ──
    private final Map<Integer, OutputStream> saveOut = new ConcurrentHashMap<>();
    private final Map<Integer, String> saveName = new ConcurrentHashMap<>();
    private final Map<Integer, android.net.Uri> saveUri = new ConcurrentHashMap<>();
    private final Map<Integer, java.io.File> saveFile = new ConcurrentHashMap<>();
    private int saveSeq = 0;

    @JavascriptInterface public int saveBegin(String t, String name, String mime) {
        if (!ok(t)) return -1;
        try {
            String fn = (name == null || name.isEmpty()) ? "download" : name.replaceAll("[\\\\/:*?\"<>|]", "_");
            int id;
            synchronized (this) { id = ++saveSeq; }
            OutputStream os;
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                android.content.ContentValues cv = new android.content.ContentValues();
                cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, fn);
                cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS);
                android.net.Uri uri = act.getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) return -1;
                os = act.getContentResolver().openOutputStream(uri);
                if (os == null) return -1;
                saveUri.put(id, uri);
            } else {
                java.io.File dir = act.getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) return -1;
                dir.mkdirs();
                java.io.File f = new java.io.File(dir, fn);
                os = new java.io.FileOutputStream(f);
                saveFile.put(id, f);
            }
            saveOut.put(id, new java.io.BufferedOutputStream(os, 65536));
            saveName.put(id, fn);
            return id;
        } catch (Throwable e) {
            KzCrashHook.note("書き出しを始められない: " + e);
            return -1;
        }
    }

    @JavascriptInterface public boolean saveChunk(String t, int id, String b64) {
        if (!ok(t)) return false;
        OutputStream os = saveOut.get(id);
        if (os == null) return false;
        try { os.write(Base64.decode(b64 == null ? "" : b64, Base64.DEFAULT)); return true; }
        catch (Throwable e) { KzCrashHook.note("書き出しの途中で失敗: " + e); return false; }
    }

    @JavascriptInterface public void saveEnd(String t, int id, boolean good) {
        if (!ok(t)) return;
        OutputStream os = saveOut.remove(id);
        String fn = saveName.remove(id);
        android.net.Uri uri = saveUri.remove(id);
        java.io.File f = saveFile.remove(id);
        boolean done = false;
        try { if (os != null) { os.close(); done = good; } } catch (Throwable ignored) { }
        if (!done) {
            try { if (uri != null) act.getContentResolver().delete(uri, null, null); } catch (Throwable ignored) { }
            try { if (f != null) f.delete(); } catch (Throwable ignored) { }
        }
        final String m = done ? "「ダウンロード」に保存しました：" + fn : "保存できませんでした" + (fn != null ? "：" + fn : "");
        act.runOnUiThread(() -> android.widget.Toast.makeText(act, m, android.widget.Toast.LENGTH_LONG).show());
    }

    /** イカ墨ノベルから「リディ・カカオを開く」 */
    @JavascriptInterface public void open(String t, final String url) {
        if (!ok(t) || !isMain) return;
        act.runOnUiThread(() -> {
            Intent i = new Intent(act, KzBrowserActivity.class);
            if (url != null && url.startsWith("http")) i.putExtra("url", url);
            act.startActivity(i);
        });
    }

    /** スクロールの向き（1＝下へ読み進めた、-1＝上へ戻した・画面の下をタップした）→ 下のバーを隠す・出す */
    public interface ScrollListener { void onDir(int dir); }
    public volatile ScrollListener scrollListener;
    @JavascriptInterface public void scroll(String t, final int dir) {
        if (!ok(t)) return;
        final ScrollListener l = scrollListener;
        if (l != null) act.runOnUiThread(() -> l.onDir(dir));
    }

    /** 開く画面から「イカ墨ノベルに戻る」 */
    @JavascriptInterface public void back(String t) {
        if (!ok(t) || isMain) return;
        act.runOnUiThread(act::finish);
    }

    @JavascriptInterface public void abort(String t, int id) {
        if (!ok(t)) return;
        HttpURLConnection c = conns.remove(id);
        if (c != null) pool.execute(c::disconnect);
    }

    @JavascriptInterface public void xhr(String t, final int id, final String json) {
        if (!ok(t)) return;
        pool.execute(() -> doXhr(id, json));
    }

    private void doXhr(int id, String json) {
        JSONObject res = new JSONObject();
        HttpURLConnection c = null;
        try {
            JSONObject o = new JSONObject(json);
            String url = o.optString("url", "");
            if (!url.startsWith("http://") && !url.startsWith("https://")) throw new Exception("bad url");
            String method = o.optString("method", "GET").toUpperCase();
            int timeout = o.optInt("timeout", 0);
            String rt = o.optString("responseType", "");
            boolean binary = rt.equals("arraybuffer") || rt.equals("blob");
            c = (HttpURLConnection) new URL(url).openConnection();
            conns.put(id, c);
            c.setInstanceFollowRedirects(true);
            c.setConnectTimeout(timeout > 0 ? timeout : 60000);
            c.setReadTimeout(timeout > 0 ? timeout : 300000);
            c.setRequestMethod(method);
            JSONObject h = o.optJSONObject("headers");
            boolean hasCookie = false;
            if (h != null) {
                Iterator<String> it = h.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    if (k.equalsIgnoreCase("cookie")) hasCookie = true;
                    c.setRequestProperty(k, h.optString(k));
                }
            }
            if (!o.optBoolean("anonymous", false) && !hasCookie) {
                try {
                    String ck = CookieManager.getInstance().getCookie(url);
                    if (ck != null && !ck.isEmpty()) c.setRequestProperty("Cookie", ck);
                } catch (Exception ignored) { }
            }
            if (o.has("data") && !o.isNull("data") && !method.equals("GET") && !method.equals("HEAD")) {
                byte[] body = o.optString("data", "").getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(body.length);
                try (OutputStream os = c.getOutputStream()) { os.write(body); }
            }
            int status = c.getResponseCode();
            InputStream is = status >= 400 ? c.getErrorStream() : c.getInputStream();
            byte[] bytes = new byte[0];
            if (is != null) {
                try (InputStream in = is) {
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                    bytes = bo.toByteArray();
                }
            }
            StringBuilder hs = new StringBuilder();
            for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                if (e.getKey() == null) continue;
                for (String v : e.getValue()) hs.append(e.getKey().toLowerCase()).append(": ").append(v).append("\r\n");
            }
            res.put("status", status);
            res.put("statusText", c.getResponseMessage() == null ? "" : c.getResponseMessage());
            res.put("finalUrl", c.getURL().toString());
            res.put("headers", hs.toString());
            if (binary) {
                res.put("b64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                String ct = c.getContentType();
                res.put("type", ct == null ? "" : ct);
            } else {
                Charset cs = StandardCharsets.UTF_8;
                String ct = c.getContentType();
                if (ct != null) {
                    int i = ct.toLowerCase().indexOf("charset=");
                    if (i >= 0) {
                        try { cs = Charset.forName(ct.substring(i + 8).replace("\"", "").split(";")[0].trim()); } catch (Exception ignored) { }
                    }
                }
                res.put("text", new String(bytes, cs));
            }
        } catch (SocketTimeoutException e) {
            try { res.put("timeout", true); } catch (Exception ignored) { }
        } catch (Exception e) {
            try { res.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
        } finally {
            if (conns.remove(id) == null && c != null && !res.has("status")) {
                // 途中で止めた（abort）
                try { res.put("aborted", true); } catch (Exception ignored) { }
            }
            if (c != null) try { c.disconnect(); } catch (Exception ignored) { }
        }
        final String js = "window.__kzX&&window.__kzX(" + id + "," + JSONObject.quote(res.toString()) + ")";
        act.runOnUiThread(() -> { try { wv.evaluateJavascript(js, null); } catch (Exception ignored) { } });
    }
}
