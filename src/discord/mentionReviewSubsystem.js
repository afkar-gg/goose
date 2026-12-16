const crypto = require('node:crypto');
const { isCreatorBypassUser } = require('../utils/creatorBypass');

let ActionRowBuilder;
let ButtonBuilder;
let ButtonStyle;

try {
  ({ ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js'));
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

  ButtonStyle = {
    Primary: 1,
    Secondary: 2,
    Success: 3,
    Danger: 4,
    Link: 5,
  };
}

function detectDangerousMentions(content = '') {
  const text = String(content || '');
  const hasEveryone = /@everyone/i.test(text);
  const hasHere = /@here/i.test(text);
  const roleMatches = [...text.matchAll(/<@&(\d+)>/g)];
  const roleIds = [...new Set(roleMatches.map((m) => m[1]))];
  const dangerous = hasEveryone || hasHere || roleIds.length > 0;
  return {
    dangerous,
    hasDangerous: dangerous,
    hasEveryone,
    hasHere,
    roleIds,
  };
}

function allowedMentionsApproved({ roleIds = [], allowEveryone = false } = {}) {
  const parse = [];
  if (allowEveryone) {
    parse.push('everyone');
  }
  return {
    parse,
    roles: Array.isArray(roleIds) ? roleIds : [],
    users: [],
    repliedUser: true,
  };
}

function buildMentionReviewRow(id) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`mentionReview:approve:${id}`)
      .setLabel('Approve')
      .setStyle(ButtonStyle?.Success || 3),
    new ButtonBuilder()
      .setCustomId(`mentionReview:reject:${id}`)
      .setLabel('Reject')
      .setStyle(ButtonStyle?.Danger || 4)
  );
}

function buildMentionReviewEmbedForScope({
  requestedBy,
  channelId,
  content,
  source = 'unknown',
  guild,
  includeServer = false,
  statusText = 'Pending Moderator Approval',
  color = 0xfee75c,
} = {}) {
  const fields = [
    { name: 'Source', value: String(source || 'unknown'), inline: true },
    {
      name: 'Requested By',
      value: requestedBy?.id ? `<@${requestedBy.id}> (${requestedBy.tag || requestedBy.id})` : 'Unknown',
      inline: true,
    },
    {
      name: 'Target Channel',
      value: channelId ? `<#${channelId}>` : 'Unknown',
      inline: true,
    },
  ];

  if (includeServer && guild?.id) {
    fields.push({
      name: 'Server',
      value: `${guild.name || 'Unknown'} (\`${guild.id}\`)`,
      inline: true,
    });
  }

  fields.push(
    {
      name: 'Content',
      value: String(content || '').slice(0, 1024) || '-',
      inline: false,
    },
    {
      name: 'Status',
      value: String(statusText || 'Pending Moderator Approval'),
      inline: false,
    }
  );

  return {
    title: 'Mention Review Required',
    color: Number(color) || 0xfee75c,
    fields,
    footer: { text: `Mention Review • ${statusText}` },
    timestamp: new Date().toISOString(),
  };
}

function buildMentionReviewEmbed(options = {}) {
  return buildMentionReviewEmbedForScope(options);
}

async function retry(fn, { retries = 2, delayMs = 250 } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i < retries && delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  throw lastErr;
}

