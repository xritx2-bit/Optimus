package optimus;
import com.google.gson.JsonObject;
import java.util.*;
import org.bukkit.Bukkit;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.*;
final class MinecraftAnnouncement {
 private String ack;
 void apply(JsonObject policy) {
  if (!Bukkit.isPrimaryThread() || !policy.has("announcement")) return;
  try {
   var r=policy.getAsJsonObject("announcement"); String id=r.get("id").getAsString(), message=r.get("message").getAsString();
   long expires=r.get("expires").getAsLong(), now=System.currentTimeMillis();
   if (!UUID.fromString(id).toString().equals(id)||id.equals(ack)||expires<now||expires>now+120000||message.isBlank()||message.length()>220||message.codePoints().anyMatch(c->c<32||c==127||c==167)) return;
   var text=Component.text("ANNOUNCEMENT",NamedTextColor.GOLD).decorate(TextDecoration.BOLD).append(Component.newline()).append(Component.text(message,NamedTextColor.WHITE));
   Bukkit.getOnlinePlayers().forEach(p->p.sendMessage(text)); ack=id;
  } catch(RuntimeException ignored) {}
 }
 void report(Map<String,Object> sample){sample.put("announcementVersion",1);if(ack!=null)sample.put("announcementAck",ack);}
}
