package app.svalo;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;
import java.io.File;
import java.io.IOException;
import java.util.List;
import java.util.function.LongSupplier;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The one service and the one notification of a workout. It has two reasons to run:
 * - A rest runs. Without a service Android 17 mutes the alarm of an app that nobody sees, and Android may drop the alarm. It counts the rest down.
 * - Logging from the lock screen was switched on: then for the whole workout, and the notification can log sets.
 * It does nothing between two taps, and ends when neither is the case any more.
 */
public class WorkoutService extends Service {

    private static final String TAG = "WorkoutService";
    private static final String CHANNEL = "workout";
    private static final String REST = "rest";
    private static final int ID = 1;
    /** A forgotten workout: after an hour without a tap the notification goes. The workout stays. */
    static final long FORGOTTEN_MS = 60 * 60_000;
    /** Android drops updates above about five in a second, so the last one is repeated. */
    private static final long AGAIN_MS = 400;

    /** Replaced in tests. */
    static LongSupplier clock = System::currentTimeMillis;

    private static WorkoutService me;
    private static Round round;
    /** Told after every tap. */
    static Runnable tapped = null;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable again = () -> Safe.run("drawing again", this::post);
    private final AlarmManager.OnAlarmListener forgotten = () -> Safe.run("ending the service", this::end);
    private boolean ended = false;
    private int latest = 0;

    static synchronized Round round(Context any) {
        // Not in any backup: it is only of use on this phone and during this workout.
        if (round == null) round = new Round(new File(any.getNoBackupFilesDir(), "lock.json"));
        return round;
    }

    /** The next one reads the file again. */
    static synchronized void forget() {
        round = null;
    }

    static boolean running() {
        return me != null;
    }

    /** May the workout be shown, and is there one? */
    static boolean logging(Context any) {
        return round(any).visible() && ((NotificationManager) any.getSystemService(Context.NOTIFICATION_SERVICE)).areNotificationsEnabled();
    }

    /** Shows what changed, ends the service when nothing is left, or starts it if it can; Android allows that only while the app is in use. */
    static void refresh(Context any) {
        // From any thread. The rest is set and ended on the main one, so it is also looked at there.
        new Handler(Looper.getMainLooper()).post(() -> Safe.run("the service", () -> look(any)));
    }

    private static void look(Context any) {
        if (me != null) {
            me.draw();
            return;
        }
        if (Bell.left() == null && !logging(any)) return;
        // Refused when the app is not in use: the page asks again with the next change, and the alarm still rings as well as it can.
        any.startForegroundService(new Intent(any, WorkoutService.class));
    }

    @Override
    public void onCreate() {
        me = this;
        Safe.run("going on", this::goOn);
    }

