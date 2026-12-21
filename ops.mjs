import { performanceController } from './performance.mjs';
import { randomUUID } from 'node:crypto';
import { panelMonitor, uptimeText } from './panel.mjs';
import { telemetryDisplay } from './telemetry.mjs';
import { card, dashboard, response } from './cards.mjs';
import { readInput } from './fields.mjs';
import { provision, bundles } from './provision.mjs';
import { pluginWatch } from './plugin-health.mjs';
import { inventory } from './inventory.mjs';
import { controls } from './controls.mjs';
import { groups, general } from './groups.mjs';
import { renderChart } from './render.mjs';
import { readFile, writeFile, rename } from 'node:fs/promises';
export const spans = { '15m': 900, '1h': 3600, '6h': 21600, '24h': 86400, '7d': 604800 };
const keys =
  'cpu hostCpu hostRam tps mspt heap allocated max players capacity ping chunks entities uptime disk gc gcMs containerCpu processCoreCpu cpuQuota sampleSeconds containerMiB limitMiB diskUsedMiB diskLimitMiB'.split(
    ' ',
  );
const id = (v) => typeof v === 'string' && /^\d{17,20}$/.test(v);
const uuid = (v) => /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const silent = { parse: [] };
export function chart(history, range = '1h') {
  const now = Date.now(),
    span = spans[range] * 1000;
  if (!Object.hasOwn(spans, range)) throw Error('Unknown range');
  const rows = history
    .filter((r) => r.at >= now - span)
    .map(({ at, cpu, ram, tps, mspt, players, ping, container }) => ({ at, cpu: container ? cpu : null, ram: container ? ram : null, tps, mspt, players, ping }));
  return renderChart({ rows, now, span, range });
}
export const channels =
  'news updates status bridge vitals history suspicious mining system maintenance control joins chat punishments security'.split(
    ' ',
  );
