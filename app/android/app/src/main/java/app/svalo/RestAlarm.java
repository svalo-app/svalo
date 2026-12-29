package app.svalo;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Rings when a rest is over while the phone is locked or another app is open. While Svalo is on the screen the page rings itself. */
@CapacitorPlugin(name = "RestAlarm")
public class RestAlarm extends Plugin {

    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    @Override
    protected void handleOnStart() {
        Bell.onScreen = true;
    }

    @Override
    protected void handleOnStop() {
        Bell.onScreen = false;
    }

    @Override
    protected void handleOnDestroy() {
        // With the workout on the lock screen the rest goes on without this page. A page that only starts again takes it over.
        Safe.run("ending", () -> {
            if (getActivity() != null && getActivity().isChangingConfigurations()) return;
            if (WorkoutService.logging(getContext())) return;
            Bell.cancel(getContext());
            WorkoutService.refresh(getContext());
        });
    }

    /** ms: how long from now. Replaces the alarm before. */
    @PluginMethod
    public void set(PluginCall call) {
        Integer ms = call.getInt("ms");
        if (ms == null || ms < 0) {
            call.reject("ms is missing");
            return;
        }
        String name = call.getString("name", "");
        // On the thread that also rings, or the end of one rest could stop the service of the next.
        MAIN.post(() ->
            Safe.run("starting a rest", () -> {
                Bell.in(getContext(), ms, name);
                WorkoutService.refresh(getContext());
            })
        );
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        MAIN.post(() ->
            Safe.run("ending a rest", () -> {
                Bell.cancel(getContext());
                WorkoutService.refresh(getContext());
            })
        );
        call.resolve();
    }

    /** on: the screen does not go dark by itself. */
    @PluginMethod
    public void awake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on"));
        Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            Safe.run("keeping the screen on", () -> {
                if (on) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
            call.resolve();
        });
    }
}
