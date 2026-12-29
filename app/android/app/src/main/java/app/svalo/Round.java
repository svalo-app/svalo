package app.svalo;

import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Where the workout is while the page sleeps: the plan the page worked out (LockPlan in src/workout/lock.ts), and the taps it has not saved yet.
 * All rules about training are in the page. Here a tap only goes one step on in that plan and is written down.
 * The page's calls come on another thread than the drawing: whoever asks more than one thing holds the lock of the Round meanwhile.
 * Position and taps are one file, written as a whole before anything is shown, so that a phone that dies has both or none.
 */
final class Round {

    /** A second tap this soon after Done is the same finger, not the next set. */
    static final long TWICE_MS = 1500;

    private final AtomicFile file;
    private JSONObject plan;
    private JSONArray log = new JSONArray();
    private long seq = 0;
    private long doneAt = 0;
    /** The workout whose notification was swiped away. */
    private String hidden = "";

    Round(File at) {
        file = new AtomicFile(at);
        try {
            JSONObject o = new JSONObject(new String(file.readFully(), StandardCharsets.UTF_8));
            plan = o.optJSONObject("plan");
            log = o.getJSONArray("log");
            seq = o.getLong("seq");
            doneAt = o.optLong("doneAt");
            hidden = o.optString("hidden");
        } catch (IOException | JSONException e) {
            // Nothing there yet.
        }
    }

    // ---- the page

    /** False when there are taps this plan does not know of. The page has to hear them first. */
    synchronized boolean show(String text) throws JSONException, IOException {
        JSONObject next = new JSONObject(text);
        long heard = next.getLong("heard");
        for (int k = 0; k < log.length(); k++) if (log.getJSONObject(k).getLong("s") > heard) return false;
        plan = next;
        seq = Math.max(seq, heard);
        save();
        return true;
    }

    synchronized String taps() {
        return log.toString();
    }

    synchronized void taken(long upTo) throws JSONException, IOException {
        JSONArray rest = new JSONArray();
        for (int k = 0; k < log.length(); k++) if (log.getJSONObject(k).getLong("s") > upTo) rest.put(log.get(k));
        log = rest;
        save();
    }

    /** The workout is over. Taps nobody has saved stay. */
    synchronized void clear() throws JSONException, IOException {
        if (plan == null && log.length() == 0) {
            file.delete();
            return;
        }
        plan = null;
        save();
    }

    synchronized void hide() throws JSONException, IOException {
        if (plan == null) return;
        hidden = plan.getString("workout");
        save();
    }

    synchronized boolean visible() {
        return plan != null && !hidden.equals(plan.optString("workout"));
    }

    // ---- the taps; each says for which workout and step its button was made, so that an old button does nothing

    synchronized boolean done(String workout, int step, long now) throws JSONException, IOException {
        if (!now(workout, step) || !ready() || asked() >= 0 || Math.abs(now - doneAt) < TWICE_MS) return false;
        JSONObject s = step(step);
        plan.put("at", step + 1);
        plan.put("ask", s.getString("ask").isEmpty() ? -1 : step);
        long rest = s.getLong("rest") * 1000;
        plan.put("rest", rest > 0 ? new JSONObject().put("from", now).put("until", now + rest) : JSONObject.NULL);
        doneAt = now;
        write("done", s, now, true);
        return true;
    }

    /** by: 1 or -1, along the weights the gym has. */
    synchronized boolean weight(String workout, int step, int by, long now) throws JSONException, IOException {
        if (!now(workout, step)) return false;
        JSONObject s = step(step);
        int list = s.optInt("list", -1);
        int was = s.optInt("at", -1);
        int to = was + by;
        if (list < 0 || to < 0 || to >= weights(list).length()) return false;
        Object old = kg(s);
        // As in the app: later sets of this exercise that had the same weight follow, drop sets do not.
        for (int k = step; k < steps().length(); k++) {
            JSONObject o = step(k);
            boolean same = o.getString("item").equals(s.getString("item")) && o.getInt("k") > s.getInt("k");
            if (k == step || (same && !o.optBoolean("drop") && o.optInt("list", -1) >= 0 && old.equals(kg(o)))) {
                o.put("list", list);
                o.put("at", to);
            }
        }
        write("change", s, now, true);
        return true;
    }

    synchronized boolean reps(String workout, int step, int by, long now) throws JSONException, IOException {
        if (!now(workout, step) || !step(step).has("n")) return false;
        JSONObject s = step(step);
        int n = Math.max(1, s.getInt("n") + by * s.optInt("jump", 1));
        if (n == s.getInt("n")) return false;
        int was = s.getInt("n");
        // As in the app and as with the weight.
        for (int k = step; k < steps().length(); k++) {
            JSONObject o = step(k);
            boolean same = o.getString("item").equals(s.getString("item")) && o.getInt("k") > s.getInt("k");
            if (k == step || (same && !o.optBoolean("drop") && o.optInt("n", -1) == was)) o.put("n", n);
        }
        write("change", s, now, true);
        return true;
    }

