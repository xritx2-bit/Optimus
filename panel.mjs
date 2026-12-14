// Read-only Pterodactyl client API polling. Never log credentials or response bodies.
export function panelMonitor(env, fetcher = fetch) {
  const base = env.PANEL_URL, key = env.PANEL_API_KEY, server = env.PANEL_SERVER_ID;
  if (!base || !key || !server) return null;
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !/^[a-zA-Z0-9-]+$/.test(server))
    throw Error('Invalid panel configuration');
  const root = url.origin + '/api/client/servers/' + encodeURIComponent(server);
  let sample, limits, limitAt = 0, busy = false, healthy = false;
  const number = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  async function get(path) {
    const response = await fetcher(root + path, {
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Object.assign(Error('Panel HTTP error'), { code: 'HTTP_' + response.status });
    return (await response.json()).attributes;
  }
  return {
    async poll() {
      if (busy) return;
      busy = true;
      try {
        if (!limits || Date.now() - limitAt > 300000) {
          limits = (await get('')).limits;
          limitAt = Date.now();
        }
        const data = await get('/resources');
        const r = data.resources;
        const mib = (v) => number(v) == null ? null : v / 1048576;
        const cpu = number(r.cpu_absolute), quota = number(limits.cpu);
        const ram = mib(r.memory_bytes), memory = number(limits.memory);
        const disk = mib(r.disk_bytes), diskLimit = number(limits.disk);
        sample = { at: Date.now(), containerCpu: cpu, cpuQuota: quota || null,
          containerMiB: ram, limitMiB: memory || null, diskUsedMiB: disk, diskLimitMiB: diskLimit || null,
          cpu: cpu != null && quota > 0 ? cpu * 100 / quota : null,
          ram: ram != null && memory > 0 ? ram * 100 / memory : null,
          disk: disk != null && diskLimit > 0 ? disk * 100 / diskLimit : null,
          uptime: number(r.uptime) == null ? null : r.uptime / 1000 };
      } catch (error) {
        healthy = false;
        const code = String(error.cause?.code ?? error.code ?? error.name);
        console.warn('Optimus panel telemetry unavailable', /^[A-Za-z0-9_]+$/.test(code) ? code : 'UNKNOWN');
        return;
      }
      finally { busy = false; }
      if (!healthy) console.log('Optimus panel telemetry connected');
      healthy = true;
    },
    read() { return sample && Date.now() - sample.at <= 90000 ? sample : null; },
  };
}
export function uptimeText(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return 'N/A';
  const s = Math.floor(seconds);
  return Math.floor(s / 3600) + 'h ' + Math.floor(s % 3600 / 60) + 'm ' + s % 60 + 's';
}
