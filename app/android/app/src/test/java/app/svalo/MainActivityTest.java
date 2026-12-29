package app.svalo;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import java.time.Duration;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowSystemClock;

/** How the app opens by a link, and what happens when its page dies. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 26, 31, 33, 37 }, application = Application.class)
public class MainActivityTest {

    /** Without the page: there is no web view here. */
    public static class NoPage extends MainActivity {

        @Override
        protected void load() {}
    }

    private static final Uri LINK = Uri.parse(Official.address() + "/t#x");

    private static Intent link() {
        return new Intent(Intent.ACTION_VIEW, LINK, RuntimeEnvironment.getApplication(), NoPage.class);
    }

    @Test
    public void aLinkIsFollowedOnlyTheFirstTime() {
        assertEquals(LINK, Robolectric.buildActivity(NoPage.class, link()).create().get().getIntent().getData());
        // Android ended the app in the background and brings it back.
        assertNull(Robolectric.buildActivity(NoPage.class, link()).create(new Bundle()).get().getIntent().getData());
        Intent recent = link().addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY);
        assertNull(Robolectric.buildActivity(NoPage.class, recent).create().get().getIntent().getData());
    }

    @Test
    public void sharedTextComesAsAnAddress() {
        String text = "Push\nBench press 3x8 & 60 kg #1 %";
        Intent shared = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        Uri got = Robolectric.buildActivity(NoPage.class, new Intent(shared)).create().get().getIntent().getData();
        assertEquals("svalo", got.getScheme());
        assertEquals(text, Uri.decode(got.toString().substring("svalo:text#".length())));
        String long_ = new String(new char[MainActivity.MOST + 1]).replace('\0', 'a');
        assertEquals("svalo:text#", MainActivity.asAddress(shared.putExtra(Intent.EXTRA_TEXT, long_)).getDataString());
        assertEquals("svalo:text#", MainActivity.asAddress(new Intent(Intent.ACTION_SEND)).getDataString());
        assertEquals(LINK, MainActivity.asAddress(link()).getData());
        Intent broken = new Intent(Intent.ACTION_SEND) {
            @Override
            public CharSequence getCharSequenceExtra(String name) {
                throw new android.os.BadParcelableException("a class nobody here knows");
            }
        };
        assertEquals("svalo:text#", MainActivity.asAddress(broken).getDataString());
    }

    @Test
    public void aPageThatDiesStartsAgainButNotForEver() {
        MainActivity app = Robolectric.buildActivity(NoPage.class).create().get();
        ShadowSystemClock.advanceBy(Duration.ofMinutes(1));
        assertTrue(app.again());
        assertFalse("it dies at every start", app.again());
        ShadowSystemClock.advanceBy(Duration.ofMinutes(1));
        assertTrue(app.again());
    }
}
