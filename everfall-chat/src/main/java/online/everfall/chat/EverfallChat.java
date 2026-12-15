package online.everfall.chat;
import io.papermc.paper.event.player.AsyncChatEvent;
import io.papermc.paper.chat.ChatRenderer;
import net.luckperms.api.LuckPerms;
import net.luckperms.api.LuckPermsProvider;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.serializer.legacy.LegacyComponentSerializer;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.plugin.java.JavaPlugin;
import java.util.regex.Pattern;
public final class EverfallChat extends JavaPlugin implements Listener {
 private static final LegacyComponentSerializer LEGACY=LegacyComponentSerializer.builder().character('&').hexColors().build();
 private static final Pattern TOKEN=Pattern.compile("\\{(player|message)\\}");
 private volatile String format;
 private LuckPerms lp;
 @Override public void onEnable(){
  lp=LuckPermsProvider.get();
  saveDefaultConfig(); loadFormat();
  getServer().getPluginManager().registerEvents(this,this);
 }
 private void loadFormat(){format=getConfig().getString("chat.format","{prefix} {player}{suffix} &8» &f{message}");}
 @EventHandler(priority=EventPriority.HIGH,ignoreCancelled=true)
 public void chat(AsyncChatEvent event){
  var adapter=lp.getPlayerAdapter(org.bukkit.entity.Player.class);
  var meta=adapter.getMetaData(event.getPlayer());
  String prefix=meta.getPrefix(),suffix=meta.getSuffix();
  String layout=format.replace("{prefix}",prefix==null?"":prefix).replace("{suffix}",suffix==null?"":suffix);
  // Use sentinel characters to retain inherited legacy styling across placeholders.
  String encoded=layout.replace("{player}","\uE000").replace("{message}","\uE001");
  Component template=LEGACY.deserialize(encoded);
  event.renderer(ChatRenderer.viewerUnaware((source,display,message)->template
   .replaceText(b->b.matchLiteral("\uE000").replacement(Component.text(source.getName())))
   .replaceText(b->b.matchLiteral("\uE001").replacement(message))));
 }
 @Override public boolean onCommand(CommandSender sender,Command cmd,String label,String[] args){
  if(args.length==1 && args[0].equalsIgnoreCase("reload")){reloadConfig();loadFormat();sender.sendMessage("EverfallChat configuration reloaded.");}
  else if(args.length==1 && args[0].equalsIgnoreCase("status")){sender.sendMessage("EverfallChat active; LuckPerms prefixes and suffixes enabled.");}
  else sender.sendMessage("/everfallchat reload | status");
  return true;
 }
}
