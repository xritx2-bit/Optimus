import { Routes } from 'discord.js';
import { definitions, legacy, groups } from './groups.mjs';
import { previousFields } from './fields.mjs';

function shape(c) {
  return [
    c.type ?? 1,
    c.name,
    c.description,
    !!c.required,
    c.max_length ?? null,
    c.min_value ?? null,
    c.max_value ?? null,
    c.choices?.map((x) => [x.name, x.value]) ?? [],
    c.channel_types ?? [],
    (c.options ?? []).map(shape),
  ];
}

const same = (a, b) => JSON.stringify(shape(a)) === JSON.stringify(shape(b));
function knownCommand(cmd, definition) {
  const previous = legacy.find((d) => d.name === definition.name);
  if (!previous) return false;
  if (same(cmd, previous)) return true;
  if (
    !Object.hasOwn(groups, definition.name) ||
    !same({ ...cmd, options: [] }, { ...definition, options: [] })
  )
    return false;
  if (
    cmd.options?.length !== definition.options.length ||
    new Set(cmd.options.map((o) => o.name)).size !== cmd.options.length
  )
    return false;
  return cmd.options.every((sub) => {
    const desired = definition.options.find((o) => o.name === sub.name);
    if (!desired) return false;
    const old = previous.options.find((o) => o.name === sub.name);
    const options = previousFields[definition.name + '.' + sub.name] ?? [];
    const variants = [desired, old, { ...desired, options }];
    if (definition.name === 'optimus' && sub.name === 'setup')
      variants.push({ ...desired, options: options.slice(0, 1) });
    return variants.some((v) => same(sub, v));
  });
}

export async function ensureCommands(client, guild, appId) {
  if (!client.user?.id || (appId && client.user.id !== appId) || !client.guilds.cache.has(guild))
    throw Error('Check bot and guild IDs');
  const route = Routes.applicationGuildCommands(client.user.id, guild);
  const current = await client.rest.get(route);
  const ids = new Set();
  for (const definition of definitions) {
    let cmd = current.find((c) => c.type === 1 && c.name === definition.name);
    if (cmd && JSON.stringify(shape(cmd)) !== JSON.stringify(shape(definition))) {
      if (!knownCommand(cmd, definition) && definition.name !== 'optimus') {
        console.warn('Optimus skipped conflicting command /' + definition.name);
        continue;
      }
      try {
        cmd = await client.rest.patch(Routes.applicationGuildCommand(client.user.id, guild, cmd.id), {
          body: { description: definition.description, options: definition.options },
        });
      } catch (error) {
        console.warn('Could not upgrade /' + definition.name, error.code ?? error.name);
        continue;
      }
    }
    if (!cmd) {
      try {
        cmd = await client.rest.post(route, { body: definition });
      } catch (error) {
        console.warn('Could not add /' + definition.name, error.code ?? error.name);
        continue;
      }
    }
    ids.add(cmd.id);
  }
  console.log('Optimus guild commands available', ids.size, 'of', definitions.length);
  return ids;
}
