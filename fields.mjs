const field = (name, description, type = 3, required = true) => ({
  name,
  description,
  type,
  required,
  ...(type === 3 ? { max_length: 500 } : {}),
});
const choice = (name, description, values, required = true) => ({
  name,
  description,
  type: 3,
  required,
  choices: values.split(' ').map((value) => ({ name: value, value })),
});
const caseId = field('case', 'Case ID from an alert');
const target = field('target', 'Discord member or role', 9);
const number = field('number', 'New integer setting', 4);
const routes =
  'news updates status bridge vitals history suspicious mining system maintenance control joins chat punishments security';
const fields = {
  relay: [{ ...field('message', 'Public message for Minecraft'), max_length: 130 }],
  'monitor.history': [choice('range', 'Time range', '15m 1h 6h 24h 7d', false)],
  'maintenance.start': [
    field('reason', 'Maintenance reason', 3, false),
    field('eta', 'Estimated return time', 3, false),
  ],
  'maintenance.notice': [field('message', 'Announcement text')],
  'security.player': [field('player', 'Minecraft name or UUID')],
  'security.history': [field('player', 'Minecraft UUID or case ID', 3, false)],
  'security.evidence': [caseId],
  'security.dismiss': [caseId],
  'security.falsepositive': [caseId],
  'security.note': [caseId, field('note', 'Staff note')],
  'optimus.setup': [
    {
      name: 'mode',
      description: 'Preview or create missing channels',
      type: 3,
      required: false,
      choices: [
        { name: 'Preview only', value: 'preview' },
        { name: 'Create private monitoring and relay channels', value: 'private' },
        { name: 'Create channels with public status and public Minecraft relay', value: 'public' },
      ],
    },
    field('staff', 'Trusted staff role for private logs, cases and monitoring', 8, false),
    choice(
      'access',
      'Optimus command level for staff. New roles default to viewer',
      'viewer mod admin',
      false,
    ),
  ],
  'optimus.channels': [
    choice('purpose', 'Channel purpose', routes),
    choice('action', 'Assign or disable', 'set off'),
    { ...field('channel', 'Select a text channel when assigning', 7, false), channel_types: [0] },
  ],
  'optimus.authorize': [target, choice('access', 'Staff access level', 'viewer mod admin')],
  'optimus.revoke': [target],
  'optimus.roles': [
    choice('action', 'Critical alert role', 'set off'),
    field('role', 'Select role when assigning', 8, false),
  ],
  'optimus.modules': [
    choice('module', 'Monitoring module', 'mining external'),
    choice('state', 'Enable or disable', 'on off'),
  ],
  'optimus.exemptions': [
    choice('action', 'Change trusted list', 'add remove'),
    field('uuid', 'Minecraft UUID'),
  ],
  'optimus.thresholds': [choice('threshold', 'Alert threshold', 'warn red high critical'), number],
  'optimus.config': [
    choice('setting', 'Omit both fields to view configuration', 'refresh days cooldown', false),
    { ...number, required: false },
  ],
  'optimus.plugins': [field('page', 'Page number, export or changes', 3, false)],
};
export function optionsFor(name, action) {
  return fields[action ? name + '.' + action : name] ?? [];
}
export function readInput(i, action) {
  const opts = i.options;
  if (!opts.get) return opts.getString('value')?.trim() ?? '';
  const old = opts.get('value');
  if (old) return String(old.value).trim();
  const name = i.commandName;
  const parts = optionsFor(name, action).map((f) => String(opts.get(f.name)?.value ?? '').trim());
  if (name === 'optimus' && action === 'setup') return parts[0];
  if (name === 'maintenance' && action === 'start')
    return parts
      .join(' | ')
      .replace(/\s*\|\s*$/, '')
      .trim();
  if (name === 'optimus' && action === 'channels')
    return parts[0] + ' ' + (parts[1] === 'off' ? 'off' : parts[2]);
  if (name === 'optimus' && action === 'roles') return parts[0] === 'off' ? 'off' : parts[1] || 'missing';
  return parts.join(' ').trim();
}
