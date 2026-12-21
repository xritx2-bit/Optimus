import { TELEMETRY_CACHE_MS } from './panel.mjs';

// Cache only optional metrics, never player count, TPS, tick time or uptime.
// Display fallback is separate from the live sample used by automation and charts.
const optional = ['ping', 'chunks', 'entities'];
const groups = [
  ['containerCpu', 'cpuQuota', 'cpu'],
  ['containerMiB', 'limitMiB', 'ram'],
  ['diskUsedMiB', 'diskLimitMiB', 'disk'],
];
export function telemetryDisplay(now = Date.now) {
  const seen = new Map();
  return {
    accept(r) {
      for (const key of optional)
        if (Number.isFinite(r[key])) seen.set(key, {value: r[key], at: r.at});
    },
    reset() { seen.clear(); },
    read(live, panel) {
      if (!live) return null;
      const result = {...live, staleMetrics: {}};
      for (const key of optional) {
        const cached = seen.get(key);
        if (live[key] == null && cached && now() - cached.at <= TELEMETRY_CACHE_MS) {
          result[key] = cached.value;
          result.staleMetrics[key] = cached.at;
        }
      }
      if (panel && now() - panel.at <= TELEMETRY_CACHE_MS) {
        for (const group of groups) {
          // Keep each resource reading and its quota from the same source.
          if (live[group[0]] == null && Number.isFinite(panel[group[0]])) {
            for (const key of group) result[key] = panel[key];
            result.staleMetrics[group[0]] = panel.at;
          }
        }
      }
      return result;
    },
  };
}
