package app.svalo;

import android.util.AtomicFile;
import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import java.util.function.LongSupplier;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Which web part the app starts with: the one inside the installed file (0), or a newer one that was fetched. A new one has to say that
 * it is up, otherwise the one before comes back. Nothing in here touches workouts, and the page can only say what Web.java lets it say.
 */
final class WebParts {

    static final String TAG = "WebPart";
    /** So many starts without "I am up" are one miss, and so many misses the end of a version. */
    private static final int STARTS = 2;
    private static final int MISSES = 2;
    /** So many starts in a row without a word from one that came up before. Somebody may close the app quickly, so it is one more. */
    private static final int SILENT = 3;
    /** After a miss it is left alone for this long. */
    static final long LATER_MS = 6 * 3_600_000L;
    /** A page that died during a workout cannot say that the workout is over. */
    static final long BUSY_MS = 6 * 3_600_000L;
    private static final int TRIES_A_DAY = 3;
    private static final long DAY_MS = 86_400_000L;
    private static final String LIST = "list.json";
    private static final String DRAFT = "draft";

    private final File root;
    private final AtomicFile file;
    private final String key;
    private final String id;
    private final String base;
    private final LongSupplier clock;

    /** The one that came up last, 0 = the one inside the app. */
    private int good;
    /** Its starts since it last said that it is up. */
    private int silent;
    /** Whole on the phone and waiting for its first start. */
    private int next;
    /** Being started, and nobody knows yet whether it comes up. */
    private int trying;
    private int starts;
    /** The highest that ever came up, and its list. An older one is never taken again. */
    private int top;
    private String topHash = "";
    /** Up to this one nothing starts by itself: the person went back to the one inside the app. */
    private int held;
    /** The one that missed, how often, and from when it may try again. */
    private int missed;
    private int misses;
    private long notBefore;
    /** The highest that is never started again. */
    private int bad;
    /** Until when a workout is open. */
    private long busy;
    /** The person switched looking for newer versions off. */
    private boolean quiet;
    /** When the server last answered. */
    private long heard;
    /** A list whose files did not fit, and when that was. */
    private String unfit = "";
    private int unfitTimes;
    private long unfitAt;
    /** The one to tell the person about, once. */
    private int told;
    /** What this start began with. */
    private int now;

    WebParts(File root, String key, String id, String base, LongSupplier clock) {
        this.root = root;
        this.file = new AtomicFile(new File(root, "state.json"));
        this.key = key;
        this.id = id;
        this.base = base;
        this.clock = clock;
        wipe(new File(root, DRAFT)); // of an app that was ended while files arrived
        read();
    }

    /** Called at every start of the page. Null: the web part inside the app. workout: the phone itself knows of one. */
    synchronized File begin(boolean workout) {
        if (trying > 0 && starts >= STARTS) miss();
        if (trying == 0 && good > 0 && silent >= SILENT) fallen();
        boolean free = !workout && busy < clock.getAsLong();
        if (trying == 0 && next > 0 && next > held && free && (next != missed || notBefore <= clock.getAsLong())) {
            trying = next;
            starts = 0;
        }
        if (trying > 0) {
            if (whole(trying, true)) {
                starts++;
                now = trying;
                save();
                return folder(trying);
            }
            Log.w(TAG, trying + " is damaged");
            remove(trying);
            next = trying = 0;
        }
        if (good > 0 && !whole(good, true)) {
            Log.w(TAG, good + " is damaged, the one inside the app starts");
            remove(good);
            good = 0;
        }
        now = good;
        silent = good > 0 ? silent + 1 : 0;
        save();
        if (good == 0 && next == 0) clear(0);
        return good > 0 ? folder(good) : null;
    }

    /** Is there one whose first start nobody has confirmed yet? */
    synchronized boolean unsure() {
        return trying > 0 && now == trying;
    }

    /** The page stands and the records are read. */
    synchronized void up() {
        if (now == good && silent > 0) {
            silent = 0;
            save();
        }
        if (!unsure()) return;
        int before = good;
        good = trying;
        top = good;
        WebList list = kept(good);
        topHash = list == null ? "" : list.hash;
        if (next == trying) next = 0;
        trying = starts = silent = missed = misses = 0;
        save();
        clear(before);
    }

    /** The new one did not come up. The next start begins with the one before. */
    synchronized void failed() {
        if (!unsure()) return;
        miss();
        save();
    }

    /** It came up once and does so no more, perhaps because of what was logged since. No repair could start while a workout is open, so the one inside the app does. */
    private void fallen() {
        trying = good;
        good = silent = 0;
        if (next == 0) next = trying;
        miss();
    }

