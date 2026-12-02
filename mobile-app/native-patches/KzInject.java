package com.k.ikasumi;

import android.content.Context;
import android.net.Uri;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * ページに差し込むもの（GM_* の代わり＋イカ墨翻訳）を作る。
 * イカ墨翻訳は、GitHub Pages に置いた最新版を起動時に取りに行き、次から使う（取れなければアプリに入っている版）。
 */
public final class KzInject {
    private static final String UPDATE_BASE = "https://ikazu23.github.io/novel-reader/app/";
    /** 差し込むスクリプト：アプリの中の名前 → GitHub Pages の名前（最新版を取りに行く） */
    public static final String TRANSLATOR = "translator", MUNPIA = "munpia", GENBUN = "genbun";
    private static String remoteName(String name) {
        return MUNPIA.equals(name) ? "ikasumi-munpia.user.js" : GENBUN.equals(name) ? "ikasumi-genbun.user.js" : "ikasumi-translator.user.js";
    }
    /** スクリプトごとの、ページの中の印と保存の名前の頭（イカ墨翻訳は頭なし＝今までどおり） */
    public static String guardOf(String name) { return MUNPIA.equals(name) ? "__kzShimM" : GENBUN.equals(name) ? "__kzShimG" : "__kzShim"; }
    public static String nsOf(String name) { return MUNPIA.equals(name) ? "mp" : GENBUN.equals(name) ? "gb" : ""; }
    private static String shimCache;

    private static String readAll(InputStream in) throws Exception {
        try (InputStream is = in) {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
            return new String(bo.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static synchronized String shim(Context c) {
        if (shimCache == null) {
            try { shimCache = readAll(c.getAssets().open("kz/kz_shim.js")); } catch (Exception e) { shimCache = ""; }
        }
        return shimCache;
    }

    private static File cached(Context c, String name) { return new File(new File(c.getFilesDir(), "kz"), name + ".user.js"); }

    private static String bundled(Context c, String name) {
        try { return readAll(c.getAssets().open("kz/" + name + ".user.js")); } catch (Exception e) { return ""; }
    }

    /** 1.2.3 の形の版を比べる（a が新しければ正） */
    static int cmpVer(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = 0, q = 0;
            try { p = i < x.length ? Integer.parseInt(x[i].replaceAll("\\D", "")) : 0; } catch (Exception ignored) { }
            try { q = i < y.length ? Integer.parseInt(y[i].replaceAll("\\D", "")) : 0; } catch (Exception ignored) { }
            if (p != q) return p - q;
        }
        return 0;
    }

    static String versionOf(String code) {
        if (code == null) return "0";
        Matcher m = Pattern.compile("//\\s*@version\\s+(\\S+)").matcher(code);
        return m.find() ? m.group(1) : "0";
    }

    private static boolean looksOk(String code) {
        return code != null && code.length() > 10000 && code.contains("==UserScript==") && code.contains("==/UserScript==");
    }

    /** 使うイカ墨翻訳 */
    public static String translator(Context c) { return script(c, TRANSLATOR); }

    /** 使うスクリプト：取ってきた版とアプリに入っている版の、新しい方 */
    public static String script(Context c, String name) {
        String b = bundled(c, name);
        File f = cached(c, name);
        if (f.exists()) {
            try {
                String d = readAll(new FileInputStream(f));
                if (looksOk(d) && cmpVer(versionOf(d), versionOf(b)) >= 0) return d;
            } catch (Exception ignored) { }
        }
        return b;
    }

    /** 差し込む文（毎回の合図入り）：イカ墨翻訳 */
    public static String build(Context c, String token, String translatorCode) {
        return build(c, token, translatorCode, "__kzShim", true, "");
    }

    /** 差し込む文：スクリプトの名前から */
    public static String buildFor(Context c, String token, String code, String name) {
        return build(c, token, code, guardOf(name), TRANSLATOR.equals(name), nsOf(name));
    }

    /** 差し込む文：guard はページの中の印（スクリプトごとに別）、main はイカ墨翻訳のとき true（メニュー・ボタンなどを付ける） */
    public static String build(Context c, String token, String code, String guard, boolean main, String ns) {
        String s = shim(c);
        if (s.isEmpty() || code == null || code.isEmpty()) return "";
        return s.replace("__KZ_TOKEN__", token).replace("__KZ_GUARD__", guard).replace("__KZ_MAIN__", main ? "true" : "false")
                .replace("__KZ_NS__", ns == null ? "" : ns)
                .replace("/*__KZ_TRANSLATOR__*/", code);
    }

    /** ムンピアくんを入れるページか */
    public static boolean isMunpia(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
        String h = u.getHost();
        return h != null && (h.equals("munpia.com") || h.endsWith(".munpia.com"));
    }

    /** 差し込んでいいページか */
    public static boolean allowed(String url, boolean isMain) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
        String s = u.getScheme(), h = u.getHost();
        if (h == null || !"https".equals(s) && !"http".equals(s)) return false;
        h = h.toLowerCase();
        if (isMain) return h.equals("ikazu23.github.io");
        // ログインの画面には入れない
        if (h.startsWith("accounts.") || h.startsWith("login.") || h.equals("accounts.google.com")) return false;
        return true;
    }

    /** 最新のイカ墨翻訳・ムンピアくんを取りに行く（起動のたび・裏で） */
    public static void updateAsync(final Context ctx) {
        updateAsync(ctx, TRANSLATOR);
        updateAsync(ctx, MUNPIA);
        updateAsync(ctx, GENBUN);
    }

    private static void updateAsync(final Context ctx, final String name) {
        final Context c = ctx.getApplicationContext();
        new Thread(() -> {
            HttpURLConnection con = null;
            try {
                con = (HttpURLConnection) new URL(UPDATE_BASE + remoteName(name) + "?t=" + (System.currentTimeMillis() / 600000)).openConnection();
                con.setConnectTimeout(15000);
                con.setReadTimeout(30000);
                if (con.getResponseCode() != 200) return;
                String code = readAll(con.getInputStream());
                if (!looksOk(code)) return;
                if (cmpVer(versionOf(code), versionOf(bundled(c, name))) < 0) return;
                File f = cached(c, name);
                f.getParentFile().mkdirs();
                File tmp = new File(f.getPath() + ".tmp");
                try (FileOutputStream os = new FileOutputStream(tmp)) { os.write(code.getBytes(StandardCharsets.UTF_8)); }
                if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f); }
            } catch (Exception ignored) {
            } finally {
                if (con != null) con.disconnect();
            }
        }).start();
    }
}
