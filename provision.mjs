export const bundles = [
  { key: 'status', name: 'server-status', routes: ['status', 'news', 'updates'] },
  { key: 'bridge', name: 'minecraft-chat', routes: ['bridge'] },
  {
    key: 'staff',
    name: 'optimus-staff',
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
export async function provision(client, guild, uid, mode, mappings, saveRoute) {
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
  if (!missing.length) return 'All channels already assigned. ' + end();
  const server = client.guilds.cache.get(guild);
  const required = [
    'ManageChannels',
    'ViewChannel',
    'SendMessages',
    'ReadMessageHistory',
    'EmbedLinks',
    'AttachFiles',
  ];
  if (!server?.members.me?.permissions.has(required))
    return 'Optimus needs Manage Channels, View Channel, Send Messages, Read Message History, Embed Links and Attach Files.';
  const channels = await server.channels.fetch();
  const tag = 'Optimus ' + client.user.id;
  const categoryName = 'Optimus | ' + client.user.id;
  const reason = 'Optimus setup requested by owner ' + uid;
  const perms = (pub) => [
    { id: guild, type: 0, ...(pub ? { allow: ['ViewChannel'] } : { deny: ['ViewChannel'] }) },
    { id: client.user.id, type: 1, allow: required },
    { id: uid, type: 1, allow: ['ViewChannel', 'SendMessages', 'ReadMessageHistory'] },
  ];
  let category = channels.find((c) => c?.type === 4 && c.name === categoryName);
  if (!category)
    category = await server.channels.create({
      name: categoryName,
      type: 4,
      permissionOverwrites: perms(false),
      reason,
    });
  let made = 0;
  for (const { key, name, routes } of missing) {
    const pub = mode === 'public' && ['status', 'bridge'].includes(key);
    const topic = tag + ' / ' + key;
    let channel = channels.find((c) => c?.type === 0 && c.parentId === category.id && c.topic === topic);
    if (!channel)
      channel = await server.channels.create({
        type: 0,
        name,
        parent: category.id,
        topic,
        permissionOverwrites: perms(pub),
        reason,
      });
    const visible = channel.permissionsFor(server.roles.everyone)?.has('ViewChannel');
    if (
      visible !== pub ||
      (!pub &&
        channel.permissionOverwrites.cache.some(
          (o) => ![client.user.id, uid].includes(o.id) && o.allow.has('ViewChannel'),
        ))
    )
      return 'Check privacy settings for <#' + channel.id + '>. Setup paused. Existing assignments retained.';
    for (const route of routes) if (!mappings[route]) await saveRoute(route, channel.id);
    made++;
  }
  return (
    'Configured ' +
    made +
    ' channels. ' +
    end() +
    '. Dashboards update automatically. Staff access must be granted separately.'
  );
}
