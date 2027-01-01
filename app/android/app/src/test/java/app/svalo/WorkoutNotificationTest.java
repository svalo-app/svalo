package app.svalo;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.AlarmManager;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.view.ContextThemeWrapper;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.RemoteViews;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ServiceController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadows.ShadowLooper;
import org.robolectric.shadows.ShadowSystemClock;

/** The notification itself, with real Android code of an old, a middle and the newest version. PICTURES=folder saves what it looks like. */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = { 26, 30, 33, 37 }, application = Application.class, shadows = TimerTest.Alarms.class, qualifiers = "w384dp-h780dp-xhdpi")
public class WorkoutNotificationTest {

    private Application app;
    private ServiceController<WorkoutService> service;
    private int told;
    private long now = 1_800_000_000_000L;

    @Before
    public void start() throws Exception {
        TimerTest.Alarms.never = false;
        app = RuntimeEnvironment.getApplication();
        WorkoutService.forget();
        WorkoutService.clock = () -> now;
        WorkoutService.tapped = () -> told++;
        assertTrue(WorkoutService.round(app).show(RoundTest.shared().getString("plan")));
        service = Robolectric.buildService(WorkoutService.class, new Intent(app, WorkoutService.class)).create().startCommand(0, 1);
    }

    @After
    public void stop() {
        WorkoutService.tapped = null;
        WorkoutService.clock = System::currentTimeMillis;
        Bell.onScreen = false;
        if (WorkoutService.running()) service.destroy();
        Bell.cancel(app);
    }

    private Notification shown() {
        return shadowOf((NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE)).getNotification(1);
    }

    private View draw(RemoteViews v) {
        return v.apply(new ContextThemeWrapper(app, android.R.style.Theme_DeviceDefault_DayNight), new FrameLayout(app));
    }

    /** Presses a button of the notification as the lock screen does, and hands its message to the service. */
    private void press(View button) {
        assertTrue(button.performClick());
        Intent sent = shadowOf(app).getNextStartedService();
        assertNotNull("nothing was sent", sent);
        service.withIntent(sent).startCommand(0, 1);
        wait(5);
    }

    private void wait(int seconds) {
        now += seconds * 1000L;
        ShadowSystemClock.advanceBy(Duration.ofSeconds(seconds));
    }

    private static String text(View v, int id) {
        return ((TextView) v.findViewById(id)).getText().toString();
    }

    private static boolean seen(View v, int id) {
        return v.findViewById(id) != null && v.findViewById(id).getVisibility() == View.VISIBLE;
    }

    private JSONArray taps() throws Exception {
        return new JSONArray(WorkoutService.round(app).taps());
    }

    private long alarm() {
        return Bell.left() == null ? -1 : android.os.SystemClock.elapsedRealtime() + Bell.left();
    }

    @Test
    public void oneTapOnTheClosedNotificationLogsTheSetAndStartsTheRest() throws Exception {
        View v = draw(shown().contentView);
        assertEquals("Bench press", text(v, R.id.title));
        assertEquals("80 kg × 8", text(v, R.id.line));
        assertFalse(seen(v, R.id.rest));
        press(v.findViewById(R.id.done));
        assertEquals("done", taps().getJSONObject(0).getString("what"));
        assertEquals(1, told);
        assertTrue(seen(draw(shown().contentView), R.id.rest));
        long rest = RoundTest.shared().getJSONObject("plan").getJSONArray("steps").getJSONObject(0).getLong("rest") * 1000;
        assertEquals(rest - 5000, alarm() - android.os.SystemClock.elapsedRealtime(), 1500);
    }

    @Test
    public void oneRepLessWithTheNotificationOpen() throws Exception {
        press(draw(shown().bigContentView).findViewById(R.id.fewer));
        press(draw(shown().bigContentView).findViewById(R.id.more));
        View v = draw(shown().bigContentView);
        assertEquals("7", text(v, R.id.n));
        assertEquals("82.5", text(v, R.id.kg));
        press(v.findViewById(R.id.done));
        assertEquals("two changes of one set are one entry", 2, taps().length());
        assertEquals(82.5, taps().getJSONObject(1).getDouble("kg"), 0);
        assertEquals(7, taps().getJSONObject(1).getInt("n"));
        press(draw(shown().bigContentView).findViewById(R.id.undo));
        assertEquals("undo", taps().getJSONObject(2).getString("what"));
        assertEquals("no alarm for a set that was taken back", -1, alarm());
    }

