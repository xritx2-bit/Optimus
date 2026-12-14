export const bundles = [
  {
    key: 'status',
    name: 'server-status',
    label: 'Server status & news',
    routes: ['status', 'news', 'updates'],
  },
  { key: 'bridge', name: 'minecraft-chat', label: 'Minecraft chat', routes: ['bridge'] },
  {
    key: 'staff',
    name: 'optimus-staff',
    label: 'Private alerts & monitoring',
    routes: [
      'vitals',
      'history',
      'system',
      'suspicious',
      'mining',
      'maintenance',
      'control',
      'joins',
      'chat',
      'punishments',
      'security',
    ],
  },
];
export async function provision(client, guild, uid, mode, mappings, saveRoute, roleId) {
  const missing = bundles.filter((b) => b.routes.some((key) => !mappings[key]));
  const end = () =>
    mappings.bridge ? 'Relay channel <#' + mappings.bridge + '>' : 'Relay channel unassigned';
  if (!mode || mode === 'preview')
    return (
      'Missing assignments grouped into: ' +
      (missing.map((b) => b.name).join(', ') || 'none') +
      '. ' +
      end() +
      '. Choose a setup mode to create missing channels. Existing assignments stay unchanged. Private channels are for you, admins and Optimus. Public mode exposes only newly created status and bridge channels.'
    );
  if (!['private', 'public'].includes(mode)) return 'Choose a setup mode.';
  if (!missing.length && !roleId) return 'All channels already assigned. ' + end();
  const server = client.guilds.cache.get(guild);
  const role = roleId && server?.roles.cache.get(roleId);
  if (roleId && (!role || role.managed || role.id === guild || role.editable === false))
    return 'Choose a regular staff role below Optimus. Check Manage Roles permission.';
  const required = [
    'ManageChannels',
    'ViewChannel',
    'SendMessages',
    'ReadMessageHistory',
    'EmbedLinks',
    'AttachFiles',
    'UseApplicationCommands',
  ];
  if (!server?.members.me?.permissions.has([...required, ...(role ? ['ManageRoles'] : [])]))
    return 'Optimus needs Manage Channels, Use Application Commands, View Channel, Send Messages, Read Message History, Embed Links and Attach Files. For staff setup add Manage Roles.';
  const channels = await server.channels.fetch();
  const tag = 'Optimus ' + client.user.id;
  const categoryName = 'Optimus | ' + client.user.id;
  const reason = 'Optimus setup requested by owner ' + uid;
  const read = ['ViewChannel', 'ReadMessageHistory'];
  const chat = [...read, 'SendMessages', 'UseApplicationCommands'];
  const perms = (pub, key) => [
    {
      id: guild,
      type: 0,
      ...(pub
        ? key === 'status'
          ? { allow: read, deny: ['SendMessages'] }
          : { allow: chat }
        : { deny: ['ViewChannel'] }),
    },
    { id: client.user.id, type: 1, allow: required },
    { id: uid, type: 1, allow: chat },
    ...(role
      ? [
          {
            id: role.id,
            type: 0,
            allow: key === 'status' ? read : chat,
            ...(key === 'status' ? { deny: ['SendMessages'] } : {}),
          },
        ]
      : []),
  ];
  let category = channels.find((c) => c?.type === 4 && c.name === categoryName);
  if (!category && !missing.length)
    return 'No Optimus-managed category found. Existing permissions left unchanged.';
  if (!category)
    category = await server.channels.create({
      name: categoryName,
      type: 4,
      permissionOverwrites: perms(false, 'category'),
      reason,
    });
  let made = 0;
  let staffReady = false;
  for (const { key, name, routes } of role ? bundles : missing) {
    const pub = mode === 'public' && ['status', 'bridge'].includes(key);
    const topic = tag + ' / ' + key;
    let channel = channels.find((c) => c?.type === 0 && c.parentId === category.id && c.topic === topic);
    const existing = !!channel;
    const assigned = routes.every((k) => mappings[k]);
    if (assigned && (!channel || !routes.some((k) => mappings[k] === channel.id))) continue;
    if (!channel)
      channel = await server.channels.create({
        type: 0,
        name,
        parent: category.id,
        topic,
        permissionOverwrites: perms(pub, key),
        reason,
      });
    const visible = channel.permissionsFor(server.roles.everyone)?.has('ViewChannel');
    if (
      visible !== pub ||
      (!pub &&
        channel.permissionOverwrites.cache.some(
          (o) => ![client.user.id, uid, roleId].includes(o.id) && o.allow.has('ViewChannel'),
        ))
    )
      return 'Check privacy settings for <#' + channel.id + '>. Setup paused. Existing assignments retained.';
    if (role && existing) {
      const edits = { ViewChannel: true, ReadMessageHistory: true, SendMessages: key !== 'status' };
      if (key !== 'status') edits.UseApplicationCommands = true;
      await channel.permissionOverwrites.edit(role, edits, { reason });
      if (key === 'status')
        await channel.permissionOverwrites.edit(server.roles.everyone, { SendMessages: false }, { reason });
    }
    if (key === 'staff') staffReady = true;
    for (const route of routes) if (!mappings[route]) await saveRoute(route, channel.id);
    made++;
  }
  if (role && !staffReady)
    return 'Staff routes use manually assigned channels. Their permissions and staff command access were left unchanged.';
  return 'Configured ' + made + ' channels. ' + end() + '. Dashboards update automatically.';
}
