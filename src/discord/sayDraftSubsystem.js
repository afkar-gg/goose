const crypto = require('node:crypto');
const { parseDiscordMessageReferenceToken } = require('./messageReference');

let ActionRowBuilder;
let ButtonBuilder;
let ButtonStyle;
let ModalBuilder;
let TextInputBuilder;
let TextInputStyle;

try {
  ({ ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js'));
} catch {
  ActionRowBuilder = class ActionRowBuilder {
    constructor() {
      this.components = [];
    }

    addComponents(...components) {
      this.components.push(...components);
      return this;
    }
  };

  ButtonBuilder = class ButtonBuilder {
    constructor() {
      this.data = {};
    }

    setCustomId(customId) {
      this.data.custom_id = customId;
      return this;
    }

    setLabel(label) {
      this.data.label = label;
      return this;
    }

    setStyle(style) {
      this.data.style = style;
      return this;
    }

    setDisabled(disabled) {
      this.data.disabled = !!disabled;
      return this;
    }
  };

  ModalBuilder = class ModalBuilder {
    constructor() {
      this.data = { components: [] };
    }

    setCustomId(customId) {
      this.data.custom_id = customId;
      return this;
    }

    setTitle(title) {
      this.data.title = title;
      return this;
    }

    addComponents(...components) {
      this.data.components.push(...components);
      return this;
    }
  };

  TextInputBuilder = class TextInputBuilder {
    constructor() {
      this.data = {};
    }

    setCustomId(customId) {
      this.data.custom_id = customId;
      return this;
    }

    setLabel(label) {
      this.data.label = label;
      return this;
    }

    setStyle(style) {
      this.data.style = style;
      return this;
    }

    setRequired(required) {
      this.data.required = !!required;
      return this;
    }

    setPlaceholder(placeholder) {
      this.data.placeholder = placeholder;
      return this;
    }

    setValue(value) {
      this.data.value = value;
      return this;
    }
  };

  ButtonStyle = { Primary: 1, Secondary: 2, Success: 3, Danger: 4 };
  TextInputStyle = { Short: 1 };
}

const SAY_DRAFT_TTL_MS = 5 * 60_000;
const DISCORD_MESSAGE_CONTENT_LIMIT = 2000;

function toFieldValue(value, optionsOrMaxLength = 1024) {
  let maxLength = 1024;
  let fallback = 'None';
  if (typeof optionsOrMaxLength === 'number' && optionsOrMaxLength > 0) {
    maxLength = optionsOrMaxLength;
  } else if (typeof optionsOrMaxLength === 'string') {
    fallback = optionsOrMaxLength;
  } else if (optionsOrMaxLength && typeof optionsOrMaxLength === 'object') {
    if (typeof optionsOrMaxLength.maxLength === 'number' && optionsOrMaxLength.maxLength > 0) {
      maxLength = optionsOrMaxLength.maxLength;
    }
    if (typeof optionsOrMaxLength.fallback === 'string') {
      fallback = optionsOrMaxLength.fallback;
    }
  }
  const text = String(value || '').trim() || fallback;
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 3))}...`;
}

function createSayDraftSubsystem({
  client,
  config,
  getGuildConfig,
  sendWithMentionReview,
  buildModLogEmbed,
  sendLogEmbed,
  buildUserIdRevealComponents = () => [],
  allowedMentionsSafe,
  toEmbedFieldValue = toFieldValue,
  now = () => Date.now(),
  ttlMs = SAY_DRAFT_TTL_MS,
} = {}) {
  if (!client) throw new Error('createSayDraftSubsystem requires client');
  if (typeof sendWithMentionReview !== 'function') throw new Error('createSayDraftSubsystem requires sendWithMentionReview');
  if (typeof allowedMentionsSafe !== 'function') throw new Error('createSayDraftSubsystem requires allowedMentionsSafe');

  const pendingSayDrafts = new Map();

  function discardDraft(draft) {
    if (!draft) return;
    draft.content = '';
    draft.replyRef = null;
    draft.requestedBy = null;
    draft.targetGuild = null;
    draft.targetChannel = null;
  }

  function isExpired(draft) {
    return !draft || now() - draft.createdAt > ttlMs;
  }

  function buildRow(id, disabled = false) {
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`sayDraft:confirm:${id}`)
        .setLabel('Confirm')
        .setStyle(ButtonStyle.Success)
        .setDisabled(disabled),
      new ButtonBuilder()
        .setCustomId(`sayDraft:setreply:${id}`)
        .setLabel('Set reply')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(disabled),
      new ButtonBuilder()
        .setCustomId(`sayDraft:clearreply:${id}`)
        .setLabel('Clear reply')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(disabled),
      new ButtonBuilder()
        .setCustomId(`sayDraft:cancel:${id}`)
        .setLabel('Cancel')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(disabled)
    );
  }

  function buildPayload(draft, statusText = 'Waiting for confirmation.', disabled = false) {
    const replyText = draft.replyRef?.messageId ? `\`${draft.replyRef.messageId}\`` : 'None';
    return {
      embeds: [{
        title: 'Confirm say message',
        color: disabled ? 0x5865f2 : 0x57f287,
        fields: [
          { name: 'Destination', value: `<#${draft.targetChannelId}> (\`${draft.targetChannelId}\`)`, inline: false },
          { name: 'Text', value: toEmbedFieldValue(draft.content, { maxLength: 1024, fallback: '(empty)' }), inline: false },
          { name: 'Reply to', value: replyText, inline: false },
        ],
        footer: { text: statusText },
      }],
      components: [buildRow(draft.id, disabled)],
      allowedMentions: allowedMentionsSafe(),
    };
  }

  function buildModal(draft) {
    const input = new TextInputBuilder()
      .setCustomId('reply_ref')
      .setLabel('Reply message ID or URL')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setPlaceholder('123456789012345678 or https://discord.com/channels/...');

    if (draft.replyRef?.messageId && typeof input.setValue === 'function') {
      input.setValue(draft.replyRef.messageId);
    }

    return new ModalBuilder()
      .setCustomId(`sayReply:${draft.id}`)
      .setTitle('Set reply target')
      .addComponents(new ActionRowBuilder().addComponents(input));
  }

  function validateContent(content) {
    const text = String(content || '').trim();
    if (!text) return { ok: false, reason: 'say text cannot be empty' };
    if (text.length > DISCORD_MESSAGE_CONTENT_LIMIT) {
      return { ok: false, reason: `say text is too long (${text.length}/${DISCORD_MESSAGE_CONTENT_LIMIT} characters)` };
    }
    return { ok: true, content: text };
  }

  function createDraft({ requestedBy, guild, channel, content }) {
    const valid = validateContent(content);
    if (!valid.ok) return valid;

    const id = crypto.randomBytes(6).toString('hex');
    const draft = {
      id,
      requestedById: String(requestedBy?.id || ''),
      requestedByTag: String(requestedBy?.tag || requestedBy?.username || 'Unknown'),
      requestedBy,
      targetGuildId: String(guild?.id || channel?.guildId || ''),
      targetChannelId: String(channel?.id || ''),
      targetGuild: guild || null,
      targetChannel: channel || null,
      content: valid.content,
      replyRef: null,
      createdAt: now(),
      panelChannelId: null,
      panelMessageId: null,
    };

    pendingSayDrafts.set(id, draft);
    const timer = setTimeout(() => expireDraft(id), ttlMs);
    if (typeof timer.unref === 'function') timer.unref();

    return { ok: true, id, payload: buildPayload(draft), draft };
  }

  function attachDraftMessage(id, message) {
    const draft = pendingSayDrafts.get(id);
    if (!draft || !message) return;
    draft.panelChannelId = String(message.channel?.id || message.channelId || '');
    draft.panelMessageId = String(message.id || '');
  }

  async function expireDraft(id) {
    const draft = pendingSayDrafts.get(id);
    if (!draft || !isExpired(draft)) return;
    pendingSayDrafts.delete(id);

    const message = await resolvePanelMessage(draft);
    if (message?.edit) {
      await message.edit(buildPayload(draft, 'Expired.', true)).catch(() => {});
    }
    discardDraft(draft);
  }

  async function resolvePanelMessage(draft) {
    if (!draft.panelChannelId || !draft.panelMessageId) return null;
    const channel = await client.channels?.fetch?.(draft.panelChannelId).catch(() => null);
    if (!channel?.messages?.fetch) return null;
    return channel.messages.fetch(draft.panelMessageId).catch(() => null);
  }

  function getDraftForInteraction(interaction, id) {
    const draft = pendingSayDrafts.get(id);
    if (!draft) return { ok: false, reason: 'This say draft is no longer active.' };
    if (String(interaction.user?.id || '') !== draft.requestedById) {
      return { ok: false, reason: 'This say draft belongs to another user.' };
    }
    if (isExpired(draft)) {
      pendingSayDrafts.delete(id);
      return { ok: false, reason: 'This say draft has expired.' };
    }
    return { ok: true, draft };
  }

  async function resolveTarget(draft) {
    let guild = draft.targetGuild || client.guilds?.cache?.get?.(draft.targetGuildId) || null;
    if (!guild && typeof client.guilds?.fetch === 'function') {
      guild = await client.guilds.fetch(draft.targetGuildId).catch(() => null);
    }
    let channel = draft.targetChannel || null;
    if (!channel?.isTextBased?.() && guild?.channels?.fetch) {
      channel = await guild.channels.fetch(draft.targetChannelId).catch(() => null);
    }
    if (!channel?.isTextBased?.() && client.channels?.fetch) {
      channel = await client.channels.fetch(draft.targetChannelId).catch(() => null);
    }
    return { guild, channel };
  }

  async function handleButtonInteraction(interaction) {
    const parts = String(interaction.customId || '').split(':');
    if (!(parts.length === 3 && parts[0] === 'sayDraft')) return false;

    const action = parts[1];
    const id = parts[2];
    const found = getDraftForInteraction(interaction, id);
    if (!found.ok) {
      await interaction.reply({ content: found.reason, ephemeral: true }).catch(() => {});
      return true;
    }

    const draft = found.draft;
    if (action === 'setreply') {
      await interaction.showModal(buildModal(draft)).catch(async () => {
        await interaction.reply({ content: 'Could not open reply prompt.', ephemeral: true }).catch(() => {});
      });
      return true;
    }

    if (action === 'clearreply') {
      draft.replyRef = null;
      await interaction.update(buildPayload(draft)).catch(() => {});
      return true;
    }

    if (action === 'cancel') {
      pendingSayDrafts.delete(id);
      await interaction.update(buildPayload(draft, 'Cancelled.', true)).catch(() => {});
      discardDraft(draft);
      return true;
    }

    if (action !== 'confirm') return true;

    const target = await resolveTarget(draft);
    if (!target.guild || !target.channel?.isTextBased?.()) {
      await interaction.reply({ content: 'Target channel is no longer available.', ephemeral: true }).catch(() => {});
      return true;
    }

    const valid = validateContent(draft.content);
    if (!valid.ok) {
      pendingSayDrafts.delete(id);
      await interaction.update(buildPayload(draft, valid.reason, true)).catch(() => {});
      return true;
    }

    const res = await sendWithMentionReview({
      guild: target.guild,
      requestedBy: draft.requestedBy || interaction.user,
      channel: target.channel,
      replyToMessageId: draft.replyRef?.messageId || null,
      content: draft.content,
      source: 'say',
      allowedMentions: allowedMentionsSafe(),
    });

    pendingSayDrafts.delete(id);
    const status = res.reviewed && !res.sent
      ? (res.error ? `Blocked: ${res.error}` : 'Sent for review in the log channel.')
      : (res.sent ? 'Sent.' : (res.error || 'Failed to send.'));
    await interaction.update(buildPayload(draft, status, true)).catch(() => {});

    if (buildModLogEmbed && sendLogEmbed) {
      const embed = buildModLogEmbed({
        title: 'Say command used',
        moderator: draft.requestedBy || interaction.user,
        target: null,
        reason: 'N/A',
        extraFields: [
          { name: 'Channel', value: `<#${target.channel.id}> (\`${target.channel.id}\`)`, inline: false },
          { name: 'Text', value: toEmbedFieldValue(draft.content, { maxLength: 1024 }), inline: false },
          ...(draft.replyRef?.messageId ? [{ name: 'Reply to', value: `\`${draft.replyRef.messageId}\``, inline: false }] : []),
          { name: 'Reviewed', value: String(!!res.reviewed), inline: true },
        ],
        color: 0x57f287,
      });
      await sendLogEmbed({
        guild: target.guild,
        config,
        getGuildConfig,
        client,
        globalComponents: buildUserIdRevealComponents(draft.requestedById),
      }, embed);
    }

    discardDraft(draft);

    return true;
  }

  async function respondToModal(interaction, payload) {
    if (typeof interaction.update === 'function') {
      await interaction.update(payload).catch(async () => {
        await interaction.reply({ content: 'Reply target updated.', flags: 64 }).catch(() => {});
      });
      return;
    }
    if (interaction.message?.edit) {
      await interaction.message.edit(payload).catch(() => {});
    }
    await interaction.reply({ content: 'Reply target updated.', flags: 64 }).catch(() => {});
  }

  async function handleModalSubmit(interaction) {
    const parts = String(interaction.customId || '').split(':');
    if (!(parts.length === 2 && parts[0] === 'sayReply')) return false;

    const id = parts[1];
    const found = getDraftForInteraction(interaction, id);
    if (!found.ok) {
      await interaction.reply({ content: found.reason, flags: 64 }).catch(() => {});
      return true;
    }

    const draft = found.draft;
    const raw = interaction.fields?.getTextInputValue?.('reply_ref') || '';
    const ref = parseDiscordMessageReferenceToken(raw);
    if (!ref) {
      await interaction.reply({ content: 'Enter a valid message ID or Discord message URL.', flags: 64 }).catch(() => {});
      return true;
    }

    if (ref.guildId && String(ref.guildId) !== draft.targetGuildId) {
      await interaction.reply({ content: 'Reply message server does not match target channel.', flags: 64 }).catch(() => {});
      return true;
    }
    if (ref.channelId && String(ref.channelId) !== draft.targetChannelId) {
      await interaction.reply({ content: 'Reply message channel does not match target channel.', flags: 64 }).catch(() => {});
      return true;
    }

    draft.replyRef = ref;
    await respondToModal(interaction, buildPayload(draft));
    return true;
  }

  return {
    pendingSayDrafts,
    createDraft,
    attachDraftMessage,
    handleButtonInteraction,
    handleModalSubmit,
  };
}

module.exports = {
  createSayDraftSubsystem,
  DISCORD_MESSAGE_CONTENT_LIMIT,
};
