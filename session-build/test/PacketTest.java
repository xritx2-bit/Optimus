import java.util.*;
import optimus.session.AuthPacket;
public final class PacketTest {
 public static void main(String[] args){
  byte[] key=AuthPacket.secret("1234567890abcdef".repeat(4)), wrong=AuthPacket.secret("abcdef1234567890".repeat(4));
  UUID id=UUID.randomUUID();byte[] nonce=AuthPacket.nonce();
  byte[] request=AuthPacket.encode(key,"survival",AuthPacket.REQUEST,id,nonce);
  var parsed=AuthPacket.decode(key,"survival",request);
  if(parsed==null||!parsed.player().equals(id)||!Arrays.equals(parsed.nonce(),nonce)||parsed.kind()!=AuthPacket.REQUEST)throw new AssertionError();
  if(AuthPacket.decode(wrong,"survival",request)!=null||AuthPacket.decode(key,"lobby",request)!=null)throw new AssertionError();
  request[0]=(byte)AuthPacket.VERIFIED;
  if(AuthPacket.decode(key,"survival",request)!=null)throw new AssertionError();
  if(AuthPacket.decode(key,"survival",new byte[1000])!=null)throw new AssertionError();
  System.out.println("Packet integrity, scope and tamper rejection tests passed");
 }
}
