package com.k.ikasumi;

import android.content.Context;

/** KzStore など Context を持たないところから、止まった記録に一言残す */
public final class KzCrashHook {
    static volatile Context ctx;
    public static void init(Context c) { ctx = c.getApplicationContext(); }
    public static void note(String s) { Context c = ctx; if (c != null) KzCrash.write(c, "[メモ] " + s); }
}
