import baseline from './everfall-baseline.json' with { type: 'json' };

// These are monitored for availability, not used to authorize checkout operations.
const dependencies = [
  'EverfallDelivery',
  'AuthMe',
  'LuckPerms',
  'ExcellentCrates',
  'nightcore',
  'floodgate',
  'Geyser-Spigot',
];
export function comparePlugins(rows, { delivery = true } = {}) {
  const installed = new Map();
  for (const row of rows) {
    const m = /^(ON|OFF) +([A-Za-z0-9_.-]+) +(.+)$/.exec(row);
    if (!m || installed.has(m[2])) return null;
    installed.set(m[2], { enabled: m[1] === 'ON', version: m[3] });
  }
  const changes = [],
    urgent = [];
  for (const [name, old] of Object.entries(baseline)) {
    const current = installed.get(name);
    if (!current?.enabled) {
      const status = current ? 'disabled' : 'not loaded';
      changes.push(name + ' — ' + status + (old.enabledAtStartup ? '' : ' (also failed at baseline)'));
      if (dependencies.includes(name) && (delivery || name !== 'EverfallDelivery'))
        urgent.push(name + ' ' + status);
    } else if (!old.enabledAtStartup) changes.push(name + ' — now enabled');
    if (current && current.version !== old.version) {
      changes.push(name + ' — ' + old.version + ' → ' + current.version);
    }
  }
  for (const [name, current] of installed) {
    if (name !== 'Optimus' && !Object.hasOwn(baseline, name))
      changes.push(name + ' — added ' + current.version + (current.enabled ? '' : ' (disabled)'));
  }
  return { changes, urgent };
}

export function pluginWatch({ delivery = true } = {}) {
  let latest = null,
    announced = '',
    busy = false,
    after = 0,
    generation = 0;
  function reset() {
    latest = null;
    generation++;
  }
  function update(rows) {
    latest = comparePlugins(rows, { delivery });
    generation++;
  }
  function summary() {
    if (!latest) return 'Waiting for a complete plugin inventory.';
    return (
      (delivery ? '' : 'EverfallDelivery monitoring deferred. ') +
      (latest.urgent.length
        ? 'Check purchase and identity plugins: ' + latest.urgent.join(', ')
        : 'All monitored purchase and identity plugins are enabled. Delivery is unverified.')
    );
  }
  function show() {
    if (!latest) return summary();
    const report = [summary(), 'Compared with the 39-plugin restart baseline', ...latest.changes].join('\n');
    return report.length < 1900
      ? report
      : { files: [{ name: 'plugin-changes.txt', attachment: Buffer.from(report + '\n') }] };
  }
  async function notify(send, now, cooldown) {
    if (!latest || busy || now < after) return;
    const signature = latest.urgent.join('|');
    if (signature === announced) return;
    const revision = generation;
    busy = true;
    try {
      after = now + cooldown;
      if ((await send(summary())) && revision === generation) announced = signature;
    } finally {
      busy = false;
    }
  }
  return { reset, update, show, summary, notify };
}
