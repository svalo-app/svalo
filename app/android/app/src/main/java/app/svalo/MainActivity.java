package app.svalo;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    /** A page that dies again this soon would only start and die for ever. */
    private static final long AGAIN_MS = 20_000;
    private static long died = -AGAIN_MS;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // The link that opened the app was followed the first time. Android hands it over again whenever it brings the app back.
        if (savedInstanceState != null || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) setIntent(
            new Intent(this, MainActivity.class)
        );
        setIntent(asAddress(getIntent()));
        registerPlugin(LockLog.class);
        registerPlugin(RestAlarm.class);
        registerPlugin(Phone.class);
        registerPlugin(Web.class);
        bridgeBuilder.setServerPath(Web.path(this));
        bridgeBuilder.addWebViewListener(
            new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView page, RenderProcessGoneDetail detail) {
                    return again();
                }
            }
        );
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(asAddress(intent));
    }

    /** The longest text that is read. The page refuses longer ones too (READ in link.ts). */
    static final int MOST = 8000;

    /** Shared text comes to the page the way a link does, and like one it is only looked at. Everything else stays as it is. */
    static Intent asAddress(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction())) return intent;
        CharSequence text = null;
        try {
            text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        } catch (RuntimeException e) {
            // Another app can put something in there that can't be unpacked. That must not end this one.
        }
        // Without anything to read the page says so.
        String all = text == null || text.length() > MOST ? "" : text.toString();
        return new Intent(Intent.ACTION_VIEW, Uri.parse("svalo:text#" + Uri.encode(all)));
    }

    /** The process that draws the page died, mostly for want of memory. Only the page starts again: the app stays, and a rest goes on. */
    boolean again() {
        long now = SystemClock.elapsedRealtime();
        if (now - died < AGAIN_MS) {
            // Perhaps it is the new web part. The one before gets its chance.
            if (!Web.on() || !Web.parts(this).unsure()) return false;
            Web.parts(this).failed();
        }
        died = now;
        Log.w("Svalo", "the page is started again");
        return Safe.run("starting the page again", this::recreate);
    }
}
