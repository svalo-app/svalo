package app.svalo;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.ServerPath;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;

/**
 * The web part that updates itself. The page may only say "look", "start it", "I am up", "a workout is open" and "go back": no address,
 * path, file or signature ever comes from it.
 */
@CapacitorPlugin(name = "Web")
public class Web extends Plugin {

    /** So long a new one may take to say that it is up, with the app in front. */
    static final long UP_MS = 20_000;
    /** The app looks by itself this long after a start, so that a repair arrives although the page is broken. Not when the person switched it off. */
    private static final long LOOK_MS = 10_000;
    private static final long HALF_HOUR = 30 * 60_000L;

    private static WebParts parts;
    private static long looked = 0;
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable late = this::late;
    private final Runnable look = () -> look(false, false, false, null);

    /** Only the official app, with the public key of its maker inside. Anybody else's app stays as it was built. */
    static boolean on() {
        return BuildConfig.APPLICATION_ID.equals("app.svalo") && !BuildConfig.WEB_KEY.isEmpty();
    }

    static synchronized WebParts parts(Context any) {
        if (parts == null) parts = new WebParts(
            new File(any.getNoBackupFilesDir(), "web"),
            BuildConfig.WEB_KEY,
            BuildConfig.APPLICATION_ID,
            BuildConfig.WEB_BASE,
            System::currentTimeMillis
        );
        return parts;
    }

    /** Where the page comes from this time. Always said, so that nothing the page saved for Capacitor counts. */
    static ServerPath path(Context any) {
        any.getSharedPreferences(com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH)
            .apply();
        File f = null;
        if (on()) {
            try {
                f = parts(any).begin(WorkoutService.running());
            } catch (RuntimeException e) {
                Log.e(WebParts.TAG, "the one inside the app starts", e);
            }
        }
        return f == null
            ? new ServerPath(ServerPath.PathType.ASSET_PATH, "public")
            : new ServerPath(ServerPath.PathType.BASE_PATH, f.getPath());
    }

    @Override
    public void load() {
        if (on()) main.postDelayed(look, LOOK_MS);
    }

    @Override
    protected void handleOnResume() {
        if (on() && parts(getContext()).unsure()) main.postDelayed(late, UP_MS);
    }

    @Override
    protected void handleOnPause() {
        main.removeCallbacks(late);
    }

    @Override
    protected void handleOnDestroy() {
        main.removeCallbacks(late);
        main.removeCallbacks(look);
    }

    private void late() {
        WebParts p = parts(getContext());
        if (!p.unsure()) return;
        Log.w(WebParts.TAG, "it did not come up");
        p.failed();
        getActivity().recreate();
    }

    @PluginMethod
    public void state(PluginCall call) throws JSONException {
        call.resolve(on() ? JSObject.fromJSONObject(parts(getContext()).says()) : new JSObject());
    }

    @PluginMethod
    public void up(PluginCall call) {
        main.removeCallbacks(late);
        if (on()) {
            WebParts p = parts(getContext());
            p.up();
            WORK.execute(p::check);
        }
        call.resolve();
    }

    @PluginMethod
    public void busy(PluginCall call) {
        if (on()) parts(getContext()).busy(call.getBoolean("on", false));
        call.resolve();
    }

    /** Whether the app may look by itself. Kept here too, because it looks without the page. */
    @PluginMethod
    public void quiet(PluginCall call) {
        if (on()) parts(getContext()).quiet(call.getBoolean("on", false));
        call.resolve();
    }

    /** tapped: somebody wants what is there, however large. now: somebody asked whether there is something. free: the connection costs nothing. */
    @PluginMethod
    public void look(PluginCall call) {
        look(call.getBoolean("tapped", false), call.getBoolean("now", false), call.getBoolean("free", false), call);
    }

    private void look(boolean tapped, boolean now, boolean free, PluginCall call) {
        boolean asked = tapped || now;
        if (!on() || !parts(getContext()).mayLook(asked) || !due(asked)) {
            if (call != null) call.resolve();
            return;
        }
        Context any = getContext().getApplicationContext();
        WORK.execute(() -> {
            try {
                WebFetch.Source app = name -> any.getAssets().open("public/" + name);
                WebFetch f = new WebFetch(
                    parts(any),
                    WebFetch.from(BuildConfig.HOME),
                    app,
                    BuildConfig.WEB_KEY,
                    BuildConfig.APPLICATION_ID,
                    BuildConfig.WEB_BASE
                );
                if (f.look(tapped || free, any.getNoBackupFilesDir().getUsableSpace()) == WebFetch.Found.READY) notifyListeners("ready", new JSObject());
            } catch (IOException | RuntimeException e) {
                Log.w(WebParts.TAG, "nothing fetched: " + e.getMessage());
            }
            if (call != null) call.resolve();
        });
    }

    /** At most twice an hour, unless somebody asked. */
    private static synchronized boolean due(boolean asked) {
        long now = android.os.SystemClock.elapsedRealtime();
        if (!asked && looked > 0 && now - looked < HALF_HOUR) return false;
        looked = now;
        return true;
    }

    @PluginMethod
    public void start(PluginCall call) {
        boolean yes = on() && parts(getContext()).wanted(WorkoutService.running());
        call.resolve(new JSObject().put("yes", yes));
        if (yes) main.post(() -> getActivity().recreate());
    }

    @PluginMethod
    public void back(PluginCall call) {
        if (on()) {
            parts(getContext()).back();
            main.post(() -> getActivity().recreate());
        }
        call.resolve();
    }

    @PluginMethod
    public void told(PluginCall call) {
        if (on()) parts(getContext()).told();
        call.resolve();
    }
}