    private void miss() {
        int which = trying;
        trying = starts = 0;
        told = which;
        misses = missed == which ? misses + 1 : 1;
        missed = which;
        notBefore = clock.getAsLong() + LATER_MS;
        if (misses < MISSES) return;
        Log.w(TAG, which + " does not start here and is not tried again");
        bad = Math.max(bad, which);
        if (next == which) next = 0;
        remove(which);
    }

    /** The large files take too long at a start, so they are looked at afterwards. */
    void check() {
        int which;
        synchronized (this) {
            which = now;
        }
        if (which == 0 || whole(which, false)) return;
        synchronized (this) {
            Log.w(TAG, which + " is damaged, the next start begins with the one inside the app");
            // The page that runs keeps its other files. The next start clears them away.
            if (good == which) good = 0;
            if (next == which) next = 0;
            save();
        }
    }

    /** The person wants it now. False: there is none, or a workout is open. */
    synchronized boolean wanted(boolean workout) {
        if (next == 0 || workout || busy >= clock.getAsLong()) return false;
        held = 0;
        notBefore = 0;
        save();
        return true;
    }

    /** Back to the web part inside the app, until there is a higher number. */
    synchronized void back() {
        held = Math.max(Math.max(good, top), next);
        silent = good = trying = next = 0;
        save();
        clear(0);
    }

    synchronized void busy(boolean on) {
        long until = on ? clock.getAsLong() + BUSY_MS : 0;
        if (on == busy > clock.getAsLong() && until - busy < BUSY_MS / 2) return;
        busy = until;
        save();
    }

    synchronized void quiet(boolean on) {
        if (on == quiet) return;
        quiet = on;
        save();
    }

    /** asked: by the person, not by the app itself. */
    synchronized boolean mayLook(boolean asked) {
        return asked || !quiet;
    }

    // ---- What was fetched

    synchronized void heard() {
        heard = clock.getAsLong();
        save();
    }

    /** Is this one worth fetching? */
    synchronized boolean wants(WebList list) {
        if (list.sub <= bad || list.sub <= next || list.sub == trying) return false;
        if (unfit.equals(list.hash) && unfitTimes >= TRIES_A_DAY && Math.abs(clock.getAsLong() - unfitAt) < DAY_MS) return false;
        if (list.sub > Math.max(top, held)) return true;
        // Damaged here: the same one may come again, but nothing else under its number.
        return list.sub == top && good != top && held < top && list.hash.equals(topHash);
    }

    synchronized void unfit(WebList list) {
        boolean again = unfit.equals(list.hash) && Math.abs(clock.getAsLong() - unfitAt) < DAY_MS;
        unfit = list.hash;
        unfitTimes = again ? unfitTimes + 1 : 1;
        if (!again) unfitAt = clock.getAsLong();
        save();
    }

    /** An empty folder to put the files into. */
    File draft() throws IOException {
        File f = new File(root, DRAFT);
        wipe(f);
        if (!new File(f, "icons").mkdirs()) throw new IOException("no folder");
        return f;
    }

