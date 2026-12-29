package app.svalo;

import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The signed list of the files that make up one web part. Whatever is not exactly as it has to be is no list at all. */
final class WebList {

    /** Something about a list or a file is wrong. The text is for the log. */
    static final class Wrong extends Exception {

        Wrong(String why) {
            super(why);
        }
    }

    static final class Entry {

        final String sha256;
        final long size;
        final long packed;

        Entry(String sha256, long size, long packed) {
            this.sha256 = sha256;
            this.size = size;
            this.packed = packed;
        }
    }

    /** Stands in front of what is signed, so that a signature made for something else never fits. */
    private static final byte[] ABOUT = "svalo-web 1\n".getBytes(StandardCharsets.US_ASCII);
    private static final Pattern NAME = Pattern.compile("(icons/)?[A-Za-z0-9][A-Za-z0-9._-]{0,99}\\.(html|js|css|json|png|svg|woff2|bin)");
    private static final Pattern HASH = Pattern.compile("[0-9a-f]{64}");
    private static final int MOST_FILES = 200;
    static final int MOST_LIST = 64 * 1024;
    static final long MOST = 40L << 20;

    /** The number behind the dash: 2 in 1.2.18-2. */
    final int sub;
    /** Of the list itself: the same number with other contents is another list. */
    final String hash;
    final Map<String, Entry> files;
    final long size;
    /** As it came, to be kept beside the files. */
    final String text;

    private WebList(int sub, String hash, Map<String, Entry> files, long size, String text) {
        this.sub = sub;
        this.hash = hash;
        this.files = files;
        this.size = size;
        this.text = text;
    }

    /** base: the version of the installed app, for which the list has to be made. */
    static WebList read(String text, String key, String id, String base) throws Wrong {
        if (text.length() > MOST_LIST) throw new Wrong("the list is too long");
        try {
            JSONObject outer = new JSONObject(text);
            byte[] list = Base64.decode(outer.getString("m"), Base64.DEFAULT);
            if (!signed(list, Base64.decode(outer.getString("s"), Base64.DEFAULT), key)) throw new Wrong("the signature does not fit");
            JSONObject o = new JSONObject(new String(list, StandardCharsets.UTF_8));
            if (o.getInt("format") != 1) throw new Wrong("a format from later");
            if (!id.equals(o.getString("id"))) throw new Wrong("made for another app");
            if (!base.equals(o.getString("base"))) throw new Wrong("made for another version of the app");
            int sub = o.getInt("sub");
            if (sub < 1) throw new Wrong("no number");
            JSONArray all = o.getJSONArray("files");
            if (all.length() > MOST_FILES) throw new Wrong("too many files");
            Map<String, Entry> files = new LinkedHashMap<>();
            long size = 0;
            long packed = 0;
            for (int k = 0; k < all.length(); k++) {
                JSONObject f = all.getJSONObject(k);
                String name = f.getString("name");
                Entry e = new Entry(f.getString("sha256"), f.getLong("size"), f.getLong("packed"));
                if (!NAME.matcher(name).matches() || name.contains("..")) throw new Wrong("a name that must not be: " + name);
                if (!HASH.matcher(e.sha256).matches() || e.size < 0 || e.size > MOST || e.packed < 0 || e.packed > MOST) throw new Wrong(
                    "a size or a hash that cannot be: " + name
                );
                if (files.put(name, e) != null) throw new Wrong("twice there: " + name);
                size += e.size;
                packed += e.packed;
            }
            if (size > MOST || packed > MOST) throw new Wrong("too large");
            if (!files.containsKey("index.html")) throw new Wrong("nothing to begin with");
            return new WebList(sub, hex(sha256().digest(list)), files, size, text);
        } catch (JSONException | IllegalArgumentException e) {
            throw new Wrong("not a list: " + e.getMessage());
        }
    }

    private static boolean signed(byte[] list, byte[] signature, String key) throws Wrong {
        try {
            PublicKey k = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.decode(key, Base64.DEFAULT)));
            Signature s = Signature.getInstance("SHA256withECDSA");
            s.initVerify(k);
            s.update(ABOUT);
            s.update(list);
            return s.verify(signature);
        } catch (GeneralSecurityException e) {
            throw new Wrong("the signature cannot be read");
        }
    }

    static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e); // every Android has it
        }
    }

    static String hex(byte[] bytes) {
        StringBuilder s = new StringBuilder();
        for (byte b : bytes) s.append(Character.forDigit((b >> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
        return s.toString();
    }
}
