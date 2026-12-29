package app.svalo;

import android.util.Log;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.zip.GZIPInputStream;

/** Asks the official server for a newer web part and brings it here. The signed list says what there is; nothing else is believed. */
final class WebFetch {

    /** A file of the server by its path, or of the installed app by its name. */
    interface Source {
        InputStream open(String what) throws IOException;
    }

    enum Found {
        /** Nothing newer, or none that this phone takes. */
        NOTHING,
        /** One waits for its start. */
        READY,
        /** More to fetch than goes without Wi-Fi or a tap. */
        LARGE,
    }

    /** So much is fetched on any connection: about one script and its styles. */
    static final long LIGHT = 3L << 20;
    private static final int SECONDS = 20;

    private final WebParts parts;
    private final Source server;
    private final Source app;
    private final String key;
    private final String id;
    private final String base;

    WebFetch(WebParts parts, Source server, Source app, String key, String id, String base) {
        this.parts = parts;
        this.server = server;
        this.app = app;
        this.key = key;
        this.id = id;
        this.base = base;
    }

    /** free: large files may come too. room: what the phone has left. */
    Found look(boolean free, long room) throws IOException {
        WebList list;
        try (InputStream in = server.open("/web/" + base + ".json")) {
            list = WebList.read(new String(WebParts.all(in, WebList.MOST_LIST), StandardCharsets.UTF_8), key, id, base);
        } catch (WebList.Wrong e) {
            Log.w(WebParts.TAG, "not taken: " + e.getMessage());
            return Found.NOTHING;
        }
        parts.heard();
        if (!parts.wants(list)) return Found.NOTHING;
        // For this folder, and the one after it that is made before this one goes.
        if (room < 2 * WebList.MOST) throw new IOException("no room");
        File draft = parts.draft();
        try {
            long missing = 0;
            for (Map.Entry<String, WebList.Entry> e : list.files.entrySet()) if (!have(draft, e.getKey(), e.getValue())) missing += e.getValue().packed;
            if (missing > LIGHT && !free) return Found.LARGE;
            for (Map.Entry<String, WebList.Entry> e : list.files.entrySet()) {
                File to = new File(draft, e.getKey());
                if (to.exists()) continue;
                WebList.Entry f = e.getValue();
                String got;
                try (InputStream in = new GZIPInputStream(new Short(server.open("/web/files/" + f.sha256 + ".gz"), f.packed))) {
                    got = put(in, to, f.size);
                }
                if (!got.equals(f.sha256)) throw new IOException("another file than the list says: " + e.getKey());
            }
            parts.add(list, draft);
            return Found.READY;
        } catch (Offline e) {
            throw e; // says nothing about the list
        } catch (IOException e) {
            parts.unfit(list);
            throw e;
        } finally {
            WebParts.wipe(draft);
        }
    }

    /** Most files stay the same from one version to the next: they are copied from what is here. */
    private boolean have(File draft, String name, WebList.Entry e) {
        File to = new File(draft, name);
        File here = parts.here(name);
        for (Source s : new Source[] { n -> here == null ? null : new FileInputStream(here), app }) {
            try (InputStream in = s.open(name)) {
                if (in != null && put(in, to, e.size).equals(e.sha256)) return true;
            } catch (IOException x) {
                // not here, or another one
            }
            to.delete();
        }
        return false;
    }

    /** On the disk for sure, before the folder gets its name. */
    private static String put(InputStream from, File to, long size) throws IOException {
        try (FileOutputStream out = new FileOutputStream(to)) {
            String hash = WebParts.copy(from, out, size);
            out.getFD().sync();
            return hash;
        }
    }

    /** No connection, or the server has nothing to say. */
    static final class Offline extends IOException {

        Offline(String why) {
            super(why);
        }
    }

    /** Ends where the list says that the packed file ends. A connection that breaks on the way says nothing about the file. */
    private static final class Short extends FilterInputStream {

        private long left;

        Short(InputStream in, long size) {
            super(in);
            left = size;
        }

        @Override
        public int read() throws IOException {
            byte[] one = new byte[1];
            return read(one, 0, 1) < 0 ? -1 : one[0] & 0xff;
        }

        @Override
        public int read(byte[] to, int at, int n) throws IOException {
            if (left <= 0) return -1;
            int got;
            try {
                got = super.read(to, at, (int) Math.min(n, left));
            } catch (IOException e) {
                throw new Offline("broke off");
            }
            if (got > 0) left -= got;
            return got;
        }
    }

    /** The official server: always the address compiled in, no other address behind it, nothing about the person. */
    static Source from(String home) {
        return what -> {
            HttpURLConnection c = (HttpURLConnection) new URL(home + what).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(SECONDS * 1000);
            c.setReadTimeout(SECONDS * 1000);
            c.setRequestProperty("User-Agent", "Svalo");
            // Otherwise Android unpacks by itself, and the size in the list would mean something else.
            c.setRequestProperty("Accept-Encoding", "identity");
            int code;
            try {
                code = c.getResponseCode();
            } catch (IOException e) {
                c.disconnect();
                throw new Offline("no answer");
            }
            if (code == 200) return c.getInputStream();
            c.disconnect();
            throw new Offline("answered with " + code);
        };
    }
}
