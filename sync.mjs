import { Routes } from 'discord.js';
import { definitions, legacy } from './groups.mjs';

function shape(c) {
  return [
    c.type ?? 1,
    c.name,
    c.description,
    !!c.required,
    c.max_length ?? null,
    c.choices?.map((x) => [x.name, x.value]) ?? [],
    c.channel_types ?? [],
    (c.options ?? []).map(shape),
  ];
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
      const previous = legacy.find((d) => d.name === definition.name);
      const compact = definition.name === 'optimus' && {
        ...definition,
        options: definition.options.map((a) =>
          a.name === 'setup' ? { ...a, options: a.options.slice(0, 1) } : a,
        ),
      };
      if (
        ![previous, compact]
          .filter(Boolean)
          .some((v) => JSON.stringify(shape(cmd)) === JSON.stringify(shape(v)))
      ) {
        console.warn('Optimus skipped conflicting command /' + definition.name);
        continue;
      }
      try {
        cmd = await client.rest.patch(Routes.applicationGuildCommand(client.user.id, guild, cmd.id), {
          body: { options: definition.options },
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
