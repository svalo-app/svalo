package app.svalo;

import android.app.AlarmManager;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

/**
 * Calls once at the given moment, also with the phone locked, and never needs a permission from the person.
 * Two ways side by side, the first one counts. The phone is kept awake for the rest: Android 15 to 17 fall into deep sleep one to three minutes
 * after a phone was put down, by their own default values, and an alarm then waits until somebody picks the phone up. A wake lock still holds there, because
 * WorkoutService runs. The exact alarm is for phones that ignore the wake lock. Android 12 and 13 allow it only to apps with a permission of their
 * own and crash the others; Android 11 and older never ask, 14 and newer not for an alarm like this one.
 * Used on the main thread. WorkoutService keeps the app alive meanwhile.
 */
final class Timer {

    private static final String TAG = "RestAlarm";

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable then;
    private final AlarmManager.OnAlarmListener alarm;
    private final AlarmManager alarms;
    private final PowerManager.WakeLock awake;
    private boolean waiting = false;

    Timer(Context any, Runnable then) {
        this.then = () -> {
            // Whatever wakes it, it calls once.
            if (!waiting) return;
            off(false);
            Safe.run("the end of the rest", then);
        };
        alarm = this.then::run;
        alarms = (AlarmManager) any.getSystemService(Context.ALARM_SERVICE);
        awake = ((PowerManager) any.getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "svalo:timer");
        awake.setReferenceCounted(false);
    }

    /** ms: how long from now. Replaces the one before. */
    void in(long ms) {
        off(true);
        waiting = true;
        if (Build.VERSION.SDK_INT < 31 || Build.VERSION.SDK_INT > 33) {
            try {
                alarms.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + ms, TAG, alarm, main);
            } catch (RuntimeException e) {
                Log.w(TAG, "no exact alarm here", e);
            }
        }
        // A little longer than the rest, so that the phone does not fall asleep before the call. Then it lets go by itself.
        Safe.run("staying awake", () -> awake.acquire(ms + 2000));
        main.postDelayed(then, ms);
    }

    void off() {
        off(true);
    }

    /** sleep: the phone may sleep at once. Not when it has just rung: the lock lets go by itself a little later. */
    private void off(boolean sleep) {
        waiting = false;
        main.removeCallbacks(this.then);
        Safe.run("cancelling", () -> alarms.cancel(alarm));
        if (sleep) Safe.run("letting the phone sleep", () -> {
            if (awake.isHeld()) awake.release();
        });
    }
}