    private void goOn() {
        Round r = round(this);
        // Android closed the app in the middle of a rest and has just started it again.
        synchronized (r) {
            long left = Bell.left() == null && r.visible() ? r.left(clock.getAsLong()) : 0;
            if (left > 0 && r.sound()) Bell.in(this, left);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int id) {
        me = this;
        ended = false;
        latest = id;
        Uri tap = intent == null ? null : intent.getData();
        if (tap != null) Safe.run("a tap", () -> take(tap.getPathSegments()));
        Safe.run("drawing", this::draw);
        // Only the workout is worth coming back for: without the app a rest has no alarm any more.
        return round(this).visible() ? START_STICKY : START_NOT_STICKY;
    }

    /** workout, what, step, value: the address of a button. */
    private void take(List<String> tap) {
        Round r = round(this);
        String workout = tap.get(0);
        String what = tap.get(1);
        int step = Integer.parseInt(tap.get(2));
        int value = Integer.parseInt(tap.get(3));
        long now = clock.getAsLong();
        boolean changed = false;
        try {
            switch (what) {
                case "done" -> changed = r.done(workout, step, now);
                case "undo" -> changed = r.undo(workout, step, now);
                case "left" -> changed = r.left(workout, step, value, now);
                case "weight" -> changed = r.weight(workout, step, value, now);
                case "reps" -> changed = r.reps(workout, step, value, now);
                case "hide" -> r.hide();
            }
        } catch (IOException | JSONException | RuntimeException e) {
            // Not saved, so it is not shown as done either: the next drawing reads the file again.
            Log.e(TAG, "not saved", e);
            forget();
            return;
        }
        if (!changed) return;
        if (what.equals("done") || what.equals("undo")) {
            synchronized (r) {
                // The page may have ended the workout since.
                if (r.visible() && r.until() > now && r.sound()) Bell.in(this, r.until() - now);
                else Bell.cancel(this);
            }
        }
        if (tapped != null) Safe.run("telling the page", tapped);
    }

    private void draw() {
        main.removeCallbacks(again);
        post();
        boolean workout = !ended && logging(this);
        if (workout) main.postDelayed(again, AGAIN_MS);
        alarms().cancel(forgotten);
        if (workout) alarms().set(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + FORGOTTEN_MS, TAG, forgotten, main);
    }

    private void post() {
        Round r = round(this);
        boolean on;
        Notification n;
        // The whole drawing from one state: the page may change or end the workout at any moment.
        synchronized (r) {
            boolean workout = logging(this);
            on = workout || Bell.left() != null;
            // Whoever starts such a service owes Android a notification within seconds, even if there is nothing to show any more.
            n = drawn(r, workout);
        }
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH);
            else startForeground(ID, n);
        } catch (RuntimeException e) {
            // Without the service it is still a notification whose buttons work. Android may refuse the service, for example when somebody has
            // restricted the app, and does not hold it against us (AOSP, ActiveServices, Android 12 to 17: the debt is cleared before).
            Log.w(TAG, "only a notification", e);
            if (on) manager().notify(ID, n);
        }
        if (!on) end();
    }

    /** Something to show in any case, because Android ends an app that starts such a service and shows nothing. */
    private Notification drawn(Round r, boolean workout) {
        try {
            return workout ? notification(r) : countdown(Bell.name());
        } catch (RuntimeException e) {
            Log.e(TAG, "not drawn", e);
            return countdown("");
        }
    }

    private void end() {
        ended = true;
        // From here on whoever needs the service starts it anew. That is also why it says which start it has seen last.
        if (me == this) me = null;
        main.removeCallbacks(again);
        stopForeground(STOP_FOREGROUND_REMOVE);
        manager().cancel(ID);
        stopSelf(latest);
    }

    /** Light or dark: the ground is painted by us, the letters on it by Android. */
    @Override
    public void onConfigurationChanged(Configuration c) {
        if (!ended) Safe.run("drawing", this::draw);
    }

    @Override
    public void onDestroy() {
        main.removeCallbacks(again);
        alarms().cancel(forgotten);
        if (me == this) me = null;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private AlarmManager alarms() {
        return (AlarmManager) getSystemService(Context.ALARM_SERVICE);
    }

    private NotificationManager manager() {
        return (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
    }

    // ---- drawing

    /** Only the rest, for everybody. From Android 13 on it shows only if notifications are allowed; the service runs either way. */
    private Notification countdown(String called) {
        String name = called.isEmpty() ? getString(R.string.app_name) : called;
        // Silent: the sound is the alarm's. Its name stays in Android's settings, so nobody who trains along is in it.
        NotificationChannel c = new NotificationChannel(REST, getString(R.string.rest), NotificationManager.IMPORTANCE_LOW);
        c.setShowBadge(false);
        manager().createNotificationChannel(c);
        Long left = Bell.left();
        return new Notification.Builder(this, REST)
            .setSmallIcon(R.drawable.ic_workout)
            .setContentTitle(name)
            .setContentIntent(open())
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setLocalOnly(true)
            .setWhen(System.currentTimeMillis() + (left == null ? 0 : left))
            .setShowWhen(left != null)
            .setUsesChronometer(left != null)
            .setChronometerCountDown(true)
            .build();
    }

    private String channel(String name) {
        // Normal importance, because many phones keep silent ones off the lock screen. It makes no sound of its own: the rest alarm does.
        NotificationChannel c = new NotificationChannel(CHANNEL, name, NotificationManager.IMPORTANCE_DEFAULT);
        c.setSound(null, null);
        c.enableVibration(false);
        c.setShowBadge(false);
        manager().createNotificationChannel(c);
        return CHANNEL;
    }

    Notification notification(Round r) {
        boolean asking = r.asked() >= 0;
        JSONObject s = r.over() ? null : r.step(r.at());
        String sub = asking ? r.step(r.asked()).optString("ask") : s == null || !s.has("n") ? "" : s.optString("sub");
        // The question is about the set that is done, not the one to come.
        JSONObject about = asking ? r.step(r.asked()) : s;
        String title = about == null ? r.word("all") : about.optString("title");
        Notification.Builder b = new Notification.Builder(this, channel(r.word("name")))
            .setSmallIcon(R.drawable.ic_workout)
            .setContentTitle(title)
            .setContentText(s == null ? "" : r.line())
            .setStyle(new Notification.DecoratedCustomViewStyle())
            .setCustomContentView(asking ? question(r) : small(r, s, title))
            .setContentIntent(open())
            .setDeleteIntent(button(r, "hide", 0, 0))
            .setCategory("workout")
            // What it may show was chosen in the settings, so the phone need not hide it once more.
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setLocalOnly(true)
            .setShowWhen(false);
        if (!sub.isEmpty()) b.setSubText(sub);
        if (asking || r.at() > 0 || (s != null && s.has("n"))) b.setCustomBigContentView(big(r, s, title));
        // From Android 16 on the lock screen shrinks whatever was seen once to a small symbol, but not the coloured notification of a service
        // (AOSP, LockScreenMinimalismCoordinator).
        if (Build.VERSION.SDK_INT >= 36) b.setColorized(true).setColor(getColor(R.color.lock_ground));
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    /** One line and Done, for the lock screen as it is. */
    private RemoteViews small(Round r, JSONObject s, String title) {
        RemoteViews v = new RemoteViews(getPackageName(), R.layout.lock_small);
        v.setTextViewText(R.id.title, title);
        v.setTextViewText(R.id.line, s == null ? "" : r.line());
        v.setViewVisibility(R.id.line, s == null ? View.GONE : View.VISIBLE);
        rest(v, r);
        main(v, r, s);
        return v;
    }

    /** Opened: weight and reps with plus and minus, Undo and Done. */
    private RemoteViews big(Round r, JSONObject s, String title) {
        RemoteViews v = new RemoteViews(getPackageName(), R.layout.lock_big);
        v.setTextViewText(R.id.title, title);
        rest(v, r);
        boolean asking = r.asked() >= 0;
        boolean numbers = !asking && s != null && s.has("n");
        String weight = numbers ? r.weight() : "";
        v.setViewVisibility(R.id.ask, asking ? View.VISIBLE : View.GONE);
        if (asking) answers(v, r);
        v.setViewVisibility(R.id.weight, weight.isEmpty() ? View.GONE : View.VISIBLE);
        v.setViewVisibility(R.id.reps, numbers ? View.VISIBLE : View.GONE);
        if (numbers) {
            v.setTextViewText(R.id.kg, weight);
            v.setTextViewText(R.id.unit, s.optString("unit"));
            v.setTextViewText(R.id.n, String.valueOf(s.optInt("n")));
            v.setTextViewText(R.id.word, s.optString("word"));
            press(v, r, R.id.less, "weight", -1, "less");
            press(v, r, R.id.more, "weight", 1, "more");
            press(v, r, R.id.fewer, "reps", -1, "fewer");
            press(v, r, R.id.further, "reps", 1, "further");
        }
        v.setViewVisibility(R.id.undo, r.at() > 0 ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.undo, r.word("undo"));
        v.setOnClickPendingIntent(R.id.undo, button(r, "undo", r.at() - 1, 0));
        v.setViewVisibility(R.id.done, asking ? View.GONE : View.VISIBLE);
        if (!asking) main(v, r, s);
        return v;
    }

    private RemoteViews question(Round r) {
        RemoteViews v = new RemoteViews(getPackageName(), R.layout.lock_ask);
        // Closed, Android 12 and newer leave out the line above, where the question is otherwise.
        v.setTextViewText(R.id.question, r.step(r.asked()).optString("ask"));
        answers(v, r);
        return v;
    }

    private static final int[] LEFT = { R.id.left0, R.id.left1, R.id.left2, R.id.left3, R.id.left4 };

    private void answers(RemoteViews v, Round r) {
        // "4+" is kept as 5, as in the app.
        for (int k = 0; k < LEFT.length; k++) v.setOnClickPendingIntent(LEFT[k], button(r, "left", r.asked(), k == 4 ? 5 : k));
        v.setOnClickPendingIntent(R.id.skip, button(r, "left", r.asked(), -1));
        v.setContentDescription(R.id.skip, r.word("skip"));
    }

    private void main(RemoteViews v, Round r, JSONObject s) {
        boolean ready = s != null && r.ready();
        v.setTextViewText(R.id.done, r.word(ready ? "done" : "open"));
        v.setOnClickPendingIntent(R.id.done, ready ? button(r, "done", r.at(), 0) : open());
    }

    private void rest(RemoteViews v, Round r) {
        long left = r.left(clock.getAsLong());
        // The alarm runs by a clock that nobody can set.
        Long rings = Bell.left();
        if (rings != null) left = Math.min(left, rings);
        v.setViewVisibility(R.id.rest, left > 0 ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.over, r.until() > 0 && left <= 0 && !r.over() ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.over, r.word("over"));
        if (left <= 0) return;
        // The phone counts down by itself, nothing here runs meanwhile.
        v.setChronometerCountDown(R.id.rest, true);
        v.setChronometer(R.id.rest, SystemClock.elapsedRealtime() + left, null, true);
    }

    private void press(RemoteViews v, Round r, int view, String what, int by, String word) {
        v.setOnClickPendingIntent(view, button(r, what, r.at(), by));
        v.setContentDescription(view, r.word(word));
    }

    /** Every button has an address of its own. Otherwise Android would give an old button the meaning of the new one. */
    private PendingIntent button(Round r, String what, int step, int value) {
        Uri address = new Uri.Builder().scheme("svalo-lock").authority("tap").appendPath(r.workout()).appendPath(what).appendPath(String.valueOf(step))
            .appendPath(String.valueOf(value)).build();
        // Starts the service again if Android has closed it: that is allowed for a tap on a notification.
        return PendingIntent.getForegroundService(this, 0, new Intent(this, WorkoutService.class).setData(address), PendingIntent.FLAG_IMMUTABLE);
    }

    private PendingIntent open() {
        Intent app = new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        return PendingIntent.getActivity(this, 0, app, PendingIntent.FLAG_IMMUTABLE);
    }
}
