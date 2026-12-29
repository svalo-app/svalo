package app.svalo;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Log;

/**
 * The one alarm for the end of a rest, whether the page or the lock screen started it: setting it again replaces it, so it never rings twice.
 * It lives only as long as the app does. WorkoutService keeps the app alive for it: whoever sets or cancels it on the main thread calls WorkoutService.refresh() afterwards.
 */
final class Bell {

    private static final String TAG = "RestAlarm";
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Context context;
    private static Timer timer;
    /** While Svalo is on the screen the page rings itself. */
    static boolean onScreen = false;
    /** The sound needs the service this long after the end, or Android 17 mutes it. */
    private static final long SOUND_MS = 1000;
    /** Should the alarm ever get lost, the rest is still over this long after its end. */
    private static final long LOST_MS = 5000;
    private static final Runnable OVER = Bell::over;
    /** When the rest that runs now ends, by the phone's own clock. 0 = none. */
    private static long end = 0;
    /** What the page calls the countdown. */
    private static String name = "";

    private Bell() {}

    /** ms: how long from now. Replaces the alarm before. */
    static void in(Context any, long ms) {
        use(any);
        long left = Math.max(0, ms);
        end = SystemClock.elapsedRealtime() + left;
        timer.in(left);
        MAIN.removeCallbacks(OVER);
        MAIN.postDelayed(OVER, left + LOST_MS);
    }

    static void in(Context any, long ms, String called) {
        name = called;
        in(any, ms);
    }

    /** ms until the rest ends, below 0 while it rings, null when none runs. */
    static Long left() {
        return end == 0 ? null : end - SystemClock.elapsedRealtime();
    }

    static String name() {
        return name;
    }

    static void cancel(Context any) {
        use(any);
        timer.off();
        MAIN.removeCallbacks(OVER);
        end = 0;
    }

    private static void over() {
        end = 0;
        WorkoutService.refresh(context);
    }

    private static void use(Context any) {
        Context app = any.getApplicationContext();
        if (app == context) return;
        context = app;
        timer = new Timer(app, Bell::ring);
    }

    private static void ring() {
        Log.i(TAG, onScreen ? "due, the page rings" : "rings");
        MAIN.removeCallbacks(OVER);
        MAIN.postDelayed(OVER, SOUND_MS);
        WorkoutService.refresh(context);
        if (onScreen) return;
        // Each on its own: a phone that cannot do one of them still does the others.
        // The processor may sleep again as soon as this method ends, before the sound does.
        Safe.run("staying awake", () ->
            ((PowerManager) context.getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "svalo:rest").acquire(2000)
        );
        Safe.run("vibrating", Bell::vibrate);
        // Fails when the phone has no free sound channel.
        Safe.run("the sound", () -> {
            // The same volume as the sound of the page.
            ToneGenerator tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 80);
            tone.startTone(ToneGenerator.TONE_PROP_BEEP2, 500);
            MAIN.postDelayed(tone::release, 800);
        });
    }

    private static void vibrate() {
        Vibrator vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator == null) return;
        // As an alarm, because other vibration is ignored while the app is not on the screen.
        AudioAttributes alarm = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build();
        vibrator.vibrate(VibrationEffect.createWaveform(new long[] { 0, 200, 100, 200 }, -1), alarm);
    }
}