    /** left: reps that were still possible, -1 = skipped. */
    synchronized boolean left(String workout, int step, int left, long now) throws JSONException, IOException {
        if (!in(workout) || asked() != step) return false;
        plan.put("ask", -1);
        JSONObject tap = write("left", step(step), now, false);
        if (left >= 0) tap.put("rir", left);
        save();
        return true;
    }

    synchronized boolean undo(String workout, int step, long now) throws JSONException, IOException {
        if (!in(workout) || step < 0 || step != at() - 1) return false;
        plan.put("at", step);
        plan.put("ask", -1);
        plan.put("rest", JSONObject.NULL);
        doneAt = 0;
        write("undo", step(step), now, true);
        return true;
    }

    private JSONObject write(String what, JSONObject s, long now, boolean save) throws JSONException, IOException {
        JSONObject last = log.length() == 0 ? null : log.getJSONObject(log.length() - 1);
        // Ten taps on plus are one change.
        if (what.equals("change") && last != null && last.getString("what").equals(what) && last.getString("item").equals(s.getString("item"))
            && last.getInt("k") == s.getInt("k") && last.getString("workout").equals(plan.getString("workout"))) log.remove(log.length() - 1);
        // Grows also when this file was lost: the page counts nothing twice, and must not take a new tap for an old one.
        seq = Math.max(seq + 1, now);
        JSONObject tap = new JSONObject().put("s", seq).put("workout", plan.getString("workout")).put("what", what)
            .put("item", s.getString("item")).put("k", s.getInt("k")).put("ex", s.getString("ex")).put("at", now);
        if (what.equals("done") || what.equals("change")) {
            if (!JSONObject.NULL.equals(kg(s))) tap.put("kg", kg(s));
            if (s.has("n")) tap.put("n", s.getInt("n"));
        }
        log.put(tap);
        if (save) save();
        return tap;
    }

    private void save() throws JSONException, IOException {
        String text = new JSONObject().put("plan", plan == null ? JSONObject.NULL : plan).put("log", log).put("seq", seq).put("doneAt", doneAt)
            .put("hidden", hidden).toString();
        FileOutputStream out = file.startWrite();
        try {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            file.finishWrite(out); // on the disk, not only on its way there
        } catch (IOException e) {
            file.failWrite(out);
            throw e;
        }
    }

    // ---- what is shown

    synchronized String workout() {
        return plan == null ? "" : plan.optString("workout");
    }

    private boolean in(String workout) {
        return plan != null && workout().equals(workout);
    }

    private boolean now(String workout, int step) {
        return in(workout) && step == at() && step < steps().length();
    }

    synchronized int at() {
        return plan.optInt("at");
    }

    synchronized int asked() {
        return plan.optInt("ask", -1);
    }

    synchronized boolean over() {
        return at() >= steps().length();
    }

    private JSONArray steps() {
        return plan.optJSONArray("steps");
    }

    private JSONArray weights(int list) {
        return plan.optJSONArray("lists").optJSONArray(list);
    }

    synchronized JSONObject step(int k) {
        return steps().optJSONObject(k);
    }

    synchronized String word(String key) {
        return plan.optJSONObject("words").optString(key);
    }

    synchronized boolean sound() {
        return plan.optBoolean("sound");
    }

    /** When the rest ends, 0 = no rest. */
    synchronized long until() {
        JSONObject rest = plan.optJSONObject("rest");
        return rest == null ? 0 : rest.optLong("until");
    }

    /** ms until the rest ends, 0 or less when it is over. Never longer than planned: somebody may have put the phone's clock back meanwhile. */
    synchronized long left(long now) {
        JSONObject rest = plan.optJSONObject("rest");
        return rest == null ? 0 : Math.min(until() - now, until() - rest.optLong("from"));
    }

    private JSONArray chosen(JSONObject s) {
        int list = s.optInt("list", -1);
        int at = s.optInt("at", -1);
        return list < 0 || at < 0 ? null : weights(list).optJSONArray(at);
    }

    private Object kg(JSONObject s) {
        JSONArray w = chosen(s);
        return w == null ? JSONObject.NULL : w.opt(0);
    }

    /** False while the weight of this set is not known: then there is nothing to tick yet. */
    synchronized boolean ready() {
        JSONObject s = step(at());
        return s != null && (!s.optBoolean("unknown") || chosen(s) != null);
    }

    /** The number shown big, "" when this set has no weight. */
    synchronized String weight() {
        JSONObject s = step(at());
        if (s.optInt("list", -1) < 0) return "";
        JSONArray w = chosen(s);
        return w == null ? "?" : w.optString(1);
    }

    /** "80 kg × 8", or "8 reps" when only those matter, or which set it is when no numbers may be shown. */
    synchronized String line() {
        JSONObject s = step(at());
        if (!s.has("n")) return s.optString("sub");
        JSONArray w = chosen(s);
        String reps = String.valueOf(s.optInt("n"));
        if (s.optInt("list", -1) >= 0 && w == null) return word("weight");
        return w == null || w.optString(2).isEmpty() ? reps + " " + s.optString("word") : w.optString(2) + " × " + reps;
    }
}
