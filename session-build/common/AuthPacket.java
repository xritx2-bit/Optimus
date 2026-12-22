package optimus.session;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

// Fixed-size, domain-separated request/response, bound to the configured backend.
public final class AuthPacket {
    public static final String CHANNEL="optimus:session";
    public static final int REQUEST=1, DENIED=2, VERIFIED=3;
    private static final int BODY=49, LENGTH=81;
    private static final SecureRandom RNG=new SecureRandom();
    private AuthPacket(){}
    public record Packet(int kind, UUID player, byte[] nonce) {}
    public static byte[] secret(String hex) {
        if(hex==null || !hex.matches("[0-9a-fA-F]{64}")) throw new IllegalArgumentException("A separate 32-byte secret is required");
        byte[] value=HexFormat.of().parseHex(hex);
        if(MessageDigest.isEqual(value,new byte[32])) throw new IllegalArgumentException("Invalid secret");
        return value;
    }
    public static byte[] nonce(){byte[] n=new byte[32];RNG.nextBytes(n);return n;}
    private static byte[] tag(byte[] key,String backend,byte[] body){
        try {
            Mac mac=Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key,"HmacSHA256"));
            mac.update("optimus-session-v1\0".getBytes(StandardCharsets.US_ASCII));
            mac.update(backend.getBytes(StandardCharsets.UTF_8));mac.update((byte)0);
            return mac.doFinal(body);
        }catch(java.security.GeneralSecurityException e){throw new IllegalStateException(e);}
    }
    public static byte[] encode(byte[] key,String backend,int kind,UUID player,byte[] nonce){
        if(nonce.length!=32 || kind<REQUEST || kind>VERIFIED)throw new IllegalArgumentException();
        byte[] body=ByteBuffer.allocate(BODY).put((byte)kind).putLong(player.getMostSignificantBits()).putLong(player.getLeastSignificantBits()).put(nonce).array();
        return ByteBuffer.allocate(LENGTH).put(body).put(tag(key,backend,body)).array();
    }
    public static Packet decode(byte[] key,String backend,byte[] data){
        if(data==null || data.length!=LENGTH)return null;
        byte[] body=Arrays.copyOf(data,BODY);
        if(!MessageDigest.isEqual(tag(key,backend,body),Arrays.copyOfRange(data,BODY,LENGTH)))return null;
        ByteBuffer in=ByteBuffer.wrap(body);int kind=in.get()&255;
        if(kind<REQUEST||kind>VERIFIED)return null;
        UUID player=new UUID(in.getLong(),in.getLong());byte[] nonce=new byte[32];in.get(nonce);
        return new Packet(kind,player,nonce);
    }
}
