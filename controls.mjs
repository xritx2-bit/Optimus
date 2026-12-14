const actions = ['evidence', 'history', 'dismiss', 'falsepositive', 'note'];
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
  await i.deferReply({ flags: 64 });
  const result = await ops.run(command);
  await i.editReply({
    allowedMentions: { parse: [] },
    ...(typeof result === 'string' ? { content: result.slice(0, 1950) } : result),
  });
}
