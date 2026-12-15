package optimus;
import com.google.gson.JsonObject;
import java.util.*;
import java.time.Duration;
import org.bukkit.Bukkit;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.plugin.java.JavaPlugin;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.minimessage.MiniMessage;
import net.kyori.adventure.text.minimessage.tag.resolver.Placeholder;
import net.kyori.adventure.title.Title;
import net.kyori.adventure.sound.Sound;
import net.kyori.adventure.key.Key;
import java.io.File;
final class MinecraftAnnouncement {
 private String ack;
 private final MiniMessage mm=MiniMessage.miniMessage();
 private Component render(String format,String message){
  return mm.deserialize(format.replace("{message}","<message>"),Placeholder.unparsed("message",message));
 }
 private long ticks(YamlConfiguration c,String path,int fallback){return Math.max(0,Math.min(1200,c.getInt(path,fallback)))*50L;}
 void apply(JsonObject policy) {
  if (!Bukkit.isPrimaryThread() || !policy.has("announcement")) return;
  try {
   var r=policy.getAsJsonObject("announcement"); String id=r.get("id").getAsString(), message=r.get("message").getAsString();
   long expires=r.get("expires").getAsLong(), now=System.currentTimeMillis();
   if (!UUID.fromString(id).toString().equals(id)||id.equals(ack)||expires<now||expires>now+120000||message.isBlank()||message.length()>220||message.codePoints().anyMatch(c->c<32||c==127||c==167)) return;
   var plugin=JavaPlugin.getProvidingPlugin(MinecraftAnnouncement.class);
   var c=YamlConfiguration.loadConfiguration(new File(plugin.getDataFolder(),"config.yml"));
   if(!c.getBoolean("announcement.enabled",true)){ack=id;return;}
   var lines=c.isList("announcement.chat.format")?c.getStringList("announcement.chat.format"):List.of("<gold><bold>ANNOUNCEMENT</bold></gold>","<white>{message}</white>");
   var chat=lines.stream().map(s->render(s,message)).toList();
   var title=Title.title(render(c.getString("announcement.title.text","<gold>ANNOUNCEMENT</gold>"),message),render(c.getString("announcement.title.subtitle","{message}"),message),Title.Times.times(Duration.ofMillis(ticks(c,"announcement.title.fade-in",10)),Duration.ofMillis(ticks(c,"announcement.title.stay",80)),Duration.ofMillis(ticks(c,"announcement.title.fade-out",20))));
   var bar=render(c.getString("announcement.action-bar.text","{message}"),message);
   Sound sound=null;
   if(c.getBoolean("announcement.sound.enabled",false)){
    try{sound=Sound.sound(Key.key(c.getString("announcement.sound.type","minecraft:block.note_block.chime")),Sound.Source.MASTER,(float)Math.max(0,Math.min(2,c.getDouble("announcement.sound.volume",0.8))),(float)Math.max(0.5,Math.min(2,c.getDouble("announcement.sound.pitch",1))));}catch(RuntimeException e){plugin.getLogger().warning("Invalid announcement sound configuration");}
   }
   for(var p:Bukkit.getOnlinePlayers()){
    if(c.getBoolean("announcement.chat.enabled",true))chat.forEach(p::sendMessage);
    if(c.getBoolean("announcement.title.enabled",false))p.showTitle(title);
    if(c.getBoolean("announcement.action-bar.enabled",false))p.sendActionBar(bar);
    if(sound!=null)p.playSound(sound);
   }
   ack=id;
  } catch(RuntimeException e) {JavaPlugin.getProvidingPlugin(MinecraftAnnouncement.class).getLogger().warning("Announcement failed: "+e.getClass().getSimpleName());}
 }
 void report(Map<String,Object> sample){sample.put("announcementVersion",1);if(ack!=null)sample.put("announcementAck",ack);}
}