    @Test
    public void afterTheLastSetItAsksHowManyMore() throws Exception {
        for (int k = 0; k < 3; k++) press(draw(shown().contentView).findViewById(R.id.done));
        View v = draw(shown().contentView);
        assertNull("no Done beside the question", v.findViewById(R.id.done));
        assertEquals("How many more?", shown().extras.getString(Notification.EXTRA_SUB_TEXT));
        assertEquals("How many more?", text(v, R.id.question));
        assertEquals("about the set just done", "Bench press", text(draw(shown().bigContentView), R.id.title));
        press(v.findViewById(R.id.left4));
        assertEquals(5, taps().getJSONObject(taps().length() - 1).getInt("rir"));
        assertEquals("Dumbbell curl", text(draw(shown().contentView), R.id.title));
    }

    @Test
    public void anOldPictureOfTheNotificationCannotLogTheNextSet() throws Exception {
        View old = draw(shown().contentView);
        press(old.findViewById(R.id.done));
        press(old.findViewById(R.id.done));
        assertEquals(1, taps().length());
    }

    @Test
    public void itGoesOnAfterAndroidClosedTheApp() throws Exception {
        press(draw(shown().contentView).findViewById(R.id.done));
        View before = draw(shown().contentView);
        service.destroy();
        Bell.cancel(app);
        WorkoutService.forget();
        // Android starts it again with nothing in its hands.
        service = Robolectric.buildService(WorkoutService.class).create();
        service.get().onStartCommand(null, 0, 1);
        assertTrue("the rest rings although the page never heard of it", alarm() > 0);
        assertTrue(seen(draw(shown().contentView), R.id.rest));
        press(before.findViewById(R.id.done));
        assertEquals(2, taps().length());
    }

    @Test
    public void afterTheRestItSaysSoAndRings() throws Exception {
        press(draw(shown().contentView).findViewById(R.id.done));
        wait(300);
        ShadowLooper.idleMainLooper();
        View v = draw(shown().contentView);
        assertTrue(seen(v, R.id.over));
        assertFalse(seen(v, R.id.rest));
        assertTrue(shadowOf((android.os.Vibrator) app.getSystemService(Context.VIBRATOR_SERVICE)).isVibrating());
    }

    @Test
    public void aForgottenWorkoutDoesNotStayAllNight() throws Exception {
        AlarmManager alarms = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        var last = shadowOf(alarms).getScheduledAlarms().stream().filter(a -> "WorkoutService".equals(a.getTag())).findFirst().get();
        shadowOf(alarms).fireAlarm(last);
        ShadowLooper.idleMainLooper();
        assertNull(shown());
        assertTrue("the workout itself stays", WorkoutService.round(app).visible());
    }

    @Test
    public void oneAlarmForThePageAndTheLockScreen() throws Exception {
        press(draw(shown().contentView).findViewById(R.id.done));
        Bell.in(app, 60_000);
        AlarmManager alarms = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        assertEquals(android.os.Build.VERSION.SDK_INT == 33 ? 0 : 1, shadowOf(alarms).getScheduledAlarms().stream().filter(a -> "RestAlarm".equals(a.getTag())).count());
    }

    @Test
    public void whatAndroidIsAskedFor() throws Exception {
        Notification n = shown();
        assertEquals(Notification.VISIBILITY_PUBLIC, n.visibility);
        assertTrue((n.flags & Notification.FLAG_ONGOING_EVENT) != 0);
        assertTrue((n.flags & Notification.FLAG_ONLY_ALERT_ONCE) != 0);
        assertNull(n.sound);
        var channel = ((NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE)).getNotificationChannel("workout");
        assertNull(channel.getSound());
        assertFalse(channel.shouldVibrate());
        assertEquals("silent ones are kept off the lock screen", NotificationManager.IMPORTANCE_DEFAULT, channel.getImportance());
        assertTrue(shadowOf(n.contentIntent).isActivityIntent());
    }

    @Test
    public void withoutNamesNothingOfThemIsAnywhereInTheNotification() throws Exception {
        JSONObject plan = RoundTest.shared().getJSONObject("plan");
        JSONArray steps = plan.getJSONArray("steps");
        for (int k = 0; k < steps.length(); k++) {
            JSONObject s = steps.getJSONObject(k);
            for (String f : new String[] { "n", "jump", "word", "unit", "list", "at" }) s.remove(f);
            s.put("title", "Workout");
        }
        WorkoutService.round(app).show(plan.put("lists", new JSONArray()).toString());
        service.startCommand(0, 1);
        View v = draw(shown().contentView);
        assertEquals("Workout", text(v, R.id.title));
        assertEquals("Set 1 of 3", text(v, R.id.line));
        assertNull("nothing to open", shown().bigContentView);
        assertFalse(shown().extras.toString().contains("Bench"));
        press(v.findViewById(R.id.done));
        assertFalse(taps().getJSONObject(0).has("kg"));
    }

