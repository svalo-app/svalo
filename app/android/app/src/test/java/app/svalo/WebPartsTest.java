package app.svalo;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.GZIPOutputStream;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** The web part that updates itself: what is taken, what starts, and what comes back when it does not. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = { 26, 33, 37 }, application = Application.class)
public class WebPartsTest {

    private static final String ID = "app.svalo";
    private static final String BASE = "1.2.18";
    private static final long ROOM = 1L << 40;

    @Rule
    public TemporaryFolder folder = new TemporaryFolder();

    private KeyPair pair;
    private String key;
    private long now = 1_000_000_000_000L;
    private WebParts parts;
    /** What the server has, by path. */
    private final Map<String, byte[]> server = new LinkedHashMap<>();
    /** What is inside the installed app. */
    private final Map<String, byte[]> inside = new LinkedHashMap<>();
    private final List<String> asked = new ArrayList<>();

    @Before
    public void begin() throws Exception {
        pair = pair();
        key = Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        inside.put("index.html", text("inside"));
        inside.put("body-1.bin", new byte[5000]);
        restart();
    }

    private static KeyPair pair() throws Exception {
        KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
        g.initialize(new ECGenParameterSpec("secp256r1"));
        return g.generateKeyPair();
    }

    private static byte[] text(String s) {
        return s.getBytes(StandardCharsets.UTF_8);
    }

    /** The app is ended and started anew. */
    private void restart() {
        parts = new WebParts(new File(folder.getRoot(), "web"), key, ID, BASE, () -> now);
    }

