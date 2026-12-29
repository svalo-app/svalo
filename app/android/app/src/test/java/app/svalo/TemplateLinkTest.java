package app.svalo;

import static org.junit.Assert.assertEquals;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

/** Which addresses open the app: templates sent by link and nothing else. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 26, 36 })
public class TemplateLinkTest {

    private static final String HERE = Official.address();

    private static boolean opens(String address) {
        Context c = RuntimeEnvironment.getApplication();
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(address)).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(c.getPackageName());
        return !c.getPackageManager().queryIntentActivities(i, 0).isEmpty();
    }

    @Test
    public void templates() {
        for (String a : new String[] { HERE + "/t#1abc", HERE + "/t", "svalo:t#1abc" }) assertEquals(a, true, opens(a));
    }

    @Test
    public void nothingElse() {
        for (String a : new String[] {
            HERE,
            HERE + "/",
            HERE + "/#join=abc",
            HERE + "/#coach=abc",
            HERE + "/tea",
            HERE + "/t/x",
            HERE + "/oauth/start",
            HERE + "/svalo.apk",
            HERE.replace("https:", "http:") + "/t#1abc",
            "https://gym.example/t#1abc",
        }) assertEquals(a, false, opens(a));
    }
}
