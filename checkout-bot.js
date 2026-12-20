import { MessageFlags } from 'discord.js';

const interactionId = /^everfall:(paid|verify|credit|deliver|deliver-confirm):(EF[0-9A-F]{22})(?::([0-9]{17,20}))?$/;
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

async function markDelivered(config, interaction, reference, messageId, fetcher) {
  const response = await fetcher(config.origin + '/api/discord/hosted-delivery/', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.apiToken },
    body: JSON.stringify({
      reference,
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      messageId,
      staffId: interaction.user.id,
    }),
  });
  const payload = await response.json();
  if (!response.ok) return payload.error || 'The checkout could not confirm delivery.';
  if (payload.state !== 'delivered') return 'The checkout did not mark this order delivered.';
  if (payload.alreadyDelivered) return 'This order was already marked as delivered.';
  return payload.ticketUpdated
    ? 'Order marked as delivered.'
    : 'Delivery saved. Refresh the ticket or check Admin → Orders.';
}

export async function handleButton(config, interaction, fetcher = fetch) {
  const [, action, ref, ticketMessageId] = interactionId.exec(interaction.customId ?? '') ?? [];
  if (!ref || interaction.guildId !== config.guildId) return;
  if (action === 'credit' ? !interaction.isModalSubmit() : !interaction.isButton()) return;
  const messageId = (action === 'credit' || action === 'deliver-confirm') ? ticketMessageId : interaction.message?.id;
  if (!isId(messageId) || (action !== 'deliver-confirm' && interaction.message && interaction.message.id !== messageId)) return;
  if (!hasStaffRole(interaction, config.staffRoleId)) {
    await interaction.reply({ content: 'Only assigned fulfillment staff can manage this order.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (action === 'deliver') {
    await interaction.reply({
      content: 'Confirm that all purchased items for `' + ref + '` have been **manually delivered in Minecraft**?',
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
      components: [{
        type: 1,
        components: [{
          type: 2,
          style: 3,
          label: 'Confirm delivered',
          custom_id: 'everfall:deliver-confirm:' + ref + ':' + messageId,
        }],
      }],
    });
    return;
  }
  if (action === 'deliver-confirm') {
    await interaction.deferUpdate();
    let result;
    try {
      result = await markDelivered(config, interaction, ref, messageId, fetcher);
    } catch (error) {
      const code = error.cause?.code ?? error.code ?? error.name;
      console.warn('Everfall delivery request failed', /^[A-Za-z0-9_]+$/.test(String(code)) ? code : 'UNKNOWN', 'origin', new URL(config.origin).hostname);
      result = 'Could not reach the Everfall checkout. Try again shortly.';
    }
    await interaction.editReply({ content: result, components: [], allowedMentions: { parse: [] } });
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
