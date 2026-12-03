package com.k.ikasumi;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Build;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * アプリが止まったときの記録。止まった理由をファイルに残して、次に開いたときに見せる（コピーして送ってもらう用）。
 * 中身は、止まった場所（プログラムの行）と端末の種類だけ。本や訳の中身・APIキーは入らない。
 */
public final class KzCrash {
    private static final String FILE = "kz_crash.txt";

    private static File file(Context c) { return new File(c.getFilesDir(), FILE); }

    public static synchronized void write(Context c, String what) {
        try {
            String head = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.JAPAN).format(new Date())
                + "  Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")  " + Build.MANUFACTURER + " " + Build.MODEL + "\n";
            try (FileOutputStream os = new FileOutputStream(file(c), true)) {
                os.write((head + what + "\n\n").getBytes(StandardCharsets.UTF_8));
            }
        } catch (Throwable ignored) { }
    }

    public static void install(final Context ctx) {
        final Context c = ctx.getApplicationContext();
        KzCrashHook.init(c);
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            try {
                StringWriter sw = new StringWriter();
                e.printStackTrace(new PrintWriter(sw));
                String s = sw.toString();
                if (s.length() > 6000) s = s.substring(0, 6000);
                write(c, "[止まった] スレッド=" + t.getName() + "\n" + s);
            } catch (Throwable ignored) { }
            if (prev != null) prev.uncaughtException(t, e);
        });
    }

    /** 前に止まった記録があれば見せる（コピーできる） */
    public static void showIfAny(final Activity a) {
        try {
            File f = file(a);
            if (!f.exists() || f.length() == 0) return;
            byte[] b = new byte[(int) Math.min(f.length(), 20000)];
            try (java.io.FileInputStream in = new java.io.FileInputStream(f)) { int n = in.read(b); if (n < b.length) b = java.util.Arrays.copyOf(b, Math.max(n, 0)); }
            final String text = new String(b, StandardCharsets.UTF_8);
            f.delete();
            a.runOnUiThread(() -> new AlertDialog.Builder(a)
                .setTitle("前回、アプリが止まりました")
                .setMessage("止まった理由の記録です。「コピー」してClaudeに送ってください。\n（本や訳の中身・APIキーは入っていません）\n\n" + (text.length() > 1500 ? text.substring(0, 1500) + "\n…" : text))
                .setPositiveButton("コピー", (d, w) -> {
                    ClipboardManager cm = (ClipboardManager) a.getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("crash", text));
                    Toast.makeText(a, "コピーしました", Toast.LENGTH_SHORT).show();
                })
                .setNegativeButton("閉じる", null)
                .show());
        } catch (Throwable ignored) { }
    }
}
