import java.nio.file.*;
import java.util.Properties;
import optimus.session.SessionConfig;
import java.io.InputStream;

public final class SessionConfigTest {
    public static void main(String[] args) throws Exception {
        Path root=Files.createTempDirectory("optimus-config-test");
        Path dir=root.resolve("plugins").resolve("optimus-session");
        Path file=dir.resolve("velocity-session.properties");
        try {
            if(!SessionConfig.bootstrap(dir)||!Files.isRegularFile(file))throw new AssertionError("Template not created");
            Properties properties=new Properties();
            try(InputStream in=Files.newInputStream(file)){properties.load(in);}
            if(!"survival".equals(properties.getProperty("backend"))||!"".equals(properties.getProperty("secret")))throw new AssertionError("Unsafe defaults");
            String existing="# custom configuration\nbackend=custom\nsecret=existing\n";
            Files.writeString(file,existing);
            if(SessionConfig.bootstrap(dir)||!existing.equals(Files.readString(file)))throw new AssertionError("Existing config overwritten");
            System.out.println("Folder creation, inert template and existing-config preservation passed");
        } finally {
            Files.deleteIfExists(file);Files.deleteIfExists(dir);Files.deleteIfExists(dir.getParent());Files.deleteIfExists(root);
        }
    }
}
