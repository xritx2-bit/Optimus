package optimus.session;

import com.google.inject.Inject;
import com.velocitypowered.api.proxy.ProxyServer;
import com.velocitypowered.api.proxy.ServerConnection;
import com.velocitypowered.api.proxy.Player;
import com.velocitypowered.api.proxy.messages.MinecraftChannelIdentifier;
import com.velocitypowered.api.event.Subscribe;
import com.velocitypowered.api.event.proxy.ProxyInitializeEvent;
import com.velocitypowered.api.event.connection.PluginMessageEvent;
import com.velocitypowered.api.plugin.annotation.DataDirectory;
import io.github._4drian3d.authmevelocity.api.velocity.AuthMeVelocityAPI;
import org.slf4j.Logger;
import java.nio.file.*;
import java.io.*;
import java.util.Properties;

public final class OptimusVelocitySession {
    private static final MinecraftChannelIdentifier CHANNEL=MinecraftChannelIdentifier.from(AuthPacket.CHANNEL);
    private final ProxyServer server;
    private final Logger log;
    private final Path directory;
    private byte[] key;
    private String backend;
    private AuthMeVelocityAPI auth;
    @Inject public OptimusVelocitySession(ProxyServer server,Logger log,@DataDirectory Path directory){
        this.server=server;this.log=log;this.directory=directory;
    }
    @Subscribe public void start(ProxyInitializeEvent event){
        // Consume this channel even when not configured. Never forward client-supplied auth data.
        server.getChannelRegistrar().register(CHANNEL);
        try {
            if (SessionConfig.bootstrap(directory)) {
                log.info("Created velocity-session.properties in the Optimus session data folder. Configure it before restarting; session verification remains disabled.");
                return;
            }
        } catch (IOException e) {
            log.warn("Unable to initialize Optimus session config ({}). Authentication remains required.", e.getClass().getSimpleName());
            return;
        }
        try(InputStream in=Files.newInputStream(directory.resolve("velocity-session.properties"))){
            Properties p=new Properties();p.load(in);
            String target=p.getProperty("backend","survival");
            if(!target.matches("[A-Za-z0-9_-]{1,64}") || server.getServer(target).isEmpty())throw new IllegalArgumentException();
            byte[] k=AuthPacket.secret(p.getProperty("secret"));
            Object instance=server.getPluginManager().getPlugin("authmevelocity").flatMap(container->container.getInstance()).orElseThrow();
            if(!(instance instanceof AuthMeVelocityAPI api))throw new IllegalArgumentException();
            auth=api;backend=target;key=k;
            log.info("Optimus verified sessions enabled for {}",backend);
        }catch(Exception e){log.warn("Optimus session verification disabled until valid configuration and AuthMeVelocity are available.");}
    }
    @Subscribe public void packet(PluginMessageEvent event){
        if(!CHANNEL.equals(event.getIdentifier()))return;
        event.setResult(PluginMessageEvent.ForwardResult.handled());
        if(key==null || auth==null || !(event.getSource() instanceof ServerConnection connection))return;
        if(!backend.equals(connection.getServerInfo().getName()))return;
        Player player=connection.getPlayer();
        if(!player.isActive() || player.getCurrentServer().orElse(null)!=connection)return;
        AuthPacket.Packet request=AuthPacket.decode(key,backend,event.getData());
        if(request==null || request.kind()!=AuthPacket.REQUEST || !player.getUniqueId().equals(request.player()))return;
        boolean verified=false;
        try{verified=auth.isLogged(player);}catch(RuntimeException ignored){}
        connection.sendPluginMessage(CHANNEL,AuthPacket.encode(key,backend,verified?AuthPacket.VERIFIED:AuthPacket.DENIED,request.player(),request.nonce()));
    }
}
