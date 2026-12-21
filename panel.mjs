// Read-only Pterodactyl client API polling. Never log credentials or response bodies.
export const PANEL_FRESH_MS = 90000;
export const TELEMETRY_CACHE_MS = 15 * 60000;
export function panelMonitor(env, fetcher = fetch, now = Date.now, logger = console) {
  const base = env.PANEL_URL, key = env.PANEL_API_KEY, server = env.PANEL_SERVER_ID;
  if (!base || !key || !server) return null;
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !/^[a-zA-Z0-9-]+$/.test(server))
    throw Error('Invalid panel configuration');
  const root = url.origin + '/api/client/servers/' + encodeURIComponent(server);
  let sample, limits, limitAt = 0, busy = false, healthy = false;
  let failures = 0, retryAt = 0, lastLogAt = -Infinity, lastCode;
  const number = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  async function get(path) {
    const response = await fetcher(root + path, {
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      const retry = response.headers?.get('Retry-After');
      const delay = retry == null ? 0 : /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - now();
      throw Object.assign(Error('Panel HTTP error'), { code: 'HTTP_' + response.status, delay });
    }
    const data = (await response.json()).attributes;
    if (!data || typeof data !== 'object') throw Object.assign(Error('Panel data unavailable'), {code: 'INVALID_DATA'});
    return data;
  }
  return {
    async poll() {
      if (busy || now() < retryAt) return;
      busy = true;
      try {
        if (!limits || now() - limitAt > 300000) {
          const candidate = (await get('')).limits;
          if (!candidate || typeof candidate !== 'object') throw Object.assign(Error('Panel limits unavailable'), {code: 'INVALID_LIMITS'});
          limits = candidate;
          limitAt = now();
        }
        const data = await get('/resources');
        const r = data.resources;
        if (!r || typeof r !== 'object' || ![r.cpu_absolute, r.memory_bytes, r.disk_bytes].some(v => number(v) != null))
          throw Object.assign(Error('Panel resources unavailable'), {code: 'INVALID_RESOURCES'});
        const mib = (v) => number(v) == null ? null : v / 1048576;
        const cpu = number(r.cpu_absolute), quota = number(limits.cpu);
        const ram = mib(r.memory_bytes), memory = number(limits.memory);
        const disk = mib(r.disk_bytes), diskLimit = number(limits.disk);
        sample = { at: now(), containerCpu: cpu, cpuQuota: quota || null,
          containerMiB: ram, limitMiB: memory || null, diskUsedMiB: disk, diskLimitMiB: diskLimit || null,
          cpu: cpu != null && quota > 0 ? cpu * 100 / quota : null,
          ram: ram != null && memory > 0 ? ram * 100 / memory : null,
          disk: disk != null && diskLimit > 0 ? disk * 100 / diskLimit : null,
          uptime: number(r.uptime) == null ? null : r.uptime / 1000 };
        if (!healthy) logger.log('Optimus panel telemetry connected');
        healthy = true;
        failures = 0;
        retryAt = 0;
        lastCode = undefined;
      } catch (error) {
        healthy = false;
        failures++;
        const raw = String(error?.cause?.code ?? (error?.name === 'TimeoutError' ? 'TIMEOUT' : error?.code ?? error?.name));
        const code = /^[A-Za-z0-9_]+$/.test(raw) ? raw : 'UNKNOWN';
        const backoff = Math.min(300000, 30000 * 2 ** Math.min(failures - 1, 4));
        retryAt = now() + Math.max(backoff, Number.isFinite(error?.delay) ? Math.min(3600000, error.delay) : 0);
        if (code !== lastCode || now() - lastLogAt >= 300000) {
          logger.warn('Optimus panel telemetry unavailable', code, 'retry in', Math.ceil((retryAt - now()) / 1000) + 's');
          lastLogAt = now();
          lastCode = code;
        }
      } finally { busy = false; }
    },
    read() { return healthy && sample && now() - sample.at <= PANEL_FRESH_MS ? sample : null; },
    cached() { return sample && now() - sample.at <= TELEMETRY_CACHE_MS ? sample : null; },
  };
}
export function uptimeText(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return 'N/A';
  const s = Math.floor(seconds);
  return Math.floor(s / 3600) + 'h ' + Math.floor(s % 3600 / 60) + 'm ' + s % 60 + 's';
}
