package app.svalo;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/** The one place that knows the official server, the same for the pages, the manifest and these tests. */
final class Official {

    private Official() {}

    static String address() {
        try {
            return new String(Files.readAllBytes(Path.of("../../android-host.txt")), StandardCharsets.UTF_8).trim();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