    /** The page's calls come on a thread of their own, and may end the workout or change the plan in the middle of a drawing. */
    @Test
    public void thePageMayChangeEverythingWhileItIsDrawn() throws Exception {
        String full = RoundTest.shared().getString("plan");
        String quiet = new JSONObject(full).put("steps", new JSONArray()).put("at", 0).put("ask", -1).toString();
        String asking = new JSONObject(full).put("at", 1).put("ask", 0).toString();
        Round r = WorkoutService.round(app);
        AtomicBoolean on = new AtomicBoolean(true);
        AtomicReference<Exception> failed = new AtomicReference<>();
        Thread page = new Thread(() -> {
            try {
                while (on.get()) {
                    r.show(full);
                    r.show(asking);
                    r.show(quiet);
                    r.clear();
                }
            } catch (Exception e) {
                failed.set(e);
            }
        });
        page.start();
        try {
            long end = System.nanoTime() + 3_000_000_000L;
            while (System.nanoTime() < end) service.withIntent(new Intent(app, WorkoutService.class)).startCommand(0, 1);
        } finally {
            on.set(false);
            page.join();
        }
        assertNull(failed.get());
    }

    @Test
    public void swipedAwayItStaysAwayForThisWorkout() throws Exception {
        Intent sent = shadowOf(shown().deleteIntent).getSavedIntent();
        service.withIntent(sent).startCommand(0, 1);
        ShadowLooper.idleMainLooper();
        assertNull(shown());
        assertTrue(WorkoutService.round(app).show(RoundTest.shared().getString("plan")));
        assertFalse(WorkoutService.round(app).visible());
        assertTrue(WorkoutService.round(app).show(RoundTest.shared().getJSONObject("plan").put("workout", "next").toString()));
        assertTrue(WorkoutService.round(app).visible());
    }

    /** What a closed notification has for us, see values/lock.xml: more than that is cut off, on the locked screen of Android 8 the lower part of Done. */
    private static float row() {
        int level = android.os.Build.VERSION.SDK_INT;
        return level < 28 ? 38.5f : level < 31 ? 40 : 48;
    }

    /** 48 dp is what a finger needs, and closed as much of it as Android leaves. The open one may be 252 dp high. */
    @Test
    public void everyButtonIsBigEnoughAndEverythingFits() throws Exception {
        assertFalse("cut before the first set", cut(R.id.title) || cut(R.id.line));
        press(draw(shown().contentView).findViewById(R.id.done));
        assertFalse("cut during the rest", cut(R.id.rest));
        measure(draw(shown().contentView), row(), "closed");
        measure(draw(shown().bigContentView), 252, "open");
        for (int k = 0; k < 2; k++) press(draw(shown().contentView).findViewById(R.id.done));
        measure(draw(shown().contentView), row(), "question");
        measure(draw(shown().bigContentView), 252, "question-open");
    }

    /** With the frame Android draws around it: what is above the most it allows is cut off. */
    @Test
    public void itFitsIntoTheFrameOfAndroid() throws Exception {
        framed("");
        press(draw(shown().contentView).findViewById(R.id.done));
        framed("-rest");
        for (int k = 0; k < 2; k++) press(draw(shown().contentView).findViewById(R.id.done));
        framed("-question");
    }

    @Test
    @Config(sdk = 37, qualifiers = "w384dp-h780dp-night-xhdpi")
    public void inTheDark() throws Exception {
        press(draw(shown().contentView).findViewById(R.id.done));
        framed("-dark");
    }

    /** Czech words are longer, and some people read large letters: the name may be cut, a button or a number may not. */
    @Test
    @Config(qualifiers = "w384dp-h780dp-xhdpi", fontScale = 1.3f)
    public void longWordsAndLargeLetters() throws Exception {
        JSONObject plan = new JSONObject(RoundTest.shared().getString("plan").replace("Bench press", "Rumunský mrtvý tah na jedné noze s jednoručkou")
            .replace("How many more?", "Kolik by jich ještě šlo?").replace("\"done\":\"Done\"", "\"done\":\"Hotovo\"")
            .replace("\"undo\":\"Undo\"", "\"undo\":\"Vrátit zpět\"").replace("kg with the bar", "kg s osou"));
        WorkoutService.round(app).show(plan.toString());
        press(draw(shown().contentView).findViewById(R.id.done));
        assertTrue("the countdown is cut", app.getResources().getConfiguration().fontScale > 1 && !cut(R.id.rest) && !cut(R.id.line));
        framed("-long-rest");
        for (int k = 0; k < 2; k++) press(draw(shown().contentView).findViewById(R.id.done));
        framed("-long-question");
    }

