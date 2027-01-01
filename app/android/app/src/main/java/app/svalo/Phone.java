package app.svalo;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Debug;
import android.os.PersistableBundle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** What the page cannot find out by itself: a browser may name a made-up Android version, and it does not know where the app came from. */
@CapacitorPlugin(name = "Phone")
public class Phone extends Plugin {

    @PluginMethod
    public void android(PluginCall call) {
        JSObject answer = new JSObject();
        answer.put("version", Build.VERSION.RELEASE);
        answer.put("level", Build.VERSION.SDK_INT);
        boolean play = forPlay(getContext());
        answer.put("store", play || fromStore());
        answer.put("play", play);
        call.resolve(answer);
    }

    /** What this process holds, pictures for the screen included. The page is drawn by another one, which Android hides from every app. */
    @PluginMethod
    public void memory(PluginCall call) {
        Debug.MemoryInfo all = new Debug.MemoryInfo();
        Debug.getMemoryInfo(all);
        JSObject answer = new JSObject();
        answer.put("mb", Math.round(all.getTotalPss() / 1024f));
        call.resolve(answer);
    }

    /** The name of ClipDescription.EXTRA_IS_SENSITIVE, which is there from Android 13 on. Older ones ignore it. */
    static final String SENSITIVE = "android.content.extra.IS_SENSITIVE";

    /** Copies without Android showing the text on the screen, or a keyboard offering it in plain sight. */
    @PluginMethod
    public void copySecret(PluginCall call) {
        ClipboardManager clipboard = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
        clipboard.setPrimaryClip(secret(call.getString("text", "")));
        call.resolve();
    }

    static ClipData secret(String text) {
        ClipData clip = ClipData.newPlainText("", text);
        PersistableBundle marks = new PersistableBundle();
        marks.putBoolean(SENSITIVE, true);
        clip.getDescription().setExtras(marks);
        return clip;
    }

    /** This is the build for Google Play, whose rules allow no way to paying elsewhere. When in doubt it is. */
    static boolean forPlay(Context app) {
        try {
            PackageManager all = app.getPackageManager();
            Bundle more = all.getApplicationInfo(app.getPackageName(), PackageManager.GET_META_DATA).metaData;
            return more == null || more.getBoolean("app.svalo.play", true);
        } catch (Exception e) {
            return true;
        }
    }

    /** Google Play updates what it has installed. An app from a file has to look for newer ones by itself. */
    private boolean fromStore() {
        PackageManager all = getContext().getPackageManager();
        String own = getContext().getPackageName();
        try {
            String by = Build.VERSION.SDK_INT >= 30
                ? all.getInstallSourceInfo(own).getInstallingPackageName()
                : all.getInstallerPackageName(own);
            return "com.android.vending".equals(by);
        } catch (Exception e) {
            return false;
        }
    }
}
