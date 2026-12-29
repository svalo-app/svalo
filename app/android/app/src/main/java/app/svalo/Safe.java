package app.svalo;

import android.util.Log;

/** For everything around the rest alarm: it may fail on some phone, but it must never take the app and a running workout down with it. */
final class Safe {

    private Safe() {}

    /** False when it failed; the log says why. */
    static boolean run(String what, Runnable todo) {
        try {
            todo.run();
            return true;
        } catch (RuntimeException e) {
            Log.e("RestAlarm", what + " failed", e);
            return false;
        }
    }
}
