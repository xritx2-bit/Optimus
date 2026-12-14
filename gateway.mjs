import { monitorEventLoopDelay } from 'node:perf_hooks';
import { dispatch } from './controls.mjs';
import { createServer } from 'node:http';
import { createServer as tlsServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { attachPaperBridge } from './bridge.mjs';
import { openOps } from './ops.mjs';
import { definitions } from './groups.mjs';
export async function makeListener(env) {
  const port = Number(env.PORT || env.SERVER_PORT || 3000);
  if (env.PAPER_BRIDGE_SECRET) {
    if (env.PAPER_PREVIOUS_SECRET && !/^[a-f0-9]{64}$/i.test(env.PAPER_PREVIOUS_SECRET))
      throw Error('Invalid previous key');
    if (
      [env.PAPER_BRIDGE_SECRET, env.PAPER_PREVIOUS_SECRET]
        .filter(Boolean)
        .some((v) => v === env.DISCORD_BOT_TOKEN || v === env.EVERFALL_BOT_API_TOKEN) ||
      env.PAPER_PREVIOUS_SECRET === env.PAPER_BRIDGE_SECRET
    )
      throw Error('Use separate keys');
    if (
      !/^[a-f0-9]{64}$/i.test(env.PAPER_BRIDGE_SECRET) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    )
      throw Error('Invalid bridge');
    const bind = env.BRIDGE_BIND || '127.0.0.1';
    const reject = (req, res) => res.writeHead(404).end();
    const tls = env.BRIDGE_CERT_PATH || env.BRIDGE_KEY_PATH;
    if (!tls && !['localhost', '127.0.0.1', '::1'].includes(bind) && env.BRIDGE_PRIVATE_PROXY !== 'true')
      throw Error('TLS proxy required');
    const server = tls
      ? tlsServer(
          {
            cert: await readFile(env.BRIDGE_CERT_PATH),
            key: await readFile(env.BRIDGE_KEY_PATH),
            minVersion: 'TLSv1.2',
          },
          reject,
        )
      : createServer(reject);
    server.headersTimeout = 10000;
    server.maxConnections = 48;
    return { server, port, bind };
  }
}
export async function start(client, guild, env) {
  const ops = await openOps({
    DISCORD_GUILD_ID: guild,
    DISCORD_CHANNEL_ID: env.DISCORD_CHANNEL_ID,
    OPTIMUS_OWNERS: env.OPTIMUS_OWNERS,
    OPTIMUS_RELAY: env.OPTIMUS_RELAY,
    OPTIMUS_MAINTENANCE_EVENTS: env.OPTIMUS_MAINTENANCE_EVENTS,
    OPTIMUS_MONITOR_DELIVERY: env.OPTIMUS_MONITOR_DELIVERY,
    MAINTENANCE_ROLE_ID: env.MAINTENANCE_ROLE_ID,
    OPTIMUS_ANNOUNCEMENT_CHANNEL_ID: env.OPTIMUS_ANNOUNCEMENT_CHANNEL_ID,
    OPTIMUS_MONITORING_CHANNEL_ID: env.OPTIMUS_MONITORING_CHANNEL_ID,
    PANEL_URL: env.PANEL_URL,
    PANEL_SERVER_ID: env.PANEL_SERVER_ID,
    PANEL_API_KEY: env.PANEL_API_KEY,
  });
  let enabledIds;
  if (env.OPTIMUS_AUTO_REGISTER === 'true') {
    const { ensureCommands } = await import('./sync.mjs');
    enabledIds = await ensureCommands(client, guild, env.DISCORD_APP_ID);
  }
  let server, bridge;
  const listener = await makeListener(env);
  if (listener) {
    const { port, bind } = listener;
    server = listener.server;
    server.on('error', (e) => console.error('Bridge offline', e.code));
    bridge = attachPaperBridge(server, env.PAPER_BRIDGE_SECRET, ops, env.PAPER_PREVIOUS_SECRET);
    server.listen(port, bind);
  }
  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  const seen = new Map();
  const diagnostics = setInterval(() => {
    const p99 = Math.round(lag.percentile(99) / 1e6);
    const max = Math.round(lag.max / 1e6);
    if (max > 500) console.warn('Optimus event loop delay ms', { p99, max });
    lag.reset();
    for (const [id, at] of seen) if (Date.now() - at > 60000) seen.delete(id);
  }, 30000);
  diagnostics.unref();
  async function handleManagement(i) {
    // Ignore checkout buttons before any authorization, deferral or error handling.
    if (i.customId != null && !i.customId.startsWith('optimus:')) return;
    try {
      if (i.isChatInputCommand() && !definitions.some((d) => d.name === i.commandName)) return;
      if (i.guildId !== guild || seen.has(i.id) || i.deferred || i.replied) return;
      seen.set(i.id, Date.now());
      const age = Date.now() - i.createdTimestamp;
      if (age > 1000) console.warn('Optimus interaction arrival delay ms', age);
      if (enabledIds && i.isChatInputCommand() && !enabledIds.has(i.commandId)) {
        await i.reply({ content: 'This Optimus command is outdated or was not registered successfully. Restart Optimus and check command registration logs.', flags: 64 });
        return;
      }
      await dispatch(ops, guild, i, definitions);
    } catch (e) {
      console.warn('Management command failed', e.code ?? e.name, 'interaction age ms', Date.now() - i.createdTimestamp);
      if (e.code === 10062 || e.code === 40060) return;
      if (i.deferred || i.replied) await i.editReply('Operation failed. Check settings and permissions.').catch(() => {});
      else if (i.isRepliable()) await i.reply({ content: 'Operation failed. Check settings and permissions.', flags: 64 }).catch(() => {});
    }
  }
  client.on('interactionCreate', handleManagement);
  const stopTimer = ops.start(client);
  let stopping;
  function stop() {
    if (stopping) return stopping;
    for (const event of ['SIGINT', 'SIGTERM']) process.off(event, stop);
    client.off('interactionCreate', handleManagement);
    stopTimer();
    clearInterval(diagnostics);
    lag.disable();
    bridge?.stop();
    if (server) {
      server.close();
      server.closeAllConnections();
      server.unref();
    }
    stopping = ops.save().catch((e) => console.warn('Management shutdown save failed', e.name));
    return stopping;
  }
  for (const event of ['SIGINT', 'SIGTERM']) process.once(event, stop);
  console.log('Optimus management ready');
  return stop;
}
