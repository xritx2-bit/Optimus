package optimus;
import com.google.gson.JsonObject;
import java.util.*;
import org.bukkit.*;
final class PerformanceManager {
 private record Distances(int view,int simulation){}
 private final Map<UUID,Distances> original=new HashMap<>();
 private String applied;
 void apply(JsonObject policy){
  if(!Bukkit.isPrimaryThread()||!policy.has("performance"))return;
  try {
   String profile=policy.getAsJsonObject("performance").get("profile").getAsString();
   Distances limit=switch(profile){case "quality"->new Distances(12,8);case "balanced"->new Distances(10,6);case "performance"->new Distances(8,4);case "emergency"->new Distances(5,3);case "restore"->null;default->throw new IllegalArgumentException();};
   applied=null;
   for(World w:Bukkit.getWorlds()){
    UUID id=w.getUID();
    if(limit==null){Distances d=original.get(id);if(d!=null){set(w,d);original.remove(id);}}
    else {Distances d=original.computeIfAbsent(id,k->new Distances(w.getViewDistance(),w.getSimulationDistance()));set(w,new Distances(Math.min(d.view(),limit.view()),Math.min(d.simulation(),limit.simulation())));}
   } applied=profile;
  }catch(RuntimeException e){applied=null;}
 }
 private void set(World w,Distances d){if(w.getViewDistance()!=d.view())w.setViewDistance(d.view());if(w.getSimulationDistance()!=d.simulation())w.setSimulationDistance(d.simulation());}
 void report(Map<String,Object> sample){sample.put("performanceVersion",1);if(applied!=null)sample.put("performanceApplied",applied);}
}
