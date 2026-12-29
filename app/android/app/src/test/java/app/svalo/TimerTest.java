package app.svalo;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.AlarmManager;
import android.app.Application;
import android.os.Build;
import android.os.Handler;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.Implementation;
import org.robolectric.annotation.Implements;
import org.robolectric.shadows.ShadowAlarmManager;
import org.robolectric.shadows.ShadowLooper;
import org.robolectric.shadows.ShadowPowerManager;

/** The end of a rest on every Android from 8 to 17, with alarms refused as the real ones refuse them. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37 }, application = Application.class, shadows = TimerTest.Alarms.class)
public class TimerTest {

    /** Robolectric allows every alarm. Android 12 and 13 do not: AlarmManagerService.set() throws, also for one with a listener. */
    @Implements(AlarmManager.class)
    public static class Alarms extends ShadowAlarmManager {

        static boolean never = false;

        @Implementation
        protected void setExact(int type, long at, String tag, AlarmManager.OnAlarmListener listener, Handler handler) {
            if (never || (Build.VERSION.SDK_INT >= 31 && Build.VERSION.SDK_INT <= 33)) throw new SecurityException("needs SCHEDULE_EXACT_ALARM");
            super.setExact(type, at, tag, listener, handler);
        }
    }

    private Application app;
    private Timer timer;
    private int called;

    @Before
    public void start() {
        Alarms.never = false;
        app = RuntimeEnvironment.getApplication();
        timer = new Timer(app, () -> called++);
        ShadowPowerManager.clearWakeLocks();
        timer = new Timer(app, () -> called++);
    }

    private List<ShadowAlarmManager.ScheduledAlarm> alarms() {
        return shadowOf((AlarmManager) app.getSystemService(Application.ALARM_SERVICE)).getScheduledAlarms();
    }

    private static boolean awake() {
        return ShadowPowerManager.getLatestWakeLock() != null && ShadowPowerManager.getLatestWakeLock().isHeld();
    }

    /** Lets the time pass; the alarm comes as Android would bring it. */
    private void wait(int seconds) {
        ShadowLooper.idleMainLooper(seconds, TimeUnit.SECONDS);
        long now = android.os.SystemClock.elapsedRealtime();
        for (ShadowAlarmManager.ScheduledAlarm a : List.copyOf(alarms())) if (a.getTriggerAtMs() <= now) shadowOf((AlarmManager) app.getSystemService(Application.ALARM_SERVICE)).fireAlarm(a);
        ShadowLooper.idleMainLooper();
    }

    private void once() {
        wait(89);
        assertEquals("too early", 0, called);
        wait(1);
        assertEquals(1, called);
        wait(200);
        assertEquals("twice", 1, called);
    }

    @Test
    public void itCallsOnceOnEveryAndroid() {
        timer.in(90_000);
        assertEquals(Build.VERSION.SDK_INT >= 31 && Build.VERSION.SDK_INT <= 33 ? 0 : 1, alarms().size());
        assertTrue(awake());
        once();
    }

    /** Deep sleep: Android holds the alarm back until somebody picks the phone up. */
    @Test
    public void itCallsInTimeWithoutTheAlarmAndTheLateOneIsGone() {
        timer.in(90_000);
        ShadowLooper.idleMainLooper(90, TimeUnit.SECONDS);
        assertEquals(1, called);
        assertEquals("it would end the next rest", 0, alarms().size());
        assertTrue("the sound still needs the phone awake", awake());
    }

    /** A phone that ignores the wake lock: its own clock stands still, the alarm wakes it. */
    @Test
    public void theAlarmAloneIsEnoughAndTheOtherWayIsGone() {
        timer.in(90_000);
        if (alarms().isEmpty()) return;
        alarms().get(0).onAlarmListener.onAlarm();
        assertEquals(1, called);
        wait(200);
        assertEquals("twice", 1, called);
    }

    @Test
    public void withoutAnyExactAlarmItStillCalls() {
        Alarms.never = true;
        timer.in(90_000);
        assertTrue(awake());
        once();
    }

    @Test
    public void aFailureAtTheEndDoesNotCrash() {
        Timer bad = new Timer(app, () -> {
            called++;
            throw new IllegalStateException("no sound");
        });
        bad.in(90_000);
        once();
    }

    @Test
    public void takenBackItStaysQuietAndLetsThePhoneSleep() {
        timer.in(90_000);
        timer.off();
        assertFalse(awake());
        wait(200);
        assertEquals(0, called);
    }

    @Test
    public void aNewOneReplacesTheOneBefore() {
        timer.in(10_000);
        timer.in(90_000);
        once();
    }
}
