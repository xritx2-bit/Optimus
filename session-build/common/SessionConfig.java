package optimus.session;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.StandardOpenOption;

/** Creates an inert, non-secret setup template without changing existing configuration. */
public final class SessionConfig {
    private SessionConfig() {}
    private static final String TEMPLATE =
        "# Optimus verified session configuration\n" +
        "# Use the exact registered Survival backend name on both servers.\n" +
        "backend=survival\n" +
        "# Supply a separately generated random 32-byte hexadecimal key on both servers.\n" +
        "# Leave blank until configured; verification remains disabled.\n" +
        "secret=\n";

    public static boolean bootstrap(Path directory) throws IOException {
        Files.createDirectories(directory);
        Path path = directory.resolve("velocity-session.properties");
        try {
            Files.writeString(path, TEMPLATE, StandardCharsets.UTF_8, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
            return true;
        } catch (FileAlreadyExistsException e) {
            return false;
        }
    }
}
