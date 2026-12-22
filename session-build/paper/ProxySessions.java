package optimus.session;

import org.bukkit.Bukkit;
import org.bukkit.entity.Player;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.plugin.messaging.PluginMessageListener;
import org.bukkit.event.Listener;
import org.bukkit.event.EventHandler;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.TimeUnit;

public final class ProxySessions implements PluginMessageListener, Listener {
    private static ProxySessions instance;
    private static final long WINDOW=TimeUnit.SECONDS.toNanos(3);
    private static final long REFRESH=TimeUnit.SECONDS.toNanos(1);
    private final JavaPlugin plugin;
    private final Map<UUID,Session> sessions=new HashMap<>();
    private final byte[] key;
    private final String backend;
    private static final class Session {
        final Player player;
        byte[] pending;
        long sent, verified;
        boolean allowed;
        Session(Player player){this.player=player;}
    }
    private ProxySessions(JavaPlugin plugin,byte[] key,String backend){this.plugin=plugin;this.key=key;this.backend=backend;}
    public static void install(JavaPlugin plugin) {
        if(instance!=null || Bukkit.getPluginManager().getPlugin("AuthMe")!=null)return;
        Path path=plugin.getDataFolder().toPath().resolve("velocity-session.properties");
        try {
            if (SessionConfig.bootstrap(plugin.getDataFolder().toPath())) {
                plugin.getLogger().info("Created velocity-session.properties in the Optimus data folder. Configure it before restarting; authentication remains required.");
                return;
            }
        } catch (IOException e) {
            plugin.getLogger().warning("Unable to initialize Optimus session config (" + e.getClass().getSimpleName() + "). Authentication remains required.");
            return;
        }
        try(InputStream in=Files.newInputStream(path)){
            Properties p=new Properties();p.load(in);
            String backend=p.getProperty("backend","survival");
            if(!backend.matches("[A-Za-z0-9_-]{1,64}"))throw new IllegalArgumentException();
            byte[] key=AuthPacket.secret(p.getProperty("secret"));
            ProxySessions s=new ProxySessions(plugin,key,backend);
            Bukkit.getMessenger().registerIncomingPluginChannel(plugin,AuthPacket.CHANNEL,s);
            Bukkit.getMessenger().registerOutgoingPluginChannel(plugin,AuthPacket.CHANNEL);
            Bukkit.getPluginManager().registerEvents(s,plugin);
            Bukkit.getScheduler().runTaskTimer(plugin,s::refresh,1L,20L);
            instance=s;
            plugin.getLogger().info("Verified Velocity session integration enabled for "+backend);
        }catch(Exception e){plugin.getLogger().warning("Verified Velocity session integration unavailable; authentication remains required.");}
    }
    // Null means preserve the original local-authentication policy.
    public static Boolean decision(JavaPlugin plugin,Player player){
        ProxySessions s=instance;
        if(s==null || s.plugin!=plugin || Bukkit.getPluginManager().getPlugin("AuthMe")!=null)return null;
        if(!Bukkit.isPrimaryThread() || !player.isOnline())return false;
        Session a=s.sessions.get(player.getUniqueId());
        return a!=null && a.player==player && a.allowed && System.nanoTime()-a.verified<WINDOW;
    }
    private void refresh(){
        sessions.values().removeIf(a -> !a.player.isOnline() || Bukkit.getPlayer(a.player.getUniqueId())!=a.player);
        for(Player player:Bukkit.getOnlinePlayers())request(player);
    }
    private void request(Player player){
        long now=System.nanoTime();Session a=sessions.computeIfAbsent(player.getUniqueId(),ignored->new Session(player));
        if(a.player!=player){a=new Session(player);sessions.put(player.getUniqueId(),a);}
        if(a.pending!=null && now-a.sent<WINDOW)return;
        if(a.allowed && now-a.verified<REFRESH)return;
        a.pending=AuthPacket.nonce();a.sent=now;
        try{player.sendPluginMessage(plugin,AuthPacket.CHANNEL,AuthPacket.encode(key,backend,AuthPacket.REQUEST,player.getUniqueId(),a.pending));}
        catch(RuntimeException e){a.pending=null;a.allowed=false;}
    }
    @Override public void onPluginMessageReceived(String channel,Player player,byte[] message){
        if(!Bukkit.isPrimaryThread() || !AuthPacket.CHANNEL.equals(channel) || !player.isOnline())return;
        AuthPacket.Packet packet=AuthPacket.decode(key,backend,message);
        if(packet==null || packet.kind()==AuthPacket.REQUEST || !player.getUniqueId().equals(packet.player()))return;
        Session a=sessions.get(player.getUniqueId());
        long now=System.nanoTime();
        if(a==null || a.player!=player || a.pending==null || now-a.sent>=WINDOW || !MessageDigest.isEqual(a.pending,packet.nonce()))return;
        a.pending=null;a.allowed=packet.kind()==AuthPacket.VERIFIED;a.verified=now;
    }
    @EventHandler public void join(PlayerJoinEvent event){sessions.remove(event.getPlayer().getUniqueId());}
    @EventHandler public void quit(PlayerQuitEvent event){sessions.remove(event.getPlayer().getUniqueId());}
}
