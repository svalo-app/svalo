package app.svalo;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import org.json.JSONException;

/** Between the page and the notification of a running workout, see WorkoutService. */
@CapacitorPlugin(name = "LockLog", permissions = @Permission(alias = "show", strings = { Manifest.permission.POST_NOTIFICATIONS }))
public class LockLog extends Plugin {

    private final Runnable tapped = () -> notifyListeners("tap", new JSObject());

    @Override
    public void load() {
        WorkoutService.tapped = tapped;
    }

    /** The person may just have allowed notifications in Android's settings, or the service was refused before: the workout is shown now. */
    @Override
    protected void handleOnResume() {
        WorkoutService.refresh(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        if (WorkoutService.tapped == tapped) WorkoutService.tapped = null;
    }

    /** plan: LockPlan in src/workout/lock.ts. late: there are taps it does not know of, and it was not taken. */
    @PluginMethod
    public void show(PluginCall call) {
        try {
            boolean taken = round().show(call.getString("plan", ""));
            if (taken) WorkoutService.refresh(getContext());
            JSObject answer = new JSObject();
            answer.put("late", !taken);
            call.resolve(answer);
        } catch (JSONException | IOException | RuntimeException e) {
            call.reject("not saved", e);
        }
    }

    @PluginMethod
    public void taps(PluginCall call) {
        JSObject answer = new JSObject();
        answer.put("taps", round().taps());
        call.resolve(answer);
    }

    /** upTo: the page has these on its own disk. */
    @PluginMethod
    public void taken(PluginCall call) {
        Long upTo = call.getLong("upTo");
        if (upTo == null) {
            call.reject("upTo is missing");
            return;
        }
        try {
            round().taken(upTo);
            call.resolve();
        } catch (JSONException | IOException | RuntimeException e) {
            call.reject("not saved", e);
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        try {
            round().clear();
        } catch (JSONException | IOException | RuntimeException e) {
            call.reject("not saved", e);
            return;
        }
        WorkoutService.refresh(getContext());
        call.resolve();
    }

    @PluginMethod
    public void allowed(PluginCall call) {
        JSObject answer = new JSObject();
        answer.put("on", on());
        call.resolve(answer);
    }

    /** Android's own question, on Android 13 and newer. It comes at most twice, then the answer is always no. */
    @PluginMethod
    public void ask(PluginCall call) {
        if (on() || Build.VERSION.SDK_INT < 33 || getPermissionState("show") == PermissionState.GRANTED) allowed(call);
        else requestPermissionForAlias("show", call, "asked");
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        WorkoutService.refresh(getContext());
        allowed(call);
    }

    @PluginMethod
    public void settings(PluginCall call) {
        Intent there = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        // Some phones have no such page.
        if (Safe.run("the settings", () -> getActivity().startActivity(there))) call.resolve();
        else call.reject("no settings");
    }

    private boolean on() {
        return ((NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE)).areNotificationsEnabled();
    }

    private Round round() {
        return WorkoutService.round(getContext());
    }
}