const defaults = { refresh: 60, days: 7, warn: 75, red: 90, high: 80, critical: 90, cooldown: 300 };
function valid(c) {
  if (
    !c ||
    !Array.isArray(c.trusted) ||
    ![c.settings, c.channels, c.access].every((v) => v && typeof v === 'object' && !Array.isArray(v))
  )
    return false;
  const { refresh, days, warn, red, high, critical, cooldown } = c.settings;
  return (
    Object.keys(defaults).every((k) => Number.isSafeInteger(c.settings[k])) &&
    Object.keys(c.settings).every((k) => Object.hasOwn(defaults, k)) &&
    refresh >= 30 &&
    refresh <= 3600 &&
    days >= 1 &&
    days <= 7 &&
    warn > 0 &&
    warn < red &&
    red <= 100 &&
    high >= 60 &&
    high < critical &&
    critical <= 100 &&
    cooldown >= 60 &&
    cooldown <= 86400 &&
    Object.entries(c.channels).every(([k, v]) => channels.includes(k) && id(v)) &&
    Object.entries(c.access).every(([k, v]) => id(k) && ['admin', 'mod', 'viewer'].includes(v)) &&
    c.trusted.length <= 100 &&
    c.trusted.every(uuid) &&
    (!c.role || id(c.role)) &&
    typeof c.mining === 'boolean' &&
    typeof c.external === 'boolean'
  );
}
export async function openOps(env) {
  const guild = env.DISCORD_GUILD_ID,
    owners = env.OPTIMUS_OWNERS.split(',').map((v) => v.trim());
  if (!owners.every(id) || !id(guild)) throw Error('Invalid IDs');
  const path = 'optimus-' + guild + '.json';
  let c = {
    channels: { ...(env.DISCORD_CHANNEL_ID ? { news: env.DISCORD_CHANNEL_ID } : {}) },
    settings: { ...defaults },
    access: {},
    trusted: [],
    external: false,
    mining: false,
    posts: {},
    cases: [],
    audit: [],
    history: [],
  };
  try {
    c = JSON.parse(await readFile(path, 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  if (
    !valid(c) ||
    c.role === guild ||
    !Array.isArray(c.history) ||
    !Array.isArray(c.cases) ||
    !Array.isArray(c.audit) ||
    !c.posts ||
    typeof c.posts !== 'object' ||
    Array.isArray(c.posts) ||
    c.history.length > 45000 ||
    c.cases.length > 200 ||
    c.audit.length > 300 ||
    Object.hasOwn(c.access, guild)
  )
    throw Error('Invalid settings');
  let writing = Promise.resolve(),
    dirty = false;
  async function persist(record) {
    await writeFile(path + '.tmp', JSON.stringify(record), { mode: 0o600, flush: true });
    await rename(path + '.tmp', path);
  }
  function save() {
    dirty = true;
    writing = writing
      .catch(() => {})
      .then(async () => {
        if (!dirty) return;
        dirty = false;
        await persist(c);
      });
    return writing;
  }
  let client,
    linked = false,
    last,
    lost = false,
    since,
    refreshing = false,
    next = 0,
    rendering;
  function state() {
    if (!linked) return lost ? 'Connection lost' : 'Offline · no bridge';
    if (Date.now() - (last?.at ?? since) > 90000) return 'Unresponsive';
    if (!last) return 'Starting · waiting for sample';
    if (c.restart > Date.now()) return 'Restart scheduled';
    return 'Online';
  }
  const status = () => {
    const observed = live()?.maintenanceState;
    if (observed === 'active' || c.window) return 'Maintenance / ' + state();
    if (observed === 'unknown') return 'Maintenance state unknown / ' + state();
    return state();
  };
  let panel;
  try { panel = panelMonitor(env); } catch { console.warn('Optimus panel configuration invalid'); }
  const telemetry = telemetryDisplay();
  const live = () => {
    if (!linked || !last || Date.now() - last.at > 90000) return null;
    const sample = panel?.read();
    if (!sample) return last;
    const { at, ...resources } = sample;
    // Do not replace a valid bridge metric with a missing panel field.
    const combined = { ...last };
    for (const group of [['containerCpu','cpuQuota','cpu'], ['containerMiB','limitMiB','ram'], ['diskUsedMiB','diskLimitMiB','disk']]) {
      if (resources[group[0]] != null)
        for (const key of group) combined[key] = resources[key];
    }
    return { ...combined, uptime: last.uptime ?? resources.uptime };
  };
  const display = () => telemetry.read(live(), panel?.cached());
  const announcement = env.OPTIMUS_ANNOUNCEMENT_CHANNEL_ID?.trim();
  const monitoring = env.OPTIMUS_MONITORING_CHANNEL_ID?.trim();
  if ((announcement && !id(announcement)) || (monitoring && !id(monitoring)) ||
      (announcement && announcement === monitoring)) throw Error('Invalid channel routing');
  const route = (key) => key === 'news' ? announcement || c.channels.news :
    ['status', 'vitals', 'history', 'bridge', 'chat', 'joins', 'updates'].includes(key)
      ? monitoring || c.channels[key] : c.channels[key];
  async function channel(key) {
    const target = route(key);
    if (key !== 'news' && announcement && target === announcement) return;
    if (key === 'news' && monitoring && target === monitoring) return;
    if (!target || !client?.isReady()) return;
    const ch = await client.channels.fetch(target);
    if (ch?.guildId !== guild || ch.type !== 0 || target !== route(key)) return;
    if (
      !['news', 'updates', 'status', 'bridge'].includes(key) && !(monitoring && target === monitoring && ['vitals', 'history', 'chat', 'joins'].includes(key)) &&
      ch.permissionsFor(ch.guild.roles.everyone)?.has('ViewChannel') !== false
    )
      return;
    return ch;
  }
  async function post(key, payload, persist = false) {
    const ch = await channel(key);
    if (!ch) return false;
    const body = { allowedMentions: silent, ...payload };
    if (persist && c.posts[key]?.channel === ch.id) {
      try {
        await ch.messages.edit(c.posts[key].id, body);
        return true;
      } catch (e) {
        if (e.code !== 10008) throw e;
      }
    }
    const message = await ch.send(body);
    if (persist) {
      c.posts[key] = { channel: ch.id, id: message.id };
      await save();
    }
    return true;
  }
  const operationWarnings = new Map();
  const safe = (p) => p.catch((e) => {
    const raw = String(e?.code ?? e?.name ?? 'UNKNOWN');
    const code = /^[A-Za-z0-9_]+$/.test(raw) ? raw : 'UNKNOWN';
    const now = Date.now();
    if (now - (operationWarnings.get(code) ?? -Infinity) >= 300000) {
      if (operationWarnings.size >= 64) operationWarnings.clear();
      operationWarnings.set(code, now);
      console.error('Optimus operation failed', code, '(repeated errors suppressed for 5m)');
    }
  });
  const n = (v) => (v == null ? 'N/A' : String(Math.round(v * 100) / 100));
  function report() {
    const r = display();
    if (!r) return status();
    const bar = (v) =>
      v == null
        ? 'N/A'
        : '█'.repeat(Math.max(0, Math.min(10, Math.round(v / 10)))) + '░'.repeat(10 - Math.max(0, Math.min(10, Math.round(v / 10)))) + ' ' + n(v) + '%';
    return [
      status() + ' · ' + r.version,
      'Container CPU ' + bar(r.cpu) + ' · ' + n(r.containerCpu) + '% / ' + n(r.cpuQuota) + '%',
      'Container RAM ' + bar(r.ram) + ' · ' + n(r.containerMiB == null ? null : r.containerMiB / 1024) + ' / ' + n(r.limitMiB == null ? null : r.limitMiB / 1024) + ' GiB',
      'Container disk ' + bar(r.disk),
      'TPS ' + n(r.tps) + ' / 20   •   MSPT ' + n(r.mspt),
      'Players ' + r.players + ' / ' + n(r.capacity) + '   •   Mean ping ' + n(r.ping) + ' ms',
      'Chunks ' + n(r.chunks) + '   •   Entities ' + n(r.entities),
      'Server uptime ' + uptimeText(r.uptime),
      ...(Object.keys(r.staleMetrics).length ? ['Cached readings: ' + Object.entries(r.staleMetrics).map(([key, at]) => key + ' <t:' + Math.floor(at / 1000) + ':R>').join(', ')] : []),
    ].join('\n');
  }
  async function plot(range) {
    if (rendering) return 'Chart generation busy. Retry shortly.';
    try {
      rendering = chart(c.history, range);
      const embed = card('Performance history', 'Last ' + range + '   ·   Minecraft server metrics');
      embed.image = { url: 'attachment://everfall.png' };
      return { embeds: [embed], files: [{ attachment: await rendering, name: 'everfall.png' }] };
    } finally {
      rendering = null;
    }
  }
  function prune() {
    const cut = Date.now() - c.settings.days * 86400000;
    if (c.history[0]?.at < cut) {
      const keep = c.history.findIndex((row) => row.at >= cut);
      c.history.splice(0, keep < 0 ? c.history.length : keep);
    }
  }
  const performance = performanceController();
  let performanceCapable = false, appliedProfile = null;
  const outgoing = [];
  let pendingAnnouncement, announcementCapable = false;
  let nextRelay = 0,
    nextWarning = 0;
  const relayEnabled = () => env.OPTIMUS_RELAY === 'true' && !!route('bridge');
  async function refresh() {
    if (refreshing || Date.now() < next) return 'Refresh already scheduled';
    refreshing = true;
    next = Date.now() + c.settings.refresh * 1000;
    try {
      prune();
      const r = live(),
        load = Math.max(r?.cpu ?? 0, r?.ram ?? 0);
      if (r && c.channels.system)
        await safe(
          watch.notify(
            (content) => post('system', { embeds: [card('Plugin health', content, [], 0xffbb58)] }),
            Date.now(),
            c.settings.cooldown * 1000,
          ),
        );
      const color =
        !r || load >= c.settings.red || r.mspt >= 50
          ? 0xeb5965
          : load >= c.settings.warn || r.tps < 19
            ? 0xffbf55
            : 0x4fd69b;
      if (c.channels.system && color === 0xeb5965 && Date.now() > nextWarning) {
        nextWarning = Date.now() + c.settings.cooldown * 1000;
        await safe(
          post('system', {
            embeds: [{ ...dashboard(display(), status(), c.settings), title: r ? 'Performance alert' : 'Survival telemetry unavailable', color: r ? 0xf46680 : 0xffbb58 }],
          }),
        );
      }
      await safe(
        post('status', { content: '', embeds: [dashboard(display(), status(), c.settings, '', true)] }, true),
      );
      await safe(post('vitals', { content: '', embeds: [dashboard(display(), status(), c.settings)] }, true));
      if (route('history') && !rendering)
        await safe(plot('1h').then((result) => post('history', { attachments: [], ...result }, true)));
      await save();
      return 'Refresh cycle finished';
    } finally {
      refreshing = false;
    }
  }
  function tier(score) {
    return score >= c.settings.critical ? 3 : score >= c.settings.high ? 2 : 1;
  }
  let lastNotification = 0;
  function evidence(e, r) {
    const kind = e.kind === 'external' ? 'external' : 'mining';
    if (
      !c[kind] ||
      !uuid(e.uuid) ||
      c.trusted.includes(e.uuid) ||
      !Number.isInteger(e.score) ||
      e.score < 60 ||
      e.score > 100 ||
      r.tps < 19 ||
      r.mspt > 45 ||
      typeof e.details !== 'string' ||
      e.details.length > 650
    )
      return;
    if (
      c.cases.some(
        (a) =>
          a.uuid === e.uuid &&
          a.kind === kind &&
          tier(a.score) >= tier(e.score) &&
          r.at - a.at < c.settings.cooldown * 1000,
      )
    )
      return;
    const item = {
      kind,
      uuid: e.uuid,
      score: e.score,
      details: e.details,
      at: r.at,
      tps: r.tps,
      mspt: r.mspt,
      id: r.at + '-' + c.serial++,
    };
    c.cases.unshift(item);
    c.cases.length = Math.min(200, c.cases.length);
    if (item.score < c.settings.high || r.at - lastNotification < 5000) return;
    lastNotification = r.at;
    const role = item.score >= c.settings.critical && c.role !== guild && c.role;
    safe(
      post(kind === 'external' ? 'suspicious' : 'mining', {
        components: controls(item.id),
        content:
          (role ? '<@&' + role + '> ' : '') +
          kind +
          ' review · ' +
          item.score +
          '/100 · case ' +
          item.id +
          ' · /security evidence',
        allowedMentions: { parse: [], roles: role ? [role] : [] },
      }),
    );
  }
  c.serial ??= 1;
  const watch = pluginWatch({ delivery: env.OPTIMUS_MONITOR_DELIVERY === 'true' });
  const plugins = inventory(watch.update, watch.reset);
  function accept(data) {
    const r = { at: Date.now() };
    for (const k of keys)
      if (data[k] != null) {
        if (
          !Number.isFinite(data[k]) ||
          data[k] < 0 ||
          data[k] > 1e13 ||
          (['cpu', 'disk', 'hostCpu', 'hostRam'].includes(k) && data[k] > 100)
        )
          throw Error();
        r[k] = data[k];
      }
    if (
      !Number.isInteger(r.players) ||
      !(r.tps <= 20) ||
      r.mspt == null ||
      typeof data.version !== 'string' ||
      data.version.length > 128 ||
      r.heap > r.max
    )
      throw Error();
    plugins.accept(data.inventory);
    r.version = data.version;
    if (['active', 'inactive', 'unknown'].includes(data.maintenanceState))
      r.maintenanceState = data.maintenanceState;
    r.cpu = r.containerCpu != null && r.cpuQuota > 0 ? 100 * r.containerCpu / r.cpuQuota : null;
    r.ram = r.containerMiB != null && r.limitMiB > 0 ? 100 * r.containerMiB / r.limitMiB : null;
    r.disk = r.diskUsedMiB != null && r.diskLimitMiB > 0 ? 100 * r.diskUsedMiB / r.diskLimitMiB : null;
    last = r;
    telemetry.accept(r);
    performanceCapable = data.performanceVersion === 1;
    if (performanceCapable) {
      performance.sample(live());
      if (['quality','balanced','performance','emergency','restore'].includes(data.performanceApplied) && appliedProfile !== data.performanceApplied) {
        appliedProfile = data.performanceApplied;
        safe(post('status', { embeds: [card('Performance mode', 'Minecraft applied: ' + appliedProfile)] }));
      }
    }
    announcementCapable = data.announcementVersion === 1;
    if (pendingAnnouncement && data.announcementAck === pendingAnnouncement.id) {
      pendingAnnouncement.resolve('Broadcast confirmed by Minecraft.');
      pendingAnnouncement = undefined;
    }
    if (!c.history.length || r.at - c.history.at(-1).at >= 14500) {
      const metrics = live() ?? r;
      c.history.push(
        { ...Object.fromEntries(['at', 'cpu', 'ram', 'tps', 'mspt', 'players', 'ping'].map((k) => [k, metrics[k]])), container: true },
      );
      prune();
    }
    if (c.version !== r.version) {
      if (c.version && route('updates'))
        safe(post('updates', { content: 'Minecraft server updated to ' + r.version }));
      c.version = r.version;
    }
    const batches = new Map();
    for (const entry of (data.logs ?? []).slice(0, 5)) {
      if (
        typeof entry?.text !== 'string' ||
        entry.text.length > 180 ||
        !['joins', 'punishments', 'bridge'].includes(entry.type)
      )
        continue;
      if (entry.type === 'bridge' && !relayEnabled()) continue;
      const line = entry.text.replace(/[\r\n]/g, ' ');
      for (const key of entry.type === 'bridge' ? ['bridge', 'chat'] : [entry.type]) {
        if (!batches.has(key)) batches.set(key, []);
        batches.get(key).push(line);
      }
    }
    for (const [key, lines] of batches) safe(post(key, { content: lines.join('\n') }));
    if (env.OPTIMUS_MAINTENANCE_EVENTS === 'true' && !maintenanceBusy) {
      const start = r.maintenanceState === 'active' && !c.window;
      const end = r.maintenanceState === 'inactive' && c.window && c.automatic;
      if (start || end) {
        const action = start ? 'start' : 'end';
        safe(
          announce(
            action,
            '',
            async () => {
              c.audit.unshift([Date.now(), 'Maintenance API', 'maintenance', action]);
              c.audit.length = Math.min(c.audit.length, 300);
              await save();
            },
            true,
          ),
        );
      }
    }
    if (
      env.OPTIMUS_MAINTENANCE_EVENTS === 'true' &&
      uuid(data.request) &&
      data.request !== c.ack &&
      ['start', 'end'].includes(data.maintenance) &&
      !maintenanceBusy
    ) {
      safe(
        announce(data.maintenance, '', async () => {
          c.ack = data.request;
          c.audit.unshift([Date.now(), 'Paper', 'maintenance', data.maintenance]);
          c.audit.length = Math.min(300, c.audit.length);
          await save();
        }).then(async (result) => {
          if (result === 'No change') {
            c.ack = data.request;
            await save();
          }
        }),
      );
    }
    for (const event of (data.events ?? []).slice(0, 6)) evidence(event, r);
  }

  function access(i) {
    if (i.guildId !== guild) return 0;
    const uid = i.user.id;
    const roles = Array.isArray(i.member?.roles)
      ? i.member.roles
      : [...(i.member?.roles?.cache?.keys() ?? [])];
    return owners.includes(uid)
      ? 4
      : Math.max(
          0,
          ...[uid, ...roles.filter((x) => x !== guild)].map(
            (x) => ({ viewer: 1, mod: 2, admin: 3 })[c.access[x]] ?? 0,
          ),
        );
  }
  let maintenanceBusy = false;
  async function announce(action, value, audit, automatic = false) {
    if (maintenanceBusy) return 'Announcement pending';
    if (action === 'notice' && !value) return 'Provide message';
    if ((action === 'start' && c.window) || (action === 'end' && !c.window)) return 'No change';
    if (action === 'end' && !live()) return 'Wait for fresh telemetry before announcing availability';
    if (
      action === 'end' &&
      (live()?.maintenanceState === 'active' ||
        live()?.maintenanceState === 'unknown' ||
        (c.automatic && live()?.maintenanceState !== 'inactive'))
    )
      return 'Wait for confirmed inactive Maintenance status';
    const [reason, eta] = value.split('|');
    const role = env.MAINTENANCE_ROLE_ID?.trim();
    const mention = announcement && id(role) && role !== guild ? '<@&' + role + '>' : '';
    const allowedMentions = { parse: [], roles: mention ? [role] : [] };
    const duration = (input) => {
      const trimmed = input?.trim();
      if (!trimmed) return 'Not specified';
      if (/^\d+$/.test(trimmed)) {
        const seconds = Number(trimmed);
        if (!Number.isSafeInteger(seconds)) return trimmed;
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const rest = seconds % 60;
        return [hours && hours + 'h', minutes && minutes + 'm', rest && rest + 's']
          .filter(Boolean)
          .join(' ') || '0s';
      }
      return trimmed;
    };
    const started = action === 'start';
    const content = action === 'notice' ? value : mention || undefined;
    const embed = action === 'notice' ? [] : [{
      color: started ? 0xF59E0B : 0x22C55E,
      title: started ? '🛠️ Everfall SMP • Maintenance' : '🌸 Everfall SMP • Back Online',
      description: started
        ? 'Our server is currently undergoing maintenance. Thanks for your patience!'
        : 'Maintenance is complete! The server is ready to welcome you back.',
      fields: started
        ? [
            { name: 'Status', value: '🟠 Under maintenance', inline: true },
            { name: 'Estimated duration', value: duration(eta), inline: true },
            { name: 'Reason', value: reason?.trim() || 'Scheduled maintenance', inline: false },
            { name: 'Server connection', value: live()?.maintenanceState === 'active'
              ? 'Online · access restricted' : state() + ' · access may be limited', inline: false },
          ]
        : [{ name: 'Status', value: '🟢 Available', inline: true }],
      timestamp: new Date().toISOString(),
      footer: { text: 'Everfall SMP • Optimus' },
    }];
    const payload = action === 'notice'
      ? { embeds: [{ title: 'ANNOUNCEMENT', description: value, color: 0x4fd69b, footer: { text: 'Everfall SMP • Official Announcement' }, timestamp: new Date().toISOString() }], allowedMentions: silent }
      : { content, embeds: embed, allowedMentions };
    maintenanceBusy = true;
    try {
      if (!(await post('news', payload))) return 'Check news channel';
      if (action !== 'notice') {
        c.window = started ? 'Maintenance started' : null;
        c.automatic = automatic && started;
      }
      await audit();
      // Do not send the role ping twice when both destinations are configured.
      const maintenancePayload = { ...payload, content: action === 'notice' ? value : undefined,
        allowedMentions: silent };
      if (action !== 'notice') {
        if (monitoring) await safe(post('status', maintenancePayload));
        else await safe(post('maintenance', maintenancePayload));
      }
      return 'Posted';
    } finally {
      maintenanceBusy = false;
    }
  }
  let settingUp = false;
  async function run(i) {
    const name = i.commandName,
      action = i.options.getSubcommand(false),
      value = readInput(i, action);
    const [k, v, ...more] = value.split(/\s+/);
    const uid = i.user.id;
    if (i.guildId !== guild) return 'Wrong guild';
    const level = access(i);
    const r = live();
    if (name === 'relay') {
      if (!relayEnabled() || !r || i.channelId !== c.channels.bridge) return 'Relay unavailable here';
      if (
        !value ||
        value.length > 130 ||
        value.startsWith('/') ||
        outgoing.length >= 5 ||
        Date.now() < nextRelay
      )
        return 'Relay busy or invalid';
      nextRelay = Date.now() + 5000;
      const line = (i.user.username + ' > ' + value).replace(/[\r\n?]/g, ' ');
      outgoing.push(line);
      safe(post('chat', { content: '[Discord] ' + line }));
      return 'Queued for Minecraft';
    }
    if (general.includes(name))
      return {
        help: 'Public /status /players /serverinfo /uptime /ping. Staff /monitor history range:15m|1h|6h|24h|7d, /security evidence case_id:case-id. Admin /maintenance start reason and eta. Owner /optimus setup.',
        status: status(),
        players: r ? r.players + ' / ' + n(r.capacity) : status(),
        serverinfo: r?.version ?? status(),
        uptime: r ? 'Server ' + uptimeText(r.uptime) : status(),
        ping: 'Gateway ' + (client?.ws.ping >= 0 ? client.ws.ping + ' ms' : 'N/A'),
      }[name];
    if (!groups[name]?.split(' ').includes(action)) return 'Unknown action';
    if (name === 'maintenance' && action === 'status') return status() + ' ' + (c.window ?? '');
    if (level < { monitor: 1, security: 2, maintenance: 3, optimus: 4 }[name]) return 'Access denied';
    if (name === 'optimus' && ['presence', 'activity', 'profile'].includes(action)) {
      if (!owners.includes(uid)) return 'Access denied';
      if (!client?.isReady()) return 'Discord client not ready';
      if (action === 'profile') {
        if (!value || value.length > 400) return 'Invalid description';
        await client.application.edit({ description: value });
        return 'Application description updated';
      }
      return writing = writing.catch(() => {}).then(async () => {
        const p = { status: 'online', activities: [], ...c.botPresence };
        if (action === 'presence') {
          if (!['online', 'idle', 'dnd', 'invisible'].includes(value)) return 'Invalid status';
          p.status = value;
        } else {
          const types = { playing: 0, listening: 2, watching: 3, custom: 4 };
          const body = value.slice(k.length).trim();
          if (k === 'clear') p.activities = [];
          else {
            if (!Object.hasOwn(types, k) || !body || body.length > 128) return 'Invalid activity';
            p.activities = [k === 'custom' ? { name: 'Custom Status', type: 4, state: body } : { name: body, type: types[k] }];
          }
        }
        await persist({ ...c, botPresence: p });
        c.botPresence = p;
        client.user.setPresence(p);
        return 'Discord presence saved';
      });
    }
    if (name === 'monitor') {
      if (action === 'history')
        return Object.hasOwn(spans, value || '1h') ? plot(value || '1h') : 'Unknown range';
      if (action === 'refresh') return refresh();
      if (r && action === 'cpu') {
        const lines = [];
        if (r.containerCpu != null)
          lines.push(
            'Container CPU   ' +
              n(r.containerCpu) +
              '%' +
              (r.cpuQuota
                ? ' / ' + n(r.cpuQuota) + '%   ·   ' + n((100 * r.containerCpu) / r.cpuQuota) + '% of quota'
                : '') +
              (r.sampleSeconds ? '   ·   ' + n(r.sampleSeconds) + ' s average' : ''),
          );
        return lines.join('\n') || 'Container CPU unavailable';
      }
      if (r && action === 'ram')
        return r.containerMiB == null ? 'Container RAM unavailable' :
          n(r.containerMiB / 1024) + ' GiB / ' + n(r.limitMiB == null ? null : r.limitMiB / 1024) + ' GiB · ' + n(r.ram) + '%';
      return r && ['cpu', 'ram', 'tps', 'mspt'].includes(action)
        ? action + ' ' + n(r[action]) + (['ram', 'cpu'].includes(action) ? '%' : '')
        : report();
    }
    function audit() {
      if (name === 'security' && action !== 'evidence')
        safe(post('security', { content: 'Case ' + k + ' \u00b7 ' + action + ' \u00b7 staff ' + uid }));
      c.audit.unshift([Date.now(), uid, name, action, value.slice(0, 100)]);
      c.audit.length = Math.min(300, c.audit.length);
      return save();
    }
    if (name === 'maintenance') return announce(action, value, audit);
    if (name === 'optimus' && action === 'performance') {
      if (value === 'status') return JSON.stringify({ ...performance.state(), applied: appliedProfile, compatible: performanceCapable && !!r });
      if (!r || !performanceCapable) return 'Performance control unavailable: compatible Paper bridge required.';
      if (!performance.select(value)) return 'Invalid performance mode';
      await audit();
      return 'Requested ' + value + '; check status for Minecraft acknowledgement.';
    }
    if (name === 'optimus' && action === 'announce') {
      if (!r || !announcementCapable) return 'Minecraft announcement unavailable: install the compatible bridge and wait for telemetry.';
      if (!value || value.length > 220 || /[\x00-\x1f\x7f§]/u.test(value)) return 'Invalid announcement text';
      if (pendingAnnouncement) return 'Wait for the previous announcement';
      const request = { id: randomUUID(), message: value, expires: Date.now() + 90000 };
      const result = new Promise(resolve => { pendingAnnouncement = { ...request, resolve }; });
      const timer = setTimeout(() => {
        if (pendingAnnouncement?.id === request.id) {
          pendingAnnouncement.resolve('Delivery not confirmed. Check Minecraft before retrying.');
          pendingAnnouncement = undefined;
        }
      }, 90000);
      timer.unref();
      try { await audit(); return await result; } finally { clearTimeout(timer); if (pendingAnnouncement?.id === request.id) pendingAnnouncement = undefined; }
    }
    if (name === 'security') {
      if (action === 'status')
        return 'Mining policy ' + c.mining + ' · cases ' + c.cases.length + ' · ' + status();
      if (['note', 'dismiss', 'falsepositive', 'evidence'].includes(action)) {
        const a = c.cases.find((x) => x.id === k);
        if (!a) return 'Unknown case';
        if (action === 'note') a.note = value.slice(k.length).trim();
        else if (action !== 'evidence') a.resolution = action;
        await audit();
        return JSON.stringify(a);
      }
      const filter = action === 'history' ? (c.cases.find((a) => a.id === value)?.uuid ?? value) : value;
      return (
        c.cases
          .filter((a) =>
            action === 'mining'
              ? a.kind === 'mining'
              : action === 'alerts'
                ? a.score >= c.settings.high && !a.resolution
                : !filter || a.uuid === filter || a.details.startsWith(filter + ' '),
          )
          .slice(0, 8)
          .map((a) => a.id + ' ' + a.uuid + ' ' + a.score + ' ' + (a.resolution ?? 'open'))
          .join('\n') || 'No matching cases'
      );
    }
    if (action === 'setup') {
      if (settingUp) return 'Setup already in progress';
      settingUp = true;
      try {
        const roleId = i.options.get?.('staff')?.value;
        const requested = i.options.get?.('access')?.value;
        if (requested && !roleId) return 'Select a staff role before choosing access.';
        if (roleId && (!id(roleId) || roleId === guild)) return 'Select a staff role other than @everyone.';
        const tier = requested ?? c.access[roleId] ?? 'viewer';
        if (!['viewer', 'mod', 'admin'].includes(tier)) return 'Invalid staff access level.';
        const message = await provision(
          client,
          guild,
          uid,
          value,
          c.channels,
          async (key, target) => {
            writing = writing
              .catch(() => {})
              .then(async () => {
                if (c.channels[key]) throw Error('Channel changed during setup');
                const entry = [Date.now(), uid, name, action, key + ' ' + target];
                const updated = { ...c.channels, [key]: target };
                const audit = [entry, ...c.audit].slice(0, 300);
                if (!valid({ ...c, channels: updated })) throw Error('Invalid channel');
                await persist({ ...c, channels: updated, audit });
                c.channels[key] = target;
                c.audit.unshift(entry);
                c.audit.length = Math.min(c.audit.length, 300);
              });
            await writing;
          },
          roleId,
        );
        if (roleId && /^(Configured |All channels)/.test(message)) {
          writing = writing
            .catch(() => {})
            .then(async () => {
              const entry = [Date.now(), uid, name, action, 'staff ' + roleId + ' ' + tier];
              const access = { ...c.access, [roleId]: tier };
              await persist({ ...c, access, audit: [entry, ...c.audit].slice(0, 300) });
              c.access = access;
              c.audit.unshift(entry);
              c.audit.length = Math.min(c.audit.length, 300);
            });
          await writing;
        }
        return (
          message +
          (c.channels.bridge && env.OPTIMUS_RELAY !== 'true'
            ? ' Enable OPTIMUS_RELAY=true on the bot to use relay.'
            : '')
        );
      } catch (e) {
        console.warn('Setup paused', e.code ?? e.name);
        return 'Setup paused. Check channel permissions and storage, then repeat the same mode. Saved channels are retained.';
      } finally {
        settingUp = false;
      }
    }
    if (action === 'audit') return JSON.stringify(c.audit.slice(0, 8));
    if (action === 'plugins')
      return live() ? (value === 'changes' ? watch.show() : plugins.show(value)) : state();
    if (action === 'diagnostics')
      return report() + (live() ? '\n' + watch.summary() : '') + ' · samples ' + c.history.length;
    if (action === 'permissions') return JSON.stringify(c.access);
    if (action !== 'reload' && !value)
      return JSON.stringify({
        channels: c.channels,
        settings: c.settings,
        external: c.external,
        mining: c.mining,
        role: c.role,
        trusted: c.trusted,
      });

    // Serialize owner mutations with telemetry snapshots. Publish only durable grants.
    writing = writing
      .catch(() => {})
      .then(async () => {
        const fields = ['settings', 'channels', 'access', 'trusted', 'external', 'mining', 'role'];
        const source = action === 'reload' ? JSON.parse(await readFile(path, 'utf8')) : c;
        if (!valid(source) || source.role === guild || Object.hasOwn(source.access, guild))
          return 'Invalid configuration';
        const d = structuredClone(Object.fromEntries(fields.map((key) => [key, source[key]])));
        if (action !== 'reload') {
          const numeric = action === 'config' || action === 'thresholds';
          if (more.length && !numeric) return 'Invalid arguments';
          if (action === 'channels' && k.startsWith('group-')) {
            const bundle = bundles.find((b) => 'group-' + b.key === k);
            if (!bundle || (!id(v) && v !== 'off')) return 'Select a channel or choose off.';
            if (v !== 'off') {
              const target = await client?.channels.fetch(v);
              if (target?.guildId !== guild || target.type !== 0)
                return 'Choose a text channel on this server.';
              if (
                target.guild.members?.me &&
                !target
                  .permissionsFor(target.guild.members.me)
                  ?.has([
                    'ViewChannel',
                    'SendMessages',
                    'EmbedLinks',
                    'ReadMessageHistory',
                    ...(bundle.key === 'staff' ? ['AttachFiles'] : []),
                  ])
              )
                return 'Optimus needs permission to view, post and embed here. Staff graphs also require Attach Files.';
              if (
                bundle.key === 'staff' &&
                target.permissionsFor(target.guild.roles.everyone)?.has('ViewChannel') !== false
              )
                return 'Choose a private staff channel hidden from @everyone.';
              if (
                bundles.some((b) => b.key !== bundle.key && b.routes.some((route) => d.channels[route] === v))
              )
                return 'That channel already has another purpose. Choose a separate channel.';
            }
            for (const route of bundle.routes) {
              if (v === 'off') delete d.channels[route];
              else d.channels[route] = v;
            }
          } else if (action === 'channels' && channels.includes(k) && v === 'off') delete d.channels[k];
          else if (action === 'roles' && k === 'off' && !v) d.role = undefined;
          else if (action === 'channels' && channels.includes(k) && id(v)) d.channels[k] = v;
          else if (action === 'roles' && id(k) && k !== guild && !v) d.role = k;
          else if (action === 'authorize' && id(k) && k !== guild) d.access[k] = v;
          else if (action === 'revoke' && id(k) && !v) delete d.access[k];
          else if (numeric) {
            const allowed =
              action === 'config' ? ['refresh', 'days', 'cooldown'] : ['warn', 'red', 'high', 'critical'];
            const args = value.split(/\s+/);
            for (let j = 0; j < args.length; j += 2) {
              if (!allowed.includes(args[j]) || !/^\d+$/.test(args[j + 1] ?? '')) return 'Invalid settings';
              d.settings[args[j]] = Number(args[j + 1]);
            }
          } else if (action === 'modules' && ['mining', 'external'].includes(k) && ['on', 'off'].includes(v))
            d[k] = v === 'on';
          else if (action === 'exemptions' && uuid(v) && ['add', 'remove'].includes(k))
            d.trusted = k === 'add' ? [...new Set([...d.trusted, v])] : d.trusted.filter((x) => x !== v);
          else return 'Invalid arguments';
        }
        if (!valid(d)) return 'Invalid settings';
        const entry = [Date.now(), uid, name, action, value.slice(0, 100)];
        await persist({ ...c, ...d, audit: [entry, ...c.audit].slice(0, 300) });
        if (d.channels.bridge !== c.channels.bridge) outgoing.length = 0;
        Object.assign(c, d);
        c.audit.unshift(entry);
        c.audit.length = Math.min(300, c.audit.length);
        safe(post('control', { content: 'Owner ' + uid + ' changed ' + action }));
        return 'Saved';
      });
    return writing;
  }
  return {
    present(i, result) {
      return response(i, result, {
        r: display(),
        status: status(),
        c,
        relay: env.OPTIMUS_RELAY === 'true',
        summary: watch.summary(),
      });
    },
    access,
    isOwner: (id) => owners.includes(id),
    moderator: (i) => access(i) >= 2,
    accept,
    run,
    report,
    save,
    connect() {
      plugins.reset();
      performanceCapable = false;
      appliedProfile = null;
      announcementCapable = false;
      linked = true;
      since = Date.now();
      last = null;
      telemetry.reset();
    },
    disconnect() {
      plugins.reset();
      outgoing.length = 0;
      announcementCapable = false;
      if (pendingAnnouncement) pendingAnnouncement.resolve('Bridge disconnected; delivery not confirmed.');
      pendingAnnouncement = undefined;
      linked = false;
      lost = true;
    },
    policy: () => ({
      inventoryPage: plugins.request(),
      ...(performanceCapable ? { performance: performance.state() } : {}),
      ...(pendingAnnouncement && announcementCapable ? { announcement: { id: pendingAnnouncement.id, message: pendingAnnouncement.message, expires: pendingAnnouncement.expires } } : {}),
      ack: c.ack,
      relay: relayEnabled(),
      messages: relayEnabled() ? outgoing.splice(0, 5) : [],
      trusted: c.trusted,
      external: c.external,
      maintenance: !!c.window || live()?.maintenanceState === 'active',
      mining: c.mining,
    }),
    restart(at) {
      c.restart = at * 1000;
    },
    start(bot) {
      client = bot;
      if (c.botPresence) client.user.setPresence(c.botPresence);
      const timer = setInterval(() => safe(refresh()), 5000);
      timer.unref();
      const panelTimer = panel ? setInterval(() => safe(panel.poll()), 30000) : null;
      if (panel) safe(panel.poll());
      panelTimer?.unref();
      return () => { clearInterval(timer); if (panelTimer) clearInterval(panelTimer); };
    },
  };
}