    private boolean cut(int id) throws Exception {
        View v = draw(shown().contentView);
        float dp = app.getResources().getDisplayMetrics().density;
        // What Android 17 leaves of the narrow case, beside its icon and its arrow.
        v.measure(View.MeasureSpec.makeMeasureSpec(Math.round(204 * dp), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec((int) (row() * dp), View.MeasureSpec.EXACTLY));
        v.layout(0, 0, v.getMeasuredWidth(), v.getMeasuredHeight());
        android.text.Layout text = ((TextView) v.findViewById(id)).getLayout();
        return text.getEllipsisCount(0) > 0 || text.getHeight() > v.findViewById(id).getHeight();
    }

    /** From Android 16 on what was seen once shrinks to a symbol on the lock screen, but not the coloured notification of a service. */
    @Test
    @Config(sdk = { 35, 36, 37 })
    public void itKeepsItsSizeOnTheLockScreen() {
        boolean coloured = shown().extras.getBoolean(Notification.EXTRA_COLORIZED);
        assertEquals(android.os.Build.VERSION.SDK_INT >= 36, coloured);
        if (coloured) assertEquals(0xffffffff, shown().color);
    }

    @Test
    @Config(sdk = 37, qualifiers = "w384dp-h780dp-xhdpi")
    public void itsGroundFollowsLightAndDark() {
        org.robolectric.RuntimeEnvironment.setQualifiers("+night");
        service.get().onConfigurationChanged(app.getResources().getConfiguration());
        assertEquals(0xff181b21, shown().color);
    }

    private void framed(String name) throws Exception {
        Notification n = shown();
        n.flags |= Notification.FLAG_FOREGROUND_SERVICE;
        Notification.Builder b = Notification.Builder.recoverBuilder(app, n);
        measure(draw(b.createContentView()), 256, "framed-closed" + name);
        measure(draw(b.createBigContentView()), 256, "framed-open" + name);
    }

    private void measure(View v, float most, String name) throws Exception {
        float dp = app.getResources().getDisplayMetrics().density;
        // The narrow case: 360 dp of screen, less the margins Android puts around the shade.
        int width = Math.round(328 * dp);
        v.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(Math.round(600 * dp), View.MeasureSpec.AT_MOST));
        v.layout(0, 0, width, v.getMeasuredHeight());
        System.out.println(name + ", Android " + android.os.Build.VERSION.SDK_INT + ": " + v.getMeasuredHeight() / dp + " dp high");
        assertTrue(name + " is " + v.getMeasuredHeight() / dp + " dp high", v.getMeasuredHeight() <= most * dp);
        if (!name.startsWith("framed")) buttons(v, dp, most < 48 ? 38 : 48);
        String to = System.getenv("PICTURES");
        if (to == null) return;
        Bitmap picture = Bitmap.createBitmap(width, v.getMeasuredHeight(), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(picture);
        c.drawColor(android.os.Build.VERSION.SDK_INT >= 36 ? app.getColor(R.color.lock_ground) : 0xfff3f3f7);
        v.draw(c);
        try (FileOutputStream out = new FileOutputStream(new File(to, name + "-" + android.os.Build.VERSION.SDK_INT + ".png"))) {
            picture.compress(Bitmap.CompressFormat.PNG, 100, out);
        }
    }

    private static void buttons(View v, float dp, int least) {
        if (v.getVisibility() != View.VISIBLE) return;
        if (v.hasOnClickListeners()) {
            String name = v.getId() == View.NO_ID ? "?" : v.getResources().getResourceEntryName(v.getId());
            assertTrue(name + " is only " + v.getHeight() / dp + " dp high", v.getHeight() >= least * dp);
            assertTrue(name + " is only " + v.getWidth() / dp + " dp wide", v.getWidth() >= 40 * dp);
            assertTrue(name + " has no words", v instanceof TextView t ? t.length() > 0 : v.getContentDescription() != null);
        }
        if (v instanceof ViewGroup g) for (int k = 0; k < g.getChildCount(); k++) buttons(g.getChildAt(k), dp, least);
    }
}
