import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { Client, Events, GatewayIntentBits } from 'discord.js';
import { botConfiguration, handleButton } from './checkout-bot.js';

const localEnv = fileURLToPath(new URL('.env', import.meta.url));
if (existsSync(localEnv)) loadEnvFile(localEnv);

const config = botConfiguration();
if (!config) {
  console.error('Missing bot settings. Fill in the host environment variables shown in .env.example.');
  process.exitCode = 1;
} else {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  client.once(Events.ClientReady, async (ready) => {
    console.log('Everfall payment bot connected as ' + ready.user.tag);
    if (process.env.OPTIMUS_OWNERS) {
      try {
        const { start } = await import('./gateway.mjs');
        await start(client, config.guildId, process.env);
      } catch (e) {
        console.error('Management unavailable. Checkout remains active.', e.name);
      }
    }
  });
  client.on(Events.InteractionCreate, (interaction) => {
    handleButton(config, interaction).catch((error) =>
      console.warn('Everfall button reply failed', error.name),
    );
  });
  client.on(Events.Error, (error) => console.warn('Discord connection error', error.name));
  process.once('SIGTERM', () => client.destroy());
  process.once('SIGINT', () => client.destroy());
  try {
    await client.login(config.token);
  } catch (error) {
    console.error('Discord login failed. Check the bot token and connection.', error.name);
    client.destroy();
    process.exitCode = 1;
  }
}
