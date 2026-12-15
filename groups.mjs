import { optionsFor } from './fields.mjs';
export const groups = {
  monitor: 'dashboard cpu ram tps mspt history report refresh',
  maintenance: 'start end status notice',
  security: 'status alerts player evidence dismiss falsepositive mining history note',
  optimus:
    'presence activity profile announce performance setup config authorize revoke permissions channels roles thresholds modules exemptions plugins diagnostics reload audit',
};
export const general = 'help status players serverinfo uptime ping'.split(' ');
export const legacy = [
  {
    type: 1,
    name: 'relay',
    description: 'Send a message to Minecraft',
    options: [{ name: 'value', type: 3, description: 'Public message', required: true, max_length: 130 }],
  },
  ...general.map((name) => ({ type: 1, name, description: 'Everfall ' + name })),
  ...Object.entries(groups).map(([name, list]) => ({
    type: 1,
    name,
    description: 'Everfall ' + name,
    options: list.split(' ').map((action) => ({
      type: 1,
      name: action,
      description: name + ' ' + action,
      options: [
        {
          type: 3,
          name: 'value',
          description: 'Range, reason | ETA, case ID, or setting and value. See /help',
          max_length: 500,
        },
      ],
    })),
  })),
];

export const definitions = legacy.map((c) =>
  c.name === 'relay'
    ? { ...c, options: optionsFor(c.name) }
    : groups[c.name]
      ? {
          ...c,
          options: c.options.map((a) => ({
            ...a,
            options: a.name === 'channels' ? [] : optionsFor(c.name, a.name),
          })),
        }
      : c,
);

definitions.push({
  type: 1,
  name: 'setup',
  description: 'Create missing server channels and open the Optimus channel manager',
});