    /** The draft is whole: from now on it is one of the web parts. */
    void add(WebList list, File draft) throws IOException {
        try (FileOutputStream out = new FileOutputStream(new File(draft, LIST))) {
            out.write(list.text.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        }
        synchronized (this) {
            File to = folder(list.sub);
            wipe(to);
            if (!draft.renameTo(to)) throw new IOException("the folder got no name");
            int before = next;
            next = list.sub;
            save();
            if (before > 0 && before != trying && before != good) remove(before);
        }
    }

    /** A file of the web part that runs now, or null. */
    synchronized File here(String name) {
        File f = now > 0 ? new File(folder(now), name) : null;
        return f != null && f.isFile() ? f : null;
    }

    /** What the page may know. */
    synchronized JSONObject says() throws JSONException {
        return new JSONObject()
            .put("base", base)
            .put("now", now)
            .put("next", next > held ? next : 0)
            .put("heard", heard)
            .put("failed", told);
    }

    synchronized void told() {
        told = 0;
        save();
    }

    // ---- Folders

    private File folder(int sub) {
        return new File(root, base + "-" + sub);
    }

    private WebList kept(int sub) {
        try (FileInputStream in = new FileInputStream(new File(folder(sub), LIST))) {
            WebList list = WebList.read(new String(all(in, WebList.MOST_LIST), StandardCharsets.UTF_8), key, id, base);
            return list.sub == sub ? list : null;
        } catch (IOException | WebList.Wrong e) {
            return null;
        }
    }

    /** Everything as in the signed list? The page can write into this folder, so its word counts for nothing. quick: hashes only of what runs, sizes of the rest. */
    private boolean whole(int sub, boolean quick) {
        WebList list = kept(sub);
        if (list == null || count(folder(sub)) != list.files.size() + 1) return false;
        for (Map.Entry<String, WebList.Entry> e : list.files.entrySet()) {
            File f = new File(folder(sub), e.getKey());
            if (f.length() != e.getValue().size) return false;
            if (quick && !e.getKey().matches(".*\\.(html|js|css)")) continue;
            try (FileInputStream in = new FileInputStream(f)) {
                if (!copy(in, null, e.getValue().size).equals(e.getValue().sha256)) return false;
            } catch (IOException x) {
                return false;
            }
        }
        return true;
    }

    /** The list itself lies there too. A file that nobody signed must not be served either. */
    private static int count(File f) {
        File[] in = f.listFiles();
        if (in == null) return 1;
        int n = 0;
        for (File o : in) n += count(o);
        return n;
    }

    /** Only what may still be needed stays: what runs, what is good, what waits, and before. */
    private void clear(int before) {
        File[] all = root.listFiles(File::isDirectory);
        if (all == null) return;
        for (File f : all) {
            boolean needed = f.getName().equals(DRAFT); // files may be arriving
            for (int sub : new int[] { now, good, next, trying, before }) needed |= sub > 0 && f.equals(folder(sub));
            if (!needed) wipe(f);
        }
    }

    private void remove(int sub) {
        wipe(folder(sub));
    }

    static void wipe(File f) {
        File[] in = f.listFiles();
        if (in != null) for (File o : in) wipe(o);
        if (f.exists() && !f.delete()) Log.w(TAG, "still there: " + f);
    }

    /** The hash of what was copied. to: null only to look. It stops when there is more than there should be. */
    static String copy(InputStream from, OutputStream to, long most) throws IOException {
        MessageDigest hash = WebList.sha256();
        byte[] some = new byte[1 << 16];
        long size = 0;
        for (int n = from.read(some); n >= 0; n = from.read(some)) {
            size += n;
            if (size > most) throw new IOException("more than it says");
            hash.update(some, 0, n);
            if (to != null) to.write(some, 0, n);
        }
        return WebList.hex(hash.digest());
    }

    static byte[] all(InputStream in, int most) throws IOException {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        copy(in, out, most);
        return out.toByteArray();
    }

    // ---- What is remembered

    private void read() {
        try {
            JSONObject o = new JSONObject(new String(file.readFully(), StandardCharsets.UTF_8));
            // Another file was installed: its own web part is the newest, and the numbers begin again.
            if (!base.equals(o.getString("base"))) {
                clear(0);
                return;
            }
            good = o.optInt("good");
            silent = o.optInt("silent");
            next = o.optInt("next");
            trying = o.optInt("trying");
            starts = o.optInt("starts");
            top = o.optInt("top");
            topHash = o.optString("topHash");
            held = o.optInt("held");
            missed = o.optInt("missed");
            misses = o.optInt("misses");
            notBefore = o.optLong("notBefore");
            bad = o.optInt("bad");
            busy = o.optLong("busy");
            quiet = o.optBoolean("quiet");
            heard = o.optLong("heard");
            unfit = o.optString("unfit");
            unfitTimes = o.optInt("unfitTimes");
            unfitAt = o.optLong("unfitAt");
            told = o.optInt("told");
            // A clock that was put back must not hold anything up for years.
            if (busy > clock.getAsLong() + BUSY_MS) busy = 0;
            if (notBefore > clock.getAsLong() + LATER_MS) notBefore = 0;
        } catch (IOException | JSONException e) {
            good = next = trying = 0; // never written, or damaged: the one inside the app is always there
        }
    }

    private void save() {
        FileOutputStream out = null;
        try {
            byte[] o = new JSONObject()
                .put("base", base)
                .put("good", good)
                .put("silent", silent)
                .put("next", next)
                .put("trying", trying)
                .put("starts", starts)
                .put("top", top)
                .put("topHash", topHash)
                .put("held", held)
                .put("missed", missed)
                .put("misses", misses)
                .put("notBefore", notBefore)
                .put("bad", bad)
                .put("busy", busy)
                .put("quiet", quiet)
                .put("heard", heard)
                .put("unfit", unfit)
                .put("unfitTimes", unfitTimes)
                .put("unfitAt", unfitAt)
                .put("told", told)
                .toString()
                .getBytes(StandardCharsets.UTF_8);
            root.mkdirs();
            out = file.startWrite();
            out.write(o);
            file.finishWrite(out);
        } catch (IOException | JSONException e) {
            if (out != null) file.failWrite(out);
            Log.w(TAG, "not remembered", e);
        }
    }
}
