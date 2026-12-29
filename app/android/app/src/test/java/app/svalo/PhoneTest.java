package app.svalo;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** A copied spare key must not show up on the screen by itself. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 26, 31, 33, 37 }, application = Application.class)
public class PhoneTest {

    @Test
    public void aSecretIsCopiedWholeAndMarked() {
        assertEquals(ClipDescription.EXTRA_IS_SENSITIVE, Phone.SENSITIVE);
        ClipboardManager all = (ClipboardManager) RuntimeEnvironment.getApplication().getSystemService(Context.CLIPBOARD_SERVICE);
        all.setPrimaryClip(Phone.secret("ABCD-1234"));
        ClipData now = all.getPrimaryClip();
        assertEquals("ABCD-1234", now.getItemAt(0).getText().toString());
        assertTrue(now.getDescription().getExtras().getBoolean(Phone.SENSITIVE));
    }
}
