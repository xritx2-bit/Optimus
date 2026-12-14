import { general } from './groups.mjs';
import { bundles } from './provision.mjs';
import { card } from './cards.mjs';

async function channelPanel(ops, i, selection) {
  if (!ops.isOwner(i.user.id))
    return i.reply({ content: 'Only an Optimus owner can configure channels.', flags: 64 });
  const command = (action, values = {}) => ({
    guildId: i.guildId,
    user: i.user,
    member: i.member,
    commandName: 'optimus',
    options: { getSubcommand: () => action, get: (k) => (values[k] ? { value: values[k] } : null) },
  });
  if (selection) await i.deferUpdate();
  else await i.deferReply(channelReply(ops, i, command('channels')) ? {} : { flags: 64 });
  let notice = 'Choose a text channel below. Each choice saves immediately.';
  if (selection) {
    const id = i.values[0];
    const result = await ops.run(
      command('channels', { purpose: 'group-' + selection, action: 'set', channel: id }),
    );
    notice =
      result === 'Saved'
        ? 'Saved ' + bundles.find((b) => b.key === selection).label + ' → <#' + id + '>'
        : result;
  } else if (i.commandName === 'setup') {
    notice = await ops.run(command('setup', { mode: 'public' }));
  }
  const { channels } = JSON.parse(await ops.run(command('config')));
  const fields = bundles.map((b) => {
    const ids = [...new Set(b.routes.map((k) => channels[k]).filter(Boolean))];
    return { name: b.label, value: ids.map((id) => '<#' + id + '>').join('  ') || 'Unassigned' };
  });
  const embed = card('Channel manager', notice, fields, notice.startsWith('Saved') ? 0x39cda3 : 0x9484ff);
  embed.footer.text = 'Choose to reassign • Existing channels and their permissions stay intact';
  const components = bundles.map((b) => ({
    type: 1,
    components: [
      {
        type: 8,
        custom_id: 'optimus:route:' + b.key,
        placeholder: 'Change ' + b.label.toLowerCase(),
        channel_types: [0],
        min_values: 1,
        max_values: 1,
      },
    ],
  }));
  return i.editReply({ embeds: [embed], components, allowedMentions: { parse: [] } });
}
const actions = ['evidence', 'history', 'dismiss', 'falsepositive', 'note'];

function channelReply(ops, i, command) {
  const name = command.commandName;
  if (general.includes(name) || name === 'relay') return true;
  if (name === 'maintenance' && command.options.getSubcommand(false) === 'status') return true;
  const level = { monitor: 1, security: 2, maintenance: 3, optimus: 4 }[name];
  if (!level || !(ops.access?.(command) >= level)) return false;
  // Use the channel's role boundary, but exclude threads and individual guest grants.
  const ch = i.channel;
  if (ch?.type !== 0 || ch.guildId !== i.guildId || !ch.guild?.roles?.everyone) return false;
  if (ch.permissionsFor(ch.guild.roles.everyone)?.has('ViewChannel') !== false) return false;
  const overwrites = ch.permissionOverwrites?.cache;
  if (!overwrites) return false;
  return !overwrites.some(
    (o) =>
      o.type === 1 &&
      o.allow.has('ViewChannel') &&
      o.id !== i.client?.user?.id &&
      o.id !== i.user.id &&
      !ops.isOwner?.(o.id),
  );
}
export function controls(id) {
  return [
    {
      type: 1,
      components: actions.map((action, index) => ({
        type: 2,
        style: [1, 2, 2, 4, 2][index],
        label: ['Evidence', 'History', 'Dismiss', 'False positive', 'Add note'][index],
        custom_id: 'optimus:' + action + ':' + id,
      })),
    },
  ];
}
export async function dispatch(ops, guild, i, definitions) {
  if (i.guildId !== guild) return;
  if (i.isChannelSelectMenu?.()) {
    const selected = bundles.find((b) => i.customId === 'optimus:route:' + b.key);
    if (selected) return channelPanel(ops, i, selected.key);
    return;
  }
  let command = i;
  if (i.isButton() || i.isModalSubmit()) {
    const match = /^optimus:(evidence|history|dismiss|falsepositive|note):(\d{13}-\d{1,16})$/.exec(
      i.customId,
    );
    if (!match || !ops.moderator(i))
      return match ? i.reply({ content: 'Access denied', flags: 64 }) : undefined;
    const [, action, id] = match;
    if (action === 'note' && i.isButton())
      return i.showModal({
        title: 'Investigation note',
        custom_id: i.customId,
        components: [
          {
            type: 1,
            components: [
              {
                type: 4,
                style: 2,
                custom_id: 'body',
                label: 'Note for staff',
                required: true,
                max_length: 400,
              },
            ],
          },
        ],
      });
    if (i.isModalSubmit() && action !== 'note') return;
    const value = id + (action === 'note' ? ' ' + i.fields.getTextInputValue('body') : '');
    command = {
      guildId: guild,
      member: i.member,
      user: i.user,
      commandName: 'security',
      options: { getSubcommand: () => action, getString: () => value },
    };
  } else if (!i.isChatInputCommand() || !definitions.some((x) => x.name === i.commandName)) return;
  if (
    command.commandName === 'setup' ||
    (command.commandName === 'optimus' && command.options.getSubcommand(false) === 'channels')
  )
    return channelPanel(ops, i);
  await i.deferReply(command.commandName === 'optimus' ? { flags: 64 } : channelReply(ops, i, command) ? {} : { flags: 64 });
  const result = await ops.run(command);
  await i.editReply({
    allowedMentions: { parse: [] },
    ...ops.present(command, result),
  });
}
