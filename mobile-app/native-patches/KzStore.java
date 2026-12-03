package com.k.ikasumi;

import android.content.Context;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * イカ墨翻訳の保存場所（拡張機能の GM_getValue / GM_setValue の代わり）。
 * アプリの中の「イカ墨ノベル」と「リディ・カカオを開く画面」で同じものを使う。
 * 1つの値＝1つのファイル（名前はキーのSHA-1）。1行目にキー、2行目から値（JSON文字列）。
 * 大きい値（数MB）でも読めるように、データベースではなくファイルにしている。
 */
public final class KzStore {
    private static KzStore instance;

    public static synchronized KzStore get(Context ctx) {
        if (instance == null) instance = new KzStore(ctx.getApplicationContext());
        return instance;
    }

    private final File dir;
    private final Map<String, String> files = new HashMap<>();          // キー → ファイル名
    private final LinkedHashMap<String, String> cache;                  // 小さい値だけ覚えておく
    private static final int CACHE_MAX_LEN = 64 * 1024;

    private KzStore(Context ctx) {
        dir = new File(ctx.getFilesDir(), "kzgm");
        if (!dir.exists()) dir.mkdirs();
        cache = new LinkedHashMap<String, String>(64, 0.75f, true) {
            @Override protected boolean removeEldestEntry(Map.Entry<String, String> e) { return size() > 400; }
        };
        File[] list = dir.listFiles();
        if (list != null) {
            for (File f : list) {
                String n = f.getName();
                if (n.endsWith(".tmp")) { f.delete(); continue; }
                String k = readKey(f);
                if (k != null) files.put(k, n);
            }
        }
    }

    private static String readKey(File f) {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            String line = r.readLine();
            if (line == null) return null;
            return new JSONArray(line).getString(0);
        } catch (Exception e) {
            return null;
        }
    }

    private static String nameOf(String key) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] b = md.digest(key.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte x : b) sb.append(String.format("%02x", x));
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(key.hashCode());
        }
    }

    /** 大きすぎて読めなかった値。消えたと思って上書きされないように、書き込みも止める（記録が消えないように） */
    private final java.util.Set<String> broken = new java.util.HashSet<>();

    public synchronized String getValue(String key) {
        if (key == null) return null;
        String c = cache.get(key);
        if (c != null) return c;
        String n = files.get(key);
        if (n == null) return null;
        File f = new File(dir, n);
        try (FileInputStream in = new FileInputStream(f)) {
            long len = f.length();
            if (len > Integer.MAX_VALUE - 16) throw new OutOfMemoryError("too big");
            byte[] b = new byte[(int) len];
            int off = 0, r;
            while (off < b.length && (r = in.read(b, off, b.length - off)) > 0) off += r;
            int nl = 0;
            while (nl < off && b[nl] != '\n') nl++;
            String v = nl + 1 <= off ? new String(b, nl + 1, off - nl - 1, StandardCharsets.UTF_8) : "";
            b = null;
            if (v.length() <= CACHE_MAX_LEN) cache.put(key, v);
            broken.remove(key);
            return v;
        } catch (OutOfMemoryError e) {
            broken.add(key);
            KzCrashHook.note("大きすぎて読めない記録: " + key + " (" + f.length() / 1024 + "KB)");
            return null;
        } catch (Exception e) {
            return null;
        }
    }

    public synchronized boolean setValue(String key, String json) {
        if (key == null) return false;
        if (broken.contains(key)) return false;   // 読めなかった記録は上書きしない
        if (json == null) json = "null";
        String n = files.containsKey(key) ? files.get(key) : nameOf(key);
        File tmp = new File(dir, n + ".tmp");
        File dst = new File(dir, n);
        try (Writer w = new OutputStreamWriter(new FileOutputStream(tmp), StandardCharsets.UTF_8)) {
            w.write(new JSONArray().put(key).toString());
            w.write("\n");
            w.write(json);
        } catch (Exception e) {
            tmp.delete();
            return false;
        }
        if (!tmp.renameTo(dst)) {
            dst.delete();
            if (!tmp.renameTo(dst)) { tmp.delete(); return false; }
        }
        files.put(key, n);
        if (json.length() <= CACHE_MAX_LEN) cache.put(key, json); else cache.remove(key);
        return true;
    }

    public synchronized void deleteValue(String key) {
        if (key == null) return;
        String n = files.remove(key);
        cache.remove(key);
        if (n != null) new File(dir, n).delete();
    }

    public synchronized String listJson() {
        JSONArray a = new JSONArray();
        for (String k : files.keySet()) a.put(k);
        return a.toString();
    }

    public synchronized List<String> keys() {
        return new ArrayList<>(files.keySet());
    }
}
