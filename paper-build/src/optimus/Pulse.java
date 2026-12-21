package optimus;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.File;
import java.lang.management.GarbageCollectorMXBean;
import java.lang.management.ManagementFactory;
import java.lang.management.OperatingSystemMXBean;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;
import org.bukkit.Bukkit;
import org.bukkit.World;
import org.bukkit.entity.Player;

final class Pulse {
   final ServerCountdown plugin;
   final Gson gson = new Gson();
   final AtomicBoolean busy = new AtomicBoolean();
   final Watch watch;
   final Inventory inventory = new Inventory();
   final MinecraftAnnouncement announcement = new MinecraftAnnouncement();
   final PerformanceManager performance = new PerformanceManager();
   int interval = 15;
   private long previousCpu = -1L;
   private long previousTime;
   private long lastWorldSample;
   private boolean worldSampled;

   private void processLoad(Map<String, Object> var1, Runtime var2) {
      long var3 = System.nanoTime();
      long var5 = (Long)ProcessHandle.current().info().totalCpuDuration().map(Duration::toNanos).orElse(-1L);
      if (this.previousCpu >= 0L && var5 >= this.previousCpu && var3 > this.previousTime) {
         double var7 = (double)100.0F * (double)(var5 - this.previousCpu) / (double)(var3 - this.previousTime) / (double)var2.availableProcessors();
         if (var7 >= (double)0.0F && var7 <= (double)100.0F) {
            var1.put("cpu", var7);
         }
      }

      this.previousTime = var3;
      this.previousCpu = var5;
   }

   Pulse(ServerCountdown var1) {
      this.plugin = var1;
      this.watch = new Watch(var1);
   }

   void start() {
      this.watch.start();
      this.interval = Math.clamp((long)this.plugin.getConfig().getInt("interval", 15), 5, 30);
      Bukkit.getScheduler().runTaskLater(this.plugin, this::sample, 40L);
   }

   void newSession() {
      this.inventory.requested = -1;
      this.worldSampled = false;
      this.watch.newSession();
   }

   void policy(String var1) {
      JsonObject var2 = JsonParser.parseString(var1).getAsJsonObject();
      if (var2.has("inventoryPage")) {
         this.inventory.requested = Math.clamp((long)var2.get("inventoryPage").getAsInt(), -1, 999);
      }

      this.watch.policy(var2);
      this.announcement.apply(var2);
      this.performance.apply(var2);
   }

   void sample() {
      double var1 = Bukkit.getAverageTickTime();
      Bukkit.getScheduler().runTaskLater(this.plugin, this::sample, 20L * (long)(var1 > (double)50.0F ? Math.min(40, this.interval * 2) : this.interval));
      Consumer<String> var3 = this.plugin.currentReporter();
      if (var3 != null && this.busy.compareAndSet(false, true)) {
         try {
            this.collect(var1, var3);
         } catch (RuntimeException var5) {
            this.busy.set(false);
            this.plugin.getLogger().warning("Skipped sample: " + var5.getClass().getSimpleName());
         }

      }
   }

   void collect(double var1, Consumer<String> var3) {
      HashMap<String, Object> var4 = new HashMap<>();
      var4.put("tps", Math.min((double)20.0F, Bukkit.getTPS()[0]));
      var4.put("mspt", var1);
      var4.put("version", Bukkit.getBukkitVersion());
      var4.put("players", Bukkit.getOnlinePlayers().size());
      var4.put("capacity", Bukkit.getMaxPlayers());
      // Player pings are inexpensive and must not disappear merely because MSPT exceeds 50.
      Bukkit.getOnlinePlayers().stream().mapToInt(Player::getPing).filter(ping -> ping >= 0)
         .average().ifPresent(ping -> var4.put("ping", ping));

      // Sample world counters at most once a minute under moderate load.
      // Keep the original severe-lag protection; the bot labels cached values.
      long worldNow = System.nanoTime();
      if (var1 <= 50.0D || (var1 <= 65.0D &&
         (!this.worldSampled || worldNow - this.lastWorldSample >= Duration.ofMinutes(1).toNanos()))) {
         var4.put("entities", Bukkit.getWorlds().stream().mapToInt(World::getEntityCount).sum());
         var4.put("chunks", Bukkit.getWorlds().stream().mapToInt(World::getChunkCount).sum());
         this.lastWorldSample = worldNow;
         this.worldSampled = true;
      }

      if (var1 <= (double)50.0F) {
         this.inventory.collect(var4);
      }

      this.watch.activity.collect(var4);
      var4.put("events", this.watch.drain());
      this.announcement.report(var4);
      this.performance.report(var4);
      Bukkit.getScheduler().runTaskAsynchronously(this.plugin, () -> {
         try {
            Runtime var3x = Runtime.getRuntime();
            var4.put("heap", (var3x.totalMemory() - var3x.freeMemory()) / 1048576L);
            var4.put("allocated", var3x.totalMemory() / 1048576L);
            var4.put("max", var3x.maxMemory() / 1048576L);
            var4.put("uptime", ManagementFactory.getRuntimeMXBean().getUptime() / 1000L);
            File var4x = this.plugin.getDataFolder();
            if (var4x.getTotalSpace() > 0L) {
               var4.put("disk", (double)100.0F * ((double)1.0F - (double)var4x.getFreeSpace() / (double)var4x.getTotalSpace()));
            }

            OperatingSystemMXBean var6 = ManagementFactory.getOperatingSystemMXBean();
            if (var6 instanceof com.sun.management.OperatingSystemMXBean var5) {
               double var16 = var5.getProcessCpuLoad();
               double var8 = var5.getCpuLoad();
               if (var16 >= (double)0.0F) {
                  var4.put("cpu", var16 * (double)100.0F);
               }

               if (var8 >= (double)0.0F) {
                  var4.put("hostCpu", var8 * (double)100.0F);
               }

               if (var5.getTotalMemorySize() > 0L) {
                  var4.put("hostRam", (double)100.0F * ((double)1.0F - (double)var5.getFreeMemorySize() / (double)var5.getTotalMemorySize()));
               }
            }

            if (!var4.containsKey("cpu")) {
               this.processLoad(var4, var3x);
            }

            long var15 = 0L;
            long var7 = 0L;

            for(GarbageCollectorMXBean var10 : ManagementFactory.getGarbageCollectorMXBeans()) {
               var15 += var10.getCollectionCount();
               var7 += var10.getCollectionTime();
               if (var10.getCollectionCount() < 0L || var10.getCollectionTime() < 0L) {
                  var15 = -1L;
                  break;
               }
            }

            if (var15 >= 0L) {
               var4.put("gc", var15);
               var4.put("gcMs", var7);
            }

            String var17 = this.gson.toJson(var4);

            for(String var11 : List.of("logs", "events", "inventory")) {
               if (var17.getBytes(StandardCharsets.UTF_8).length <= 12000) {
                  break;
               }

               var4.remove(var11);
               var17 = this.gson.toJson(var4);
            }

            var3.accept(var17);
         } finally {
            this.busy.set(false);
         }

      });
   }
}
