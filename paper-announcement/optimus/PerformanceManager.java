package optimus;

import com.google.gson.JsonObject;
import org.bukkit.Bukkit;
import org.bukkit.World;
import java.util.*;

final class PerformanceManager {
    private record Distances(int view, int simulation) {}
    private final Map<UUID, Distances> original = new HashMap<>();
    private String applied;
    void apply(JsonObject policy) {
        if (!Bukkit.isPrimaryThread() || !policy.has("performance")) return;
        try {
            String profile = policy.getAsJsonObject("performance").get("profile").getAsString();
            Distances limit = switch (profile) {
                case "quality" -> new Distances(12,8);
                case "balanced" -> new Distances(10,6);
                case "performance" -> new Distances(8,4);
                case "emergency" -> new Distances(5,3);
                case "restore" -> null;
                default -> throw new IllegalArgumentException("Unknown profile");
            };
            applied = null;
            for (World world : Bukkit.getWorlds()) {
                UUID id = world.getUID();
                if (limit == null) {
                    Distances saved = original.get(id);
                    if (saved != null) {
                        set(world, saved);
                        original.remove(id);
                    }
                } else {
                    Distances saved = original.computeIfAbsent(id, ignored ->
                        new Distances(world.getViewDistance(), world.getSimulationDistance()));
                    set(world, new Distances(Math.min(saved.view(),limit.view()),
                        Math.min(saved.simulation(),limit.simulation())));
                }
            }
            applied = profile;
        } catch (RuntimeException e) {
            applied = null;
        }
    }
    private void set(World world, Distances d) {
        if (world.getViewDistance() != d.view()) world.setViewDistance(d.view());
        if (world.getSimulationDistance() != d.simulation()) world.setSimulationDistance(d.simulation());
    }
    void restore() {
        if (!Bukkit.isPrimaryThread()) return;
        for (World world : Bukkit.getWorlds()) {
            Distances saved = original.get(world.getUID());
            if (saved != null) {
                set(world,saved);
                original.remove(world.getUID());
            }
        }
        applied = null;
    }
    void report(Map<String,Object> sample) {
        sample.put("performanceVersion",1);
        if (applied != null) sample.put("performanceApplied",applied);
    }
}
