package app.svalo;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** The list of taps: none lost, none twice. The plan comes from the page's own test, tests/lock-case.json. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, application = android.app.Application.class)
public class RoundTest {

    @Rule
    public final TemporaryFolder folder = new TemporaryFolder();

    private File file;
    private Round round;
    private long now = 1_000_000;

    static JSONObject shared() throws Exception {
        return new JSONObject(new String(Files.readAllBytes(new File("../../tests/lock-case.json").toPath()), StandardCharsets.UTF_8));
    }

    @Before
    public void start() throws Exception {
        file = new File(folder.getRoot(), "lock.json");
        round = new Round(file);
        assertTrue(round.show(shared().getString("plan")));
    }

    private boolean tap(String what, int by) throws Exception {
        now += 10_000;
        int at = round.at();
        return switch (what) {
            case "done" -> round.done("w", at, now);
            case "undo" -> round.undo("w", at - 1, now);
            case "left" -> round.left("w", round.asked(), by, now);
            case "weight" -> round.weight("w", at, by, now);
            default -> round.reps("w", at, by, now);
        };
    }

    private int count() throws Exception {
        return new JSONArray(round.taps()).length();
    }

    /** With the app started anew before every tap, as if Android had closed it each time. */
    @Test
    public void aWholeWorkoutGivesTheListThePageExpects() throws Exception {
        JSONArray play = shared().getJSONArray("play");
        for (int k = 0; k < play.length(); k++) {
            JSONArray tap = play.getJSONArray(k);
            round = new Round(file);
            assertTrue(tap + " at " + k, tap(tap.getString(0), tap.getInt(1)));
        }
        assertTrue(round.over());
        if (System.getenv("WRITE") != null) {
            JSONObject all = shared().put("taps", new JSONArray(round.taps()));
            Files.write(new File("../../tests/lock-case.json").toPath(), (all.toString(1) + "\n").getBytes(StandardCharsets.UTF_8));
        }
        JSONArray expected = shared().getJSONArray("taps");
        assertEquals(expected.toString(1), new JSONArray(round.taps()).toString(1));
    }

    @Test
    public void anOldButtonAndASecondTapDoNothing() throws Exception {
        assertTrue(round.done("w", 0, now));
        assertFalse("the same button", round.done("w", 0, now + 50));
        assertFalse("the finger was still there when the next set appeared", round.done("w", 1, now + 300));
        assertFalse("another workout", round.done("other", 1, now + 9000));
        assertTrue(round.done("w", 1, now + 9000));
        assertEquals(2, count());
    }

    @Test
    public void aPlanThatMissedATapIsRefusedUntilThePageHasHeardIt() throws Exception {
        tap("done", 0);
        String old = shared().getString("plan");
        assertFalse(round.show(old));
        assertEquals("the phone stays where it was", 1, round.at());
        long s = new JSONArray(round.taps()).getJSONObject(0).getLong("s");
        assertTrue(round.show(new JSONObject(old).put("heard", s).toString()));
        assertEquals("kept until the page has it on its disk", 1, count());
        round.taken(s);
        assertEquals(0, count());
    }

    @Test
    public void tapsOutliveTheEndOfTheWorkout() throws Exception {
        tap("done", 0);
        round.clear();
        round = new Round(file);
        assertFalse(round.visible());
        assertEquals(1, count());
    }

    /** The page skips every number up to the last it heard, so a phone that lost its file must not start at 1. */
    @Test
    public void numbersGrowAlsoAfterTheFileWasLost() throws Exception {
        tap("done", 0);
        long before = new JSONArray(round.taps()).getJSONObject(0).getLong("s");
        assertTrue(file.delete());
        round = new Round(file);
        assertTrue(round.show(new JSONObject(shared().getString("plan")).put("heard", before).toString()));
        now -= 60_000; // and the clock was put back
        tap("done", 0);
        assertTrue(new JSONArray(round.taps()).getJSONObject(0).getLong("s") > before);
    }

    /** Put back by an hour, 30 of 90 seconds into the rest. */
    @Test
    public void aRestNeverLastsLongerThanPlanned() throws Exception {
        long start = now;
        round.show(shared().getJSONObject("plan").put("rest", new JSONObject().put("from", start).put("until", start + 90_000)).toString());
        assertEquals(60_000, round.left(start + 30_000));
        assertEquals(90_000, round.left(start + 30_000 - 3_600_000));
        assertEquals(-1000, round.left(start + 91_000));
        round.show(shared().getJSONObject("plan").put("rest", JSONObject.NULL).toString());
        assertEquals(0, round.left(start));
    }

    @Test
    public void aDamagedFileIsAnEmptyOne() throws Exception {
        Files.write(file.toPath(), "{\"plan\":".getBytes(StandardCharsets.UTF_8));
        round = new Round(file);
        assertFalse(round.visible());
        assertTrue(round.show(shared().getString("plan")));
    }

    @Test
    public void whatIsShown() throws Exception {
        assertEquals("80 kg × 8", round.line());
        tap("weight", 1);
        tap("reps", -1);
        assertEquals("82.5 kg × 7", round.line());
        tap("done", 0);
        assertEquals("the later sets follow", "82.5 kg × 7", round.line());
        tap("undo", 0);
        assertEquals("82.5 kg × 7", round.line());
    }

    @Test
    public void aWeightThatIsNotKnownCannotBeTicked() throws Exception {
        JSONObject plan = new JSONObject(shared().getString("plan"));
        plan.getJSONArray("steps").getJSONObject(0).put("unknown", true).put("at", -1);
        round.show(plan.toString());
        assertFalse(tap("done", 0));
        assertEquals("?", round.weight());
        assertTrue(tap("weight", 1));
        assertTrue(tap("done", 0));
    }
}
