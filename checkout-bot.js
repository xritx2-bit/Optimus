import { MessageFlags } from 'discord.js';

const interactionId = /^everfall:(paid|verify|credit):(EF[0-9A-F]{22})(?::([0-9]{17,20}))?$/;
const isId = value => typeof value === 'string' && /^\d{17,20}$/.test(value);

export function botConfiguration(env = process.env) {
  const config = {
    token: env.DISCORD_BOT_TOKEN,
    guildId: env.DISCORD_GUILD_ID || '1490395156707414016',
    staffRoleId: env.DISCORD_TICKET_STAFF_ROLE_ID,
    origin: env.EVERFALL_CHECKOUT_ORIGIN || 'https://www.everfallsmp.online',
    apiToken: env.EVERFALL_BOT_API_TOKEN,
  };
  if (!config.token || !isId(config.guildId) || !isId(config.staffRoleId) || config.staffRoleId === config.guildId ||
      !/^[\da-f]{64}$/i.test(config.apiToken ?? '')) return null;
  try {
    const origin = new URL(config.origin);
    if (origin.protocol !== 'https:' || origin.origin !== config.origin) return null;
  } catch {
    return null;
  }
  return config;
}

function hasStaffRole(interaction, roleId) {
  const roles = interaction.member?.roles;
  return Array.isArray(roles) ? roles.includes(roleId) : Boolean(roles?.cache?.has(roleId));
}

async function approve(config, interaction, reference, messageId, bankReference, fetcher) {
  const response = await fetcher(config.origin + '/api/discord/hosted-confirmation/', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.apiToken },
    body: JSON.stringify({
      reference,
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      messageId,
      ...(bankReference ? { bankReference } : {}),
      staffId: interaction.user.id,
    }),
  });
  const payload = await response.json();
  if (!response.ok) return payload.error || 'The checkout could not confirm this payment.';
  if (payload.state !== 'paid') return 'The checkout did not confirm this payment.';
  return payload.ticketUpdated
    ? 'Payment marked as paid.'
    : 'Payment was saved. Click the button again to refresh the ticket card.';
}

export async function handleButton(config, interaction, fetcher = fetch) {
  const [, action, ref, ticketMessageId] = interactionId.exec(interaction.customId ?? '') ?? [];
  if (!ref || interaction.guildId !== config.guildId) return;
  if (action === 'credit' ? !interaction.isModalSubmit() : !interaction.isButton()) return;
  const messageId = action === 'credit' ? ticketMessageId : interaction.message?.id;
  if (!isId(messageId) || (interaction.message && interaction.message.id !== messageId)) return;
  if (!hasStaffRole(interaction, config.staffRoleId)) {
    await interaction.reply({ content: 'Only assigned payment staff can mark this order paid.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (action === 'verify') {
    await interaction.showModal({
      custom_id: 'everfall:credit:' + ref + ':' + messageId,
      title: 'Verify UPI payment',
      components: [{
        type: 1,
        components: [{
          type: 4,
          custom_id: 'rrn',
          label: 'Verified 12-digit bank RRN',
          style: 1,
          min_length: 12,
          max_length: 12,
          required: true,
          placeholder: 'Check exact credited amount in bank first',
        }],
      }],
    });
    return;
  }
  const bankReference = action === 'credit' ? interaction.fields.getTextInputValue('rrn').trim() : undefined;
  if (action === 'credit' && !/^\d{12}$/.test(bankReference ?? '')) {
    await interaction.reply({ content: 'Enter the exact 12-digit numeric UPI bank RRN.', flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let result;
  try {
    result = await approve(config, interaction, ref, messageId, bankReference, fetcher);
  } catch (error) {
    const code = error.cause?.code ?? error.code ?? error.name;
    console.warn('Everfall checkout request failed', /^[A-Za-z0-9_]+$/.test(String(code)) ? code : 'UNKNOWN', 'origin', new URL(config.origin).hostname);
    result = 'Could not reach the Everfall checkout. Try again shortly.';
  }
  await interaction.editReply({ content: result, allowedMentions: { parse: [] } });
}
