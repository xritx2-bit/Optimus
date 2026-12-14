package optimus;

import com.google.gson.JsonObject;
import java.util.Map;
import java.util.UUID;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import net.kyori.adventure.text.format.TextDecoration;
import org.bukkit.Bukkit;

final class MinecraftAnnouncement {
    private String ack;
    void apply(JsonObject policy) {
        if (!policy.has("announcement")) return;
        try {
            JsonObject request = policy.getAsJsonObject("announcement");
            String id = request.get("id").getAsString();
            if (!UUID.fromString(id).toString().equals(id) || id.equals(ack)) return;
            String message = request.get("message").getAsString();
            long expires = request.get("expires").getAsLong();
            long now = System.currentTimeMillis();
            if (expires < now || expires > now + 120000 || message.isBlank()
                || message.length() > 220 || message.codePoints().anyMatch(c -> c < 32 || c == 127 || c == 167)) return;
            Component heading = Component.text("ANNOUNCEMENT", NamedTextColor.GOLD).decorate(TextDecoration.BOLD);
            Component body = Component.text(message, NamedTextColor.WHITE);
            Bukkit.getOnlinePlayers().forEach(player -> player.sendMessage(heading.append(Component.newline()).append(body)));
            ack = id;
        } catch (RuntimeException ignored) {
            // Malformed optional announcement must not interrupt existing policy.
        }
    }
    void report(Map<String, Object> sample) {
        sample.put("announcementVersion", 1);
        if (ack != null) sample.put("announcementAck", ack);
    }
}
