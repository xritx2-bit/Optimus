import { bundles } from './provision.mjs';
const mint = 0x39cda3,
  violet = 0x9484ff,
  gold = 0xffbb58,
  rose = 0xf46680;
const cut = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));
const field = (name, value, inline = false) => ({ name, value: cut(value || '—', 1024), inline });
const num = (n, s = '') => (Number.isFinite(n) ? Number(n.toFixed(2)) + s : '—');
const time = (ms) => '<t:' + Math.floor(ms / 1000) + ':R>';
const label = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export function card(title, description, fields = [], color = violet, at = Date.now()) {
  return {
    author: { name: 'EVERFALL  /  OPTIMUS' },
    title,
    description: cut(description, 3900),
    fields,
    color,
    footer: { text: 'Everfall SMP' },
    timestamp: new Date(at).toISOString(),
  };
}
function setup(text, c, relay, roleId) {
  const preview = text.startsWith('Missing assignments');
  const success = /^(Configured |All channels)/.test(text);
  if (!preview && !success) return card('Channel setup', text, [], gold);
  const descriptions = [
    'Server availability, news and version changes',
    'Messages sent with /relay and /optimus relay',
    'Performance graphs, alerts, cases and activity logs',
  ];
  const fields = bundles.map((b, i) => {
    const ids = [...new Set(b.routes.map((k) => c.channels[k]).filter(Boolean))];
    const pending = b.routes.some((k) => !c.channels[k]);
    const destinations = ids.map((id) => '<#' + id + '>').join(' ');
    return field(
      b.label,
      (destinations || b.label) +
        (pending ? (ids.length ? '   ·   Partly assigned' : '   ·   Planned') : '') +
        '\n' +
        descriptions[i],
    );
  });
  if (preview)
    fields.push(
      field(
        'Choose a mode in /optimus setup',
        '**Private**  ·  You, admins, Optimus and the selected staff role.\n**Public**  ·  Members can read status and use chat. Staff monitoring stays private.',
      ),
    );
  else
    fields.push(
      field(
        'Next steps',
        'Use `/monitor refresh` to update dashboards. Existing manual channel permissions stay unchanged.',
      ),
    );
  fields.push(
    field(
      'Staff permissions',
      preview
        ? 'Select **staff** for access to private logs and cases. **Access** controls commands. New roles default to viewer.'
        : roleId
          ? '<@&' + roleId + '>   ·   ' + label(c.access[roleId]) + ' commands   ·   Private log access'
          : 'No role selected. Run setup again with a staff role to grant access.',
    ),
  );
  if (!relay)
    fields.push(field('Chat relay is off', 'Set `OPTIMUS_RELAY=true` on the bot and enable relay in Paper.'));
  return card(
    preview ? 'Channel setup' : 'Channels configured',
    preview
      ? 'Preview only. Existing channel assignments will stay in place.'
      : 'Existing assignments were preserved.',
    fields,
    preview ? violet : mint,
  );
}
export function dashboard(r, status, settings, extra = '', compact = false) {
  if (!r)
    return card(
      compact ? 'Server status' : 'Server monitoring',
      status + '\nWaiting for a fresh Minecraft sample.',
      [],
      gold,
    );
  const load = Math.max(r.cpu ?? 0, r.ram ?? 0);
  const color = compact
    ? status === 'Online'
      ? mint
      : gold
    : load >= settings.red || r.mspt >= 50
      ? rose
      : load >= settings.warn || r.tps < 19 || status !== 'Online'
        ? gold
        : mint;
  const players = num(r.players) + ' / ' + num(r.capacity);
  const fields = compact
    ? [field('Players', players, true), field('Version', r.version, true)]
    : [
        field('Players', players, true),
        field('TPS', num(r.tps) + ' / 20', true),
        field('Tick time', num(r.mspt, ' ms'), true),
        field('JVM CPU · normalized', num(r.cpu, '%'), true),
        field('JVM heap', num(r.ram, '%'), true),
        field('Mean ping', num(r.ping, ' ms'), true),
        field(
          'JVM heap  ·  MiB',
          'Used ' + num(r.heap) + '   ·   Allocated ' + num(r.allocated) + '   ·   Limit ' + num(r.max),
        ),
        field(
          'JVM environment',
          'CPU ' +
            num(r.hostCpu, '%') +
            '   ·   RAM ' +
            num(r.hostRam, '%') +
            '   ·   Filesystem ' +
            num(r.disk, '%'),
        ),
        field('World', num(r.chunks) + ' chunks   ·   ' + num(r.entities) + ' entities'),
        field(
          'JVM',
          'Uptime ' + num(r.uptime, ' s') + '   ·   GC ' + num(r.gc) + ' runs / ' + num(r.gcMs, ' ms'),
        ),
      ];
  if (!compact) {
    const usage = [];
    if (r.containerCpu != null)
      usage.push(
        field(
          'Container CPU  ·  100% per core',
          num(r.containerCpu, '%') +
            (r.cpuQuota
              ? ' / ' +
                num(r.cpuQuota, '%') +
                '   ·   ' +
                num((100 * r.containerCpu) / r.cpuQuota, '%') +
                ' of quota'
              : '') +
            (r.sampleSeconds ? '   ·   ' + num(r.sampleSeconds, ' s average') : ''),
        ),
      );
    else if (r.processCoreCpu != null)
      usage.push(
        field(
          'Java process CPU  ·  100% per core',
          num(r.processCoreCpu, '%') + '   ·   Container reading unavailable',
        ),
      );
    if (r.containerMiB != null)
      usage.push(
        field(
          'Container memory',
          num(r.containerMiB / 1024, ' GiB') + (r.limitMiB ? ' / ' + num(r.limitMiB / 1024, ' GiB') : ''),
        ),
      );
    fields.splice(3, 0, ...usage);
  }
  if (extra) fields.push(field('Diagnostics', extra));
  const result = card(
    compact ? 'Server status' : 'Server vitals',
    '**' + status + '**' + (!compact && r.version ? '   ·   ' + r.version : '') + '   ·   ' + time(r.at),
    fields,
    color,
    r.at,
  );
  result.footer.text = 'Minecraft sample';
  return result;
}
export function response(i, result, { r, status, c, relay, summary }) {
  const name = i.commandName,
    action = i.options.getSubcommand(false),
    key = action ? name + '.' + action : name;
  if (typeof result !== 'string') {
    if (result.embeds) return result;
    return { ...result, embeds: [card('Plugin inventory', 'The requested report is attached.')] };
  }
  let embed;
  if (result === 'Access denied')
    embed = card('Access denied', 'Ask an Optimus owner for the required permission.', [], rose);
  else if (key === 'optimus.setup') embed = setup(result, c, relay, i.options.get?.('staff')?.value);
  else if (key === 'help')
    embed = card('Command guide', 'Select a command in Discord to see its options.', [
      field('Everyone', '`/status`  `/players`  `/serverinfo`  `/uptime`  `/ping`  `/relay`'),
      field('Monitoring', '`/monitor dashboard` for live metrics\n`/monitor history` for graphs'),
      field('Staff', '`/security alerts` to review cases\n`/maintenance start` to announce downtime'),
      field(
        'Owners',
        '`/setup` to create channels · `/optimus channels` to edit\n`/optimus authorize` for staff access',
      ),
    ]);
  else if (key === 'status') embed = dashboard(r, status, c.settings, '', true);
  else if (['monitor.dashboard', 'monitor.report', 'optimus.diagnostics'].includes(key)) {
    embed = dashboard(
      r,
      status,
      c.settings,
      key === 'optimus.diagnostics' ? summary + '\n' + c.history.length + ' saved samples' : '',
    );
    if (key === 'optimus.diagnostics') embed.title = 'Bridge diagnostics';
  } else if (key === 'optimus.config' && result.startsWith('{')) {
    const settings = c.settings;
    embed = card('Server configuration', 'Saved settings for this Discord server.', [
      field(
        'Monitoring',
        'Refresh every ' +
          settings.refresh +
          ' s   ·   History ' +
          settings.days +
          ' days   ·   Alert cooldown ' +
          settings.cooldown +
          ' s',
      ),
      field(
        'Thresholds',
        'Warning ' +
          settings.warn +
          '%   ·   Red ' +
          settings.red +
          '%   ·   High ' +
          settings.high +
          '   ·   Critical ' +
          settings.critical,
      ),
      field(
        'Modules',
        'Mining ' +
          (c.mining ? 'on' : 'off') +
          '   ·   External ' +
          (c.external ? 'on' : 'off') +
          '   ·   Exemptions ' +
          c.trusted.length,
      ),
      field('Alert role', c.role ? '<@&' + c.role + '>' : 'Unassigned'),
      field(
        'Channels',
        bundles
          .map((b) => {
            const ids = [...new Set(b.routes.map((k) => c.channels[k]).filter(Boolean))];
            return (
              b.label +
              '   ' +
              (ids.length === 0
                ? 'Unassigned'
                : ids.length === 1
                  ? '<#' + ids[0] + '>'
                  : ids.length + ' existing channels')
            );
          })
          .join('\n'),
      ),
    ]);
  } else if (key === 'optimus.permissions' && result.startsWith('{')) {
    embed = card(
      'Staff permissions',
      Object.entries(c.access)
        .map(([id, tier]) => label(tier) + '   ·   `' + id + '`')
        .join('\n') || 'No staff permissions assigned.',
    );
  } else if (key === 'optimus.audit' && result.startsWith('[')) {
    embed = card(
      'Recent changes',
      JSON.parse(result)
        .map(([at, id, cmd, act, v]) => time(at) + '   <@' + id + '>   `/' + cmd + ' ' + act + '`  ' + v)
        .join('\n') || 'No recent changes.',
    );
  } else if (name === 'security' && result.startsWith('{')) {
    const item = JSON.parse(result);
    embed = card(
      'Case ' + item.id,
      item.details,
      [
        field('Score', item.score + '/100', true),
        field('Status', item.resolution || 'Open', true),
        field('Player UUID', item.uuid),
        field('Staff note', item.note || 'None'),
      ],
      gold,
      item.at,
    );
  } else {
    const titles = {
      'monitor.refresh': 'Dashboard refresh',
      ping: 'Discord connection',
      players: 'Online players',
      serverinfo: 'Minecraft version',
      uptime: 'Server uptime',
      relay: 'Minecraft chat',
    };
    const warn =
      /^(Invalid|Unknown|Wait|No change|Check|Relay unavailable|Relay busy|Offline|Connection lost|Unresponsive|Starting)/.test(
        result,
      );
    embed = card(
      titles[key] || [label(name), action && label(action)].filter(Boolean).join('   /   '),
      result,
      [],
      warn ? gold : result === 'Saved' ? mint : violet,
    );
  }
  return { embeds: [embed] };
}