    private static byte[] zip(byte[] data) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (GZIPOutputStream z = new GZIPOutputStream(out)) {
            z.write(data);
        }
        return out.toByteArray();
    }

    private static String sha(byte[] data) {
        return WebList.hex(WebList.sha256().digest(data));
    }

    private Map<String, byte[]> files(int sub) {
        Map<String, byte[]> f = new LinkedHashMap<>();
        f.put("index.html", text("page " + sub));
        f.put("app-" + sub + ".js", text("script " + sub));
        f.put("icons/icon.png", text("icon"));
        f.put("body-1.bin", new byte[5000]);
        return f;
    }

    private JSONObject list(int sub, Map<String, byte[]> files) throws Exception {
        JSONArray all = new JSONArray();
        for (Map.Entry<String, byte[]> f : files.entrySet()) {
            byte[] packed = zip(f.getValue());
            server.put("/web/files/" + sha(f.getValue()) + ".gz", packed);
            all.put(
                new JSONObject()
                    .put("name", f.getKey())
                    .put("sha256", sha(f.getValue()))
                    .put("size", f.getValue().length)
                    .put("packed", packed.length)
            );
        }
        return new JSONObject().put("format", 1).put("id", ID).put("base", BASE).put("sub", sub).put("build", 50 + sub).put("files", all);
    }

    private String sign(String list, KeyPair by, String about) throws Exception {
        Signature s = Signature.getInstance("SHA256withECDSA");
        s.initSign(by.getPrivate());
        s.update(text(about));
        s.update(text(list));
        Base64.Encoder e = Base64.getEncoder();
        return new JSONObject().put("m", e.encodeToString(text(list))).put("s", e.encodeToString(s.sign())).toString();
    }

    private void online(JSONObject list) throws Exception {
        server.put("/web/1.2.18.json", text(sign(list.toString(), pair, "svalo-web 1\n")));
    }

    private void online(int sub) throws Exception {
        online(list(sub, files(sub)));
    }

    private WebFetch.Found look(boolean free) throws IOException {
        WebFetch.Source from = what -> {
            asked.add(what);
            if (!server.containsKey(what)) throw new WebFetch.Offline("404");
            return new ByteArrayInputStream(server.get(what));
        };
        WebFetch.Source app = name -> {
            if (!inside.containsKey(name)) throw new FileNotFoundException(name);
            return new ByteArrayInputStream(inside.get(name));
        };
        return new WebFetch(parts, from, app, key, ID, BASE).look(free, ROOM);
    }

    private WebFetch.Found look() throws IOException {
        return look(false);
    }

    /** What the page would show, null for the one inside the app. */
    private String shown() throws IOException {
        return content(parts.begin(false));
    }

    private static String content(File f) throws IOException {
        return f == null ? null : new String(Files.readAllBytes(new File(f, "index.html").toPath()), StandardCharsets.UTF_8);
    }

    private void install(int sub) throws Exception {
        online(sub);
        assertEquals(WebFetch.Found.READY, look());
        assertEquals("page " + sub, shown());
        parts.up();
    }

    private String[] folders() {
        String[] all = new File(folder.getRoot(), "web").list((d, n) -> n.startsWith(BASE));
        java.util.Arrays.sort(all);
        return all;
    }

    @Test
    public void aNewOneIsFetchedAndStartsTheNextTime() throws Exception {
        assertNull(shown());
        online(1);
        assertEquals(WebFetch.Found.READY, look());
        assertFalse("the body is inside the app already", asked.contains("/web/files/" + sha(new byte[5000]) + ".gz"));
        assertEquals("page 1", shown());
        assertTrue(parts.unsure());
        parts.up();
        assertFalse(parts.unsure());
        restart();
        assertEquals("page 1", shown());
        assertEquals("nothing newer", WebFetch.Found.NOTHING, look());
        install(2);
        asked.clear();
        install(10);
        assertEquals("only what changed", 3, asked.size());
        assertEquals("the one before stays, older ones go", "[1.2.18-10, 1.2.18-2]", java.util.Arrays.toString(folders()));
    }

    @Test
    public void nothingStartsDuringAWorkout() throws Exception {
        online(1);
        look();
        assertNull("the phone knows of one", parts.begin(true));
        parts.busy(true);
        restart();
        assertNull(shown());
        assertFalse(parts.wanted(false));
        now += 3_600_000;
        parts.busy(true);
        parts.busy(false);
        assertTrue(parts.wanted(false));
        assertFalse(parts.wanted(true));
        assertEquals("page 1", shown());
    }

    @Test
    public void aPageThatDiedInAWorkoutDoesNotHoldARepairBackForEver() throws Exception {
        online(1);
        look();
        parts.busy(true);
        now += WebParts.BUSY_MS + 1;
        restart();
        assertEquals("page 1", shown());
    }

    @Test
    public void switchedOffItLooksOnlyWhenAskedAlsoAfterANewStart() throws Exception {
        assertTrue(parts.mayLook(false));
        parts.quiet(true);
        restart();
        assertFalse(parts.mayLook(false));
        assertTrue(parts.mayLook(true));
        parts.quiet(false);
        restart();
        assertTrue(parts.mayLook(false));
    }

    @Test
    public void whatIsHereAlreadyStartsAlsoWhenSwitchedOff() throws Exception {
        online(1);
        look();
        parts.quiet(true);
        restart();
        assertEquals("page 1", shown());
    }

    @Test
    public void oneThatNeverComesUpIsGivenUp() throws Exception {
        install(1);
        online(2);
        look();
        for (int miss = 1; miss <= 2; miss++) {
            for (int k = 0; k < 2; k++) {
                restart();
                assertEquals("page 2", shown());
            }
            restart();
            assertEquals("after two starts the one before", "page 1", shown());
            assertEquals(2, parts.says().getInt("failed"));
            parts.up();
            restart();
            assertEquals("page 1", shown());
            parts.up();
            now += WebParts.LATER_MS + 1;
        }
        restart();
        assertEquals("page 1", shown());
        assertEquals("not again", WebFetch.Found.NOTHING, look());
        install(3);
    }

    @Test
    public void twentySecondsWithoutAWord() throws Exception {
        online(1);
        look();
        assertEquals("page 1", shown());
        parts.failed();
        assertNull(shown());
        parts.failed(); // says nothing about the one inside the app
        assertNull(shown());
        now += WebParts.LATER_MS + 1;
        assertEquals("once more, later", "page 1", shown());
        parts.up();
        assertEquals("page 1", shown());
    }

    /** It came up once, but not with what the person did since, a workout that is open for example. */
    @Test
    public void oneThatNoLongerComesUpGivesWay() throws Exception {
        install(1);
        for (int k = 0; k < 3; k++) {
            restart();
            assertEquals("page 1", content(parts.begin(true)));
        }
        restart();
        assertNull("also during a workout", parts.begin(true));
        assertEquals(1, parts.says().getInt("failed"));
        parts.up();
        online(2);
        assertEquals(WebFetch.Found.READY, look());
        assertNull(parts.begin(true));
        assertEquals("the repair does not wait for the one that missed", "page 2", shown());
        parts.up();
        restart();
        assertEquals("page 2", shown());
    }

    @Test
    public void oneThatComesUpNowAndThenStays() throws Exception {
        install(1);
        for (int k = 0; k < 9; k++) {
            restart();
            assertEquals("page 1", shown());
            if (k % 3 == 2) parts.up();
        }
        for (int k = 0; k < 3; k++) shown();
        assertNull(shown());
        now += WebParts.LATER_MS + 1;
        assertEquals("once more, later", "page 1", shown());
        parts.up();
        restart();
        assertEquals("page 1", shown());
    }

    @Test
    public void aRepairDoesNotWaitForTheOneThatMissed() throws Exception {
        install(1);
        online(2);
        look();
        assertEquals("page 2", shown());
        online(3);
        assertEquals("fetched while 2 does not come up", WebFetch.Found.READY, look());
        parts.failed();
        assertEquals("page 3", shown());
    }

    /** The app was left and opened again while files arrive. */
    @Test
    public void aStartLeavesWhatIsBeingFetched() throws Exception {
        assertNull(shown());
        File draft = parts.draft();
        File half = new File(draft, "index.html");
        Files.write(half.toPath(), text("ha"));
        assertNull(shown());
        assertTrue(half.exists());
        restart();
        assertFalse("of an app that was ended", half.exists());
    }

    /** Any order of looking, starting, closing, workouts and damage: there is always a whole page, and a good one is found again. */
    @Test
    public void anyOrder() throws Exception {
        for (int seed = 0; seed < 60; seed++) {
            WebParts.wipe(new File(folder.getRoot(), "web"));
            server.clear();
            restart();
            java.util.Random r = new java.util.Random(seed);
            boolean[] bad = new boolean[40];
            int sub = 0;
            StringBuilder did = new StringBuilder("seed " + seed);
            for (int k = 0; k < 60; k++) {
                int what = r.nextInt(12);
                did.append(' ').append(what);
                File web = new File(folder.getRoot(), "web");
                web.mkdirs();
                if (what == 0 && sub < 30) {
                    bad[++sub] = r.nextInt(3) == 0;
                    online(sub);
                } else if (what <= 2) {
                    try {
                        look(r.nextBoolean());
                    } catch (IOException e) {
                        // nothing fetched
                    }
                } else if (what == 3) restart();
                else if (what == 4) now += (long) (r.nextDouble() * 8 * 3_600_000L);
                else if (what == 5) parts.busy(r.nextBoolean());
                else if (what == 6) parts.wanted(r.nextInt(4) == 0);
                else if (what == 7 && r.nextInt(6) == 0) parts.back();
                else if (what == 8 && r.nextInt(3) == 0) {
                    String[] all = web.list((d, n) -> n.startsWith(BASE));
                    if (all != null && all.length > 0) {
                        File f = new File(web, all[r.nextInt(all.length)]);
                        if (r.nextBoolean()) WebParts.wipe(new File(f, "index.html"));
                        else Files.write(new File(f, "body-1.bin").toPath(), text("x"));
                    }
                } else if (what == 9 && r.nextInt(8) == 0) Files.write(new File(web, "state.json").toPath(), text("{\"base\":\"0.2"));
                else if (what == 10 && sub > 0 && r.nextInt(4) == 0) bad[1 + r.nextInt(sub)] = true;
                else {
                    String page = content(parts.begin(r.nextInt(3) == 0));
                    int n = page == null ? 0 : Integer.parseInt(page.substring(5));
                    assertTrue(did.toString(), n <= sub);
                    if (!bad[n] && r.nextInt(5) > 0) parts.up();
                    else if (r.nextBoolean()) parts.failed();
                    if (r.nextInt(3) == 0) parts.check();
                }
            }
            // From here on the phone is left alone: a repair is out, and even with a workout open there is soon a page that works.
            bad[++sub] = false;
            online(sub);
            boolean stands = false;
            for (int k = 0; k < 12 && !stands; k++) {
                restart();
                String page = content(parts.begin(true));
                int n = page == null ? 0 : Integer.parseInt(page.substring(5));
                stands = !bad[n];
            }
            assertTrue("a page that works, " + did, stands);
            parts.busy(false);
            now += 2 * 86_400_000L;
            for (int k = 0; k < 6; k++) {
                restart();
                String page = shown();
                int n = page == null ? 0 : Integer.parseInt(page.substring(5));
                if (!bad[n]) parts.up();
                try {
                    look(true);
                } catch (IOException e) {
                    // the next one
                }
            }
            assertEquals("the repair, " + did, "page " + sub, shown());
        }
    }

    @Test
    public void whatThePageWritesIntoTheFolderIsNeverRun() throws Exception {
        for (String name : new String[] { "app-1.js", "index.html", "list.json" }) {
            folder.delete();
            folder.create();
            restart();
            install(1);
            File f = new File(folder.getRoot(), "web/1.2.18-1/" + name);
            byte[] b = Files.readAllBytes(f.toPath());
            b[b.length / 2] ^= 1; // the same size
            Files.write(f.toPath(), b);
            restart();
            assertNull(name, shown());
            assertEquals("the same one may come again", WebFetch.Found.READY, look());
            assertEquals("page 1", shown());
        }
    }

    @Test
    public void aFileThatNobodySignedIsNotServed() throws Exception {
        install(1);
        Files.write(new File(folder.getRoot(), "web/" + BASE + "-1/sw.js").toPath(), text("self.onfetch = 1"));
        restart();
        assertNull(shown());
    }

    @Test
    public void largeFilesAreLookedAtAfterwards() throws Exception {
        install(1);
        byte[] other = new byte[5000];
        other[7] = 1;
        Files.write(new File(folder.getRoot(), "web/1.2.18-1/body-1.bin").toPath(), other);
        assertEquals("not at a start", "page 1", shown());
        parts.check();
        assertTrue("the page that runs keeps its other files", new File(folder.getRoot(), "web/1.2.18-1/app-1.js").exists());
        assertNull(shown());
        assertEquals(0, folders().length);
    }

    @Test
    public void anOlderOneIsNeverTakenAndNoOtherUnderTheSameNumber() throws Exception {
        install(3);
        online(2);
        assertEquals(WebFetch.Found.NOTHING, look());
        WebParts.wipe(new File(folder.getRoot(), "web/1.2.18-3"));
        restart();
        assertNull(shown());
        assertEquals("also when it is gone", WebFetch.Found.NOTHING, look());
        Map<String, byte[]> other = files(3);
        other.put("index.html", text("page x"));
        online(list(3, other));
        assertEquals(WebFetch.Found.NOTHING, look());
        online(3);
        assertEquals(WebFetch.Found.READY, look());
    }

    @Test
    public void backToTheOneInsideTheApp() throws Exception {
        install(1);
        install(2);
        parts.back();
        restart();
        assertNull(shown());
        assertEquals(WebFetch.Found.NOTHING, look());
        assertEquals(0, folders().length);
        install(3);
    }

    @Test
    public void onlyAListThatFitsExactly() throws Exception {
        JSONObject good = list(1, files(1));
        String text = good.toString();
        List<String> wrong = new ArrayList<>();
        wrong.add(sign(text, pair(), "svalo-web 1\n"));
        wrong.add(sign(text, pair, ""));
        wrong.add(sign(text, pair, "svalo-web 1\n").replaceFirst("\"s\":\"MEU", "\"s\":\"MEQ").replaceFirst("\"m\":\"e", "\"m\":\"f"));
        wrong.add("<!doctype html>");
        wrong.add("{}");
        for (Object[] c : new Object[][] {
            { "format", 2 }, { "id", "app.other" }, { "base", "1.2.19" }, { "base", "1.2.18-1" }, { "sub", 0 }, { "sub", -4 }, { "files", new JSONArray() },
        }) wrong.add(sign(new JSONObject(text).put((String) c[0], c[1]).toString(), pair, "svalo-web 1\n"));
        for (String name : new String[] { "../app.js", "icons/../../a.js", "/a.js", "a/b.js", "a.so", "a.dex", "a.js.apk", ".a.js", "a..js", "a b.js", "" }) {
            JSONObject o = new JSONObject(text);
            o.getJSONArray("files").getJSONObject(1).put("name", name);
            wrong.add(sign(o.toString(), pair, "svalo-web 1\n"));
        }
        JSONObject twice = new JSONObject(text);
        twice.getJSONArray("files").getJSONObject(1).put("name", "index.html");
        wrong.add(sign(twice.toString(), pair, "svalo-web 1\n"));
        for (long size : new long[] { -1, WebList.MOST + 1, Long.MAX_VALUE }) {
            JSONObject o = new JSONObject(text);
            o.getJSONArray("files").getJSONObject(1).put("size", size);
            wrong.add(sign(o.toString(), pair, "svalo-web 1\n"));
        }
        for (String w : wrong) {
            server.put("/web/1.2.18.json", text(w));
            assertEquals(w, WebFetch.Found.NOTHING, look());
            assertThrows(w, WebList.Wrong.class, () -> WebList.read(w, key, ID, BASE));
        }
        assertEquals("nothing else is asked for", wrong.size(), asked.size());
        server.put("/web/1.2.18.json", new byte[WebList.MOST_LIST + 1]);
        assertThrows(IOException.class, this::look);
        online(good);
        assertEquals(WebFetch.Found.READY, look());
    }

    @Test
    public void aFileThatIsNotTheOneInTheList() throws Exception {
        String path = "/web/files/" + sha(text("script 1")) + ".gz";
        byte[] right = null;
        for (byte[] other : new byte[][] { zip(text("script X")), zip(new byte[1 << 20]), text("no zip"), new byte[0] }) {
            online(1);
            right = server.get(path);
            server.put(path, other);
            now += 2 * 86_400_000L;
            assertThrows(IOException.class, this::look);
            assertEquals(0, folders().length);
            assertFalse(new File(folder.getRoot(), "web/draft").exists());
        }
        for (int k = 0; k < 2; k++) assertThrows(IOException.class, this::look);
        assertEquals("three tries are enough for a day", WebFetch.Found.NOTHING, look());
        now += 86_400_001;
        server.put(path, right);
        assertEquals(WebFetch.Found.READY, look());
    }

    @Test
    public void withoutAConnectionNothingIsHeldAgainstTheList() throws Exception {
        online(1);
        byte[] right = server.remove("/web/files/" + sha(text("script 1")) + ".gz");
        for (int k = 0; k < 5; k++) assertThrows(WebFetch.Offline.class, this::look);
        server.put("/web/files/" + sha(text("script 1")) + ".gz", right);
        assertEquals(WebFetch.Found.READY, look());
    }

    @Test
    public void aConnectionThatBreaksIsNotTheFaultOfTheFile() throws Exception {
        online(1);
        WebFetch.Source breaks = what ->
            what.endsWith(".json")
                ? new ByteArrayInputStream(server.get(what))
                : new java.io.FilterInputStream(new ByteArrayInputStream(server.get(what))) {
                      private int n = 0;

                      @Override
                      public int read(byte[] to, int at, int most) throws IOException {
                          if (n++ > 0) throw new java.net.SocketTimeoutException();
                          return super.read(to, at, Math.min(most, 12));
                      }
                  };
        WebFetch f = new WebFetch(parts, breaks, n -> null, key, ID, BASE);
        for (int k = 0; k < 5; k++) assertThrows(WebFetch.Offline.class, () -> f.look(true, ROOM));
        assertEquals(WebFetch.Found.READY, look());
    }

    /** Whatever the phone was doing when the app was ended, the next start has a whole part and the next look goes on. */
    @Test
    public void endedAtEachStep() throws Exception {
        File web = new File(folder.getRoot(), "web");
        // While files arrive: half a draft.
        install(1);
        new File(web, "draft/icons").mkdirs();
        Files.write(new File(web, "draft/index.html").toPath(), text("ha"));
        restart();
        assertEquals("page 1", shown());
        // The folder has its name, but nobody wrote down that it waits.
        byte[] before = Files.readAllBytes(new File(web, "state.json").toPath());
        online(2);
        assertEquals(WebFetch.Found.READY, look());
        Files.write(new File(web, "state.json").toPath(), before);
        restart();
        assertEquals("page 1", shown());
        assertEquals(WebFetch.Found.READY, look());
        // While what is remembered was being written.
        Files.write(new File(web, "state.json.new").toPath(), text("{\"base\":"));
        restart();
        assertEquals("page 2", shown());
        // Before it said that it is up: once more, and then it counts.
        restart();
        assertEquals("page 2", shown());
        parts.up();
        restart();
        assertEquals("page 2", shown());
        // Up, but the older folder was still there.
        new File(web, "1.2.18-1").mkdirs();
        restart();
        install(3);
        assertEquals("[1.2.18-2, 1.2.18-3]", java.util.Arrays.toString(folders()));
    }

    @Test
    public void noOtherAddressBehindTheOfficialOne() throws Exception {
        List<String> seen = java.util.Collections.synchronizedList(new ArrayList<>());
        try (java.net.ServerSocket s = new java.net.ServerSocket(0, 5, java.net.InetAddress.getLoopbackAddress())) {
            String home = "http://127.0.0.1:" + s.getLocalPort();
            Thread t = new Thread(() -> {
                try {
                    while (true) {
                        try (java.net.Socket c = s.accept()) {
                            java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(c.getInputStream()));
                            StringBuilder asks = new StringBuilder();
                            for (String l = in.readLine(); l != null && !l.isEmpty(); l = in.readLine()) asks.append(l).append('\n');
                            seen.add(asks.toString());
                            boolean moved = asks.toString().startsWith("GET /moved");
                            c.getOutputStream().write(
                                text(
                                    moved
                                        ? "HTTP/1.1 302 Found\r\nLocation: " + home + "/other\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                                        : "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok"
                                )
                            );
                        }
                    }
                } catch (IOException e) {
                    // the test is over
                }
            });
            t.start();
            WebFetch.Source from = WebFetch.from(home);
            assertThrows(WebFetch.Offline.class, () -> from.open("/moved"));
            assertEquals("it did not follow", 1, seen.size());
            assertEquals("ok", new String(WebParts.all(from.open("/web/a.json"), 10), StandardCharsets.UTF_8));
            String asks = seen.get(1);
            assertTrue(asks, asks.contains("User-Agent: Svalo\n") && asks.contains("Accept-Encoding: identity\n"));
            assertFalse(asks, asks.toLowerCase(java.util.Locale.ROOT).contains("cookie"));
        }
    }

    /** The page can save an address for Capacitor. It never counts, and it is gone. */
    @Test
    public void aPathThePageSaved() {
        android.content.Context any = org.robolectric.RuntimeEnvironment.getApplication();
        android.content.SharedPreferences saved = any.getSharedPreferences("CapWebViewSettings", 0);
        assertEquals(com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME, "CapWebViewSettings");
        saved.edit().putString(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH, "/data/evil").commit();
        com.getcapacitor.ServerPath p = Web.path(any);
        assertEquals("public", p.getPath());
        assertEquals(com.getcapacitor.ServerPath.PathType.ASSET_PATH, p.getType());
        assertNull(saved.getString(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH, null));
    }

    @Test
    public void muchToFetchWaits() throws Exception {
        Map<String, byte[]> f = files(1);
        byte[] large = new byte[4 << 20];
        new java.util.Random(1).nextBytes(large);
        f.put("body-2.bin", large);
        online(list(1, f));
        assertEquals(WebFetch.Found.LARGE, look());
        assertEquals("only the list", 1, asked.size());
        assertEquals(WebFetch.Found.READY, look(true));
    }

    @Test
    public void noRoom() throws Exception {
        online(1);
        WebFetch f = new WebFetch(parts, w -> new ByteArrayInputStream(server.get(w)), n -> null, key, ID, BASE);
        assertThrows(IOException.class, () -> f.look(true, 1 << 20));
        assertEquals(0, folders().length);
    }

    @Test
    public void anotherInstalledAppBeginsAnew() throws Exception {
        install(4);
        WebParts later = new WebParts(new File(folder.getRoot(), "web"), key, ID, "1.2.19", () -> now);
        assertNull(later.begin(false));
        assertEquals(0, folders().length);
    }

    @Test
    public void aDamagedMemoryStartsTheOneInsideTheApp() throws Exception {
        install(1);
        Files.write(new File(folder.getRoot(), "web/state.json").toPath(), text("{\"base\":"));
        restart();
        assertNull(shown());
    }

    /** Made by tools/web-package.mjs: both sides have to mean the same bytes. */
    @Test
    public void whatThePackingToolSignsIsUnderstood() throws Exception {
        JSONObject o = new JSONObject(new String(Files.readAllBytes(java.nio.file.Path.of("src/test/web-list.json")), StandardCharsets.UTF_8));
        WebList list = WebList.read(o.getString("list"), o.getString("key"), ID, BASE);
        assertEquals(7, list.sub);
        assertEquals(o.getString("hash"), list.hash);
        assertNotNull(list.files.get("index.html"));
    }
}