function createMentionReviewSubsystem({
  client,
  config = {},
  getGuildConfig = () => ({}),
  retry: retryFn = retry,
  detectDangerousMentions: detectDangerousMentionsFn = detectDangerousMentions,
  allowedMentionsSafe = () => ({ parse: [] }),
  allowedMentionsAiReplyPing = (userIds = []) => ({ parse: [], users: userIds, repliedUser: true }),
  allowedMentionsApproved: allowedMentionsApprovedFn = allowedMentionsApproved,
  hasModPermission = () => false,
  CREATOR_USER_ID = '',
  buildMentionReviewRow: buildMentionReviewRowFn = buildMentionReviewRow,
  buildMentionReviewEmbedForScope: buildMentionReviewEmbedForScopeFn = buildMentionReviewEmbedForScope,
} = {}) {
  if (!client) throw new Error('createMentionReviewSubsystem requires client');

  const pendingMentionReviews = new Map();

  function buildMentionReviewEmbedsForPending(pending, guild, statusText, color) {
    const safeGuild = guild || { id: pending.guildId, name: 'Unknown' };
    const requestedBy = {
      id: pending.requestedById,
      tag: pending.requestedByTag || 'Unknown',
    };
    return {
      guild: buildMentionReviewEmbedForScopeFn({
        requestedBy,
        channelId: pending.targetChannelId,
        content: pending.content,
        source: pending.source,
        guild: safeGuild,
        includeServer: false,
        statusText,
        color,
      }),
      global: buildMentionReviewEmbedForScopeFn({
        requestedBy,
        channelId: pending.targetChannelId,
        content: pending.content,
        source: pending.source,
        guild: safeGuild,
        includeServer: true,
        statusText,
        color,
      }),
    };
  }

  async function updateMentionReviewMessages(reviewMessages, embeds, components = []) {
    if (!Array.isArray(reviewMessages) || reviewMessages.length === 0) return;

    for (const entry of reviewMessages) {
      const channel = await client.channels.fetch(entry.channelId).catch(() => null);
      if (!channel || !channel.isTextBased()) continue;

      const msg = await channel.messages.fetch(entry.messageId).catch(() => null);
      if (!msg) continue;

      const embed = entry.scope === 'global' ? embeds.global : embeds.guild;
      if (!embed) continue;

      await msg.edit({ embeds: [embed], components }).catch(() => {});
    }
  }

  async function requestMentionReview({
    guild,
    requestedBy,
    targetChannelId,
    replyToMessageId,
    content,
    source,
    noMentionsOnApprove = false,
    mentionUserIds = [],
  }) {
    const guildCfg = getGuildConfig(config, guild.id);
    const globalLogChannelId = config?.globalModActionsLogChannelId || config?.globalLogChannelId || null;
    const reviewTargets = [];

    if (guildCfg.logChannelId) {
      const logChannel = await guild.channels.fetch(guildCfg.logChannelId).catch(() => null);
      if (logChannel && logChannel.isTextBased()) {
        reviewTargets.push({ channel: logChannel, scope: 'guild' });
      }
    }

    if (globalLogChannelId && globalLogChannelId !== guildCfg.logChannelId) {
      const globalChannel = await client.channels.fetch(globalLogChannelId).catch(() => null);
      if (globalChannel && globalChannel.isTextBased()) {
        reviewTargets.push({ channel: globalChannel, scope: 'global' });
      }
    }

    if (reviewTargets.length === 0) {
      return {
        ok: false,
        reason: 'No log channel set. Use /setlogchannel or s.setglog modactions first.',
      };
    }

    const id = crypto.randomBytes(6).toString('hex');
    const row = buildMentionReviewRowFn(id);
    const reviewMessages = [];

    const embeds = {
      guild: buildMentionReviewEmbedForScopeFn({
        requestedBy,
        channelId: targetChannelId,
        content,
        source,
        guild,
        includeServer: false,
      }),
      global: buildMentionReviewEmbedForScopeFn({
        requestedBy,
        channelId: targetChannelId,
        content,
        source,
        guild,
        includeServer: true,
      }),
    };

    for (const target of reviewTargets) {
      const embed = target.scope === 'global' ? embeds.global : embeds.guild;
      if (!embed) continue;

      try {
        const msg = await target.channel.send({ embeds: [embed], components: [row] });
        reviewMessages.push({
          channelId: target.channel.id,
          messageId: msg.id,
          scope: target.scope,
        });
      } catch (e) {
        console.error('Failed to send mention-review message to log channel:', e);
      }
    }

    if (reviewMessages.length === 0) {
      return {
        ok: false,
        reason: 'Cant post to the log channel (missing perms?) set /setlogchannel or s.setglog modactions again',
      };
    }

    pendingMentionReviews.set(id, {
      id,
      guildId: guild.id,
      reviewMessages,
      targetChannelId,
      replyToMessageId,
      requestedById: requestedBy?.id,
      requestedByTag: requestedBy?.tag,
      source,
      content,
      noMentionsOnApprove,
      mentionUserIds: Array.isArray(mentionUserIds)
        ? mentionUserIds.map((id) => String(id || '').trim()).filter((id) => /^\d{5,}$/.test(id))
        : [],
      expiresAt: Date.now() + 60_000,
    });

    setTimeout(async () => {
      const p = pendingMentionReviews.get(id);
      if (!p) return;

      pendingMentionReviews.delete(id);

      const reviewGuild = guild || (await client.guilds.fetch(p.guildId).catch(() => null));
      const expiredEmbeds = buildMentionReviewEmbedsForPending(p, reviewGuild, 'Auto-rejected (timeout)', 0xed4245);
      await updateMentionReviewMessages(p.reviewMessages, expiredEmbeds, []);
    }, 60_000);

    return { ok: true, id };
  }

  async function sendWithMentionReview({
    guild,
    requestedBy,
    channel,
    replyToMessageId,
    content,
    source,
    allowedMentions,
    noMentionsOnApprove,
    mentionUserIds,
    files,
  }) {
    const danger = detectDangerousMentionsFn(content);
    const safeAllowedMentions = allowedMentions || allowedMentionsSafe();

    if (!danger.dangerous || noMentionsOnApprove) {
      try {
        let sentMessage = null;
        await retryFn(async () => {
          if (replyToMessageId) {
            sentMessage = await channel.send({
              content,
              allowedMentions: safeAllowedMentions,
              reply: { messageReference: replyToMessageId, failIfNotExists: false },
              files,
            });
          } else {
            sentMessage = await channel.send({ content, allowedMentions: safeAllowedMentions, files });
          }
        });
        return {
          sent: true,
          reviewed: false,
          messageId: sentMessage?.id || null,
        };
      } catch (e) {
        console.error('Failed to send message:', e);
        return { sent: false, reviewed: false, error: 'send failed (missing perms?)' };
      }
    }

    if (files && files.length > 0) {
      return { sent: false, reviewed: false, error: 'mentions+files not supported' };
    }

    let res;
    try {
      res = await requestMentionReview({
        guild,
        requestedBy,
        targetChannelId: channel.id,
        replyToMessageId,
        content,
        source,
        noMentionsOnApprove: !!noMentionsOnApprove,
        mentionUserIds,
      });
    } catch (e) {
      console.error('Mention review request failed:', e);
      return { sent: false, reviewed: true, error: 'mention review failed' };
    }

    if (!res.ok) return { sent: false, reviewed: true, error: res.reason };
    return { sent: false, reviewed: true, reviewId: res.id };
  }

  async function handleButtonInteraction(interaction) {
    const parts = String(interaction.customId || '').split(':');
    if (!(parts.length === 3 && parts[0] === 'mentionReview')) {
      return false;
    }

    const action = parts[1];
    const id = parts[2];

    const pending = pendingMentionReviews.get(id);
    if (!pending) {
      await interaction.reply({ content: 'This review is no longer active.', flags: 64 }).catch(() => {});
      return true;
    }

    const creatorBypass = isCreatorBypassUser(interaction.user?.id, CREATOR_USER_ID);
    if (!creatorBypass && !hasModPermission(interaction.memberPermissions || interaction.member)) {
      await interaction.reply({ content: 'You are not allowed to approve/reject.', flags: 64 }).catch(() => {});
      return true;
    }

    pendingMentionReviews.delete(id);

    const guild = await client.guilds.fetch(pending.guildId).catch(() => null);
    if (!guild) {
      await interaction.reply({ content: 'Guild not found.', flags: 64 }).catch(() => {});
      return true;
    }

    if (action === 'reject') {
      const embeds = buildMentionReviewEmbedsForPending(pending, guild, 'Rejected', 0xed4245);
      await updateMentionReviewMessages(pending.reviewMessages, embeds, []);
      await interaction.reply({ content: 'Rejected.', flags: 64 }).catch(() => {});
      return true;
    }

    try {
      const targetChannel = await guild.channels.fetch(pending.targetChannelId).catch(() => null);
      if (!targetChannel || !targetChannel.isTextBased()) throw new Error('Target channel invalid');

      const danger = detectDangerousMentionsFn(pending.content);
      const allowEveryone = danger.hasEveryone || danger.hasHere;

      const approvedAllowedMentions = pending.noMentionsOnApprove
        ? allowedMentionsAiReplyPing(pending.mentionUserIds || [])
        : allowedMentionsApprovedFn({ roleIds: danger.roleIds, allowEveryone });

      if (pending.replyToMessageId) {
        await targetChannel.send({
          content: pending.content,
          allowedMentions: approvedAllowedMentions,
          reply: { messageReference: pending.replyToMessageId, failIfNotExists: false },
        });
      } else {
        await targetChannel.send({
          content: pending.content,
          allowedMentions: approvedAllowedMentions,
        });
      }

      const embeds = buildMentionReviewEmbedsForPending(
        pending,
        guild,
        `Approved by ${interaction.user.tag}`,
        0x57f287
      );
      await updateMentionReviewMessages(pending.reviewMessages, embeds, []);

      await interaction.reply({ content: 'Approved and sent.', flags: 64 }).catch(() => {});
    } catch (e) {
      console.error('Approve send failed:', e);
      await interaction.reply({ content: 'Failed to send after approval.', flags: 64 }).catch(() => {});
    }

    return true;
  }

  return {
    pendingMentionReviews,
    sendWithMentionReview,
    handleButtonInteraction,
  };
}

module.exports = {
  createMentionReviewSubsystem,
  detectDangerousMentions,
  allowedMentionsApproved,
  buildMentionReviewEmbed,
  buildMentionReviewEmbedForScope,
  buildMentionReviewRow,
  retry,
};
