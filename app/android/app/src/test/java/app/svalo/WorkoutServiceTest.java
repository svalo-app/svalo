package app.svalo;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.ContextWrapper;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import java.time.Duration;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ServiceController;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowLooper;
import org.robolectric.shadows.ShadowSystemClock;

/** When the one service of a workout runs and when it ends, with the code of every Android from 8 to 17. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37 }, application = Application.class, shadows = TimerTest.Alarms.class)
public class WorkoutServiceTest {

    private Application app;
    private ServiceController<WorkoutService> service;

    @Before
    public void start() throws Exception {
        TimerTest.Alarms.never = false;
        app = RuntimeEnvironment.getApplication();
        WorkoutService.forget();
        WorkoutService.round(app).clear();
        Bell.cancel(app);
    }

    @After
    public void stop() {
        Bell.cancel(app);
        if (WorkoutService.running()) service.destroy();
    }

    private void rest(int seconds) {
        Bell.in(app, seconds * 1000L, "Rest timer");
        WorkoutService.refresh(app);
        ShadowLooper.idleMainLooper();
    }

    private void noRest() {
        Bell.cancel(app);
        WorkoutService.refresh(app);
        ShadowLooper.idleMainLooper();
    }

    private void workout() throws Exception {
        assertTrue(WorkoutService.round(app).show(RoundTest.shared().getString("plan")));
        WorkoutService.refresh(app);
        ShadowLooper.idleMainLooper();
    }

    /** What Android does with the message to start the service. */
    private void android() {
        Intent it = shadowOf(app).getNextStartedService();
        assertNotNull("nothing was started", it);
        assertNull("started twice", shadowOf(app).getNextStartedService());
        service = Robolectric.buildService(WorkoutService.class, it).create().startCommand(0, 1);
    }

    private void wait(int seconds) {
        ShadowSystemClock.advanceBy(Duration.ofSeconds(seconds));
        ShadowLooper.idleMainLooper();
    }

    private Notification shown() {
        return shadowOf((NotificationManager) app.getSystemService(Application.NOTIFICATION_SERVICE)).getNotification(1);
    }

    private boolean ended() {
        return shadowOf(service.get()).isStoppedBySelf() && shadowOf(service.get()).isForegroundStopped() && !WorkoutService.running();
    }

    private static boolean logs(Notification n) {
        return n.contentView != null;
    }

    @Test
    public void withoutRestAndWithoutTheLockScreenNothingRuns() {
        noRest();
        assertNull(shadowOf(app).getNextStartedService());
    }

    @Test
    public void whoeverRestsIsNotKeptInAndroidsSettings() {
        Bell.in(app, 90_000, "Rest: Eva");
        WorkoutService.refresh(app);
        ShadowLooper.idleMainLooper();
        android();
        var known = ((NotificationManager) app.getSystemService(Application.NOTIFICATION_SERVICE)).getNotificationChannels();
        assertTrue(known.stream().noneMatch(c -> c.getName().toString().contains("Eva")));
        assertEquals("Rest: Eva", shown().extras.getString(Notification.EXTRA_TITLE));
    }

    @Test
    public void itRunsDuringARestAndCountsDown() {
        rest(90);
        android();
        Notification n = shadowOf(service.get()).getLastForegroundNotification();
        assertEquals("Rest timer", n.extras.getString(Notification.EXTRA_TITLE));
        assertTrue(n.extras.getBoolean(Notification.EXTRA_CHRONOMETER_COUNT_DOWN));
        assertEquals(90_000, n.when - System.currentTimeMillis(), 1000);
        assertFalse(logs(n));
        if (Build.VERSION.SDK_INT >= 34) assertEquals(ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH, service.get().getForegroundServiceType());
    }

    @Test
    public void itStaysUntilTheSoundIsOver() {
        rest(90);
        android();
        wait(90);
        assertFalse("Android 17 would mute the sound", ended());
        wait(1);
        assertTrue(ended());
        assertNull(shown());
    }

    @Test
    public void aRestEndedByHandEndsIt() {
        rest(90);
        android();
        noRest();
        assertTrue(ended());
        rest(60);
        android();
        assertTrue(WorkoutService.running());
    }

    @Test
    public void aLongerRestIsNotEndedByTheOneBefore() {
        rest(10);
        android();
        rest(60);
        wait(30);
        assertFalse(ended());
        assertNull("started once more", shadowOf(app).getNextStartedService());
    }

    @Test
    public void aBrokenPlanStillShowsSomething() throws Exception {
        // Android ends an app that starts such a service and shows nothing.
        assertTrue(WorkoutService.round(app).show("{\"workout\":\"w\",\"heard\":0,\"steps\":[{}],\"at\":0}"));
        WorkoutService.refresh(app);
        ShadowLooper.idleMainLooper();
        android();
        assertNotNull(shown());
    }

    @Test
    public void refusedByAndroidNothingCrashes() {
        ContextWrapper refuses = new ContextWrapper(app) {
            @Override
            public ComponentName startForegroundService(Intent it) {
                throw new SecurityException("not at all");
            }
        };
        Bell.in(app, 90_000, "Rest timer");
        WorkoutService.refresh(refuses);
        ShadowLooper.idleMainLooper();
        assertFalse(WorkoutService.running());
        assertNotNull("the rest goes on without it", Bell.left());
    }

    @Test
    public void aRestTakenBackAtOnceDoesNotCrash() {
        rest(90);
        noRest();
        android();
        assertEquals("Android demands a notification first", 1, shadowOf(service.get()).getLastForegroundNotificationId());
        assertTrue(ended());
    }

    @Test
    public void withoutANameItIsCalledSvalo() {
        Bell.in(app, 90_000, "");
        WorkoutService.refresh(app);
        ShadowLooper.idleMainLooper();
        android();
        assertEquals("Svalo Custom", shadowOf(service.get()).getLastForegroundNotification().extras.getString(Notification.EXTRA_TITLE));
    }

    @Test
    public void oneServiceAndOneNotificationForBoth() throws Exception {
        workout();
        android();
        assertTrue(logs(shown()));
        rest(30);
        assertNull("a second one", shadowOf(app).getNextStartedService());
        assertEquals(1, shadowOf((NotificationManager) app.getSystemService(Application.NOTIFICATION_SERVICE)).size());
        assertTrue("the countdown took the place of the workout", logs(shown()));
        wait(40);
        assertFalse("the workout goes on after the rest", ended());
        assertTrue(logs(shown()));
        // Switched off, or finished, in the middle of a rest: that one still has to ring.
        rest(30);
        WorkoutService.round(app).clear();
        WorkoutService.refresh(app);
        ShadowLooper.idleMainLooper();
        assertFalse(ended());
        assertFalse(logs(shown()));
        wait(40);
        wait(1);
        assertTrue(ended());
    }

    @Test
    public void whereNotificationsAreRefusedOnlyTheRestRuns() throws Exception {
        shadowOf((NotificationManager) app.getSystemService(Application.NOTIFICATION_SERVICE)).setNotificationsEnabled(false);
        workout();
        assertNull(shadowOf(app).getNextStartedService());
        rest(30);
        android();
        assertFalse(logs(shadowOf(service.get()).getLastForegroundNotification()));
    }

    @Test
    public void allowedLaterInAndroidsSettingsItIsThereOnReturn() throws Exception {
        NotificationManager all = (NotificationManager) app.getSystemService(Application.NOTIFICATION_SERVICE);
        shadowOf(all).setNotificationsEnabled(false);
        workout();
        assertNull(shadowOf(app).getNextStartedService());
        shadowOf(all).setNotificationsEnabled(true);
        new LockLog() {
            @Override
            public android.content.Context getContext() {
                return app;
            }
        }.handleOnResume();
        ShadowLooper.idleMainLooper();
        android();
        assertTrue(logs(shown()));
    }
}
