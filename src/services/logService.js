const { EmbedBuilder } = require('discord.js');
const { hasEmbedLinksPermission } = require('../utils/permissions');

const NO_EMBED_PERM_MESSAGE = "I don't have permission to send embeds in this channel.";

function stripSnowflakeIds(text) {
  return String(text || '')
    .replace(/<@!?\d{6,}>/g, '@user')
    .replace(/\(\s*`?\d{6,}`?\s*\)/g, '')
    .replace(/\bid\s+\d{6,}\b/gi, 'id redacted')
    .replace(/`\d{6,}`/g, '`redacted`');
}

function normalizeEmbedField(field) {
  if (!field || typeof field !== 'object') return null;
  const rawName = String(field.name || '').trim();
  const safeName = rawName ? (rawName.length > 256 ? `${rawName.slice(0, 253)}...` : rawName) : 'Field';

  let rawValue = field.value;
  let textValue = '';
  if (rawValue !== null && rawValue !== undefined) {
    if (typeof rawValue === 'object') {
      try {
        textValue = JSON.stringify(rawValue);
      } catch {
        textValue = String(rawValue);
      }
    } else {
      textValue = String(rawValue);
    }
  }
  textValue = textValue.trim();
  if (!textValue) textValue = '-';
  const safeValue = textValue.length > 1024 ? `${textValue.slice(0, 1021)}...` : textValue;

  return {
    name: safeName,
    value: safeValue,
    inline: Boolean(field.inline),
  };
}

function buildModLogEmbed({
  title,
  moderator,
  target,
  reason,
  extraFields = [],
  color = 0x2b2d31,
}) {
  const rawTitle = String(title || '').trim();
  const safeTitle = rawTitle ? (rawTitle.length > 256 ? `${rawTitle.slice(0, 253)}...` : rawTitle) : 'Moderation Log';
  const embed = new EmbedBuilder().setTitle(safeTitle).setColor(color).setTimestamp(new Date());

  const fields = [];

  if (moderator) {
    const rawMod = stripSnowflakeIds(`${moderator.tag ?? moderator.username ?? 'Unknown'}`).trim() || 'Unknown';
    fields.push({
      name: 'Moderator',
      value: rawMod.length > 1024 ? `${rawMod.slice(0, 1021)}...` : rawMod,
      inline: false,
    });
  }

  if (target) {
    const rawTarget = stripSnowflakeIds(`${target.tag ?? target.username ?? 'Unknown'}`).trim() || 'Unknown';
    fields.push({
      name: 'Target',
      value: rawTarget.length > 1024 ? `${rawTarget.slice(0, 1021)}...` : rawTarget,
      inline: false,
    });
  }

  const rawReason = String(reason || '').trim() || 'No reason provided';
  fields.push({
    name: 'Reason',
    value: rawReason.length > 1024 ? `${rawReason.slice(0, 1021)}...` : rawReason,
    inline: false,
  });

  if (Array.isArray(extraFields)) {
    for (const f of extraFields) {
      const norm = normalizeEmbedField(f);
      if (norm) fields.push(norm);
    }
  }

  const safeFields = fields.slice(0, 25);
  if (safeFields.length > 0) {
    embed.addFields(safeFields);
  }

  return embed;
}

function sanitizeEmbedFields(embed) {
  const cloned = EmbedBuilder.from(embed);
  const fields = Array.isArray(cloned.data?.fields) ? cloned.data.fields : [];
  if (fields.length) {
    cloned.setFields(fields.map((field) => ({
      ...field,
      value: stripSnowflakeIds(field.value),
    })));
  }
  if (cloned.data?.description) cloned.setDescription(stripSnowflakeIds(cloned.data.description));
  return cloned;
}

function resolveGlobalLogChannelId(config, category = '') {
  const normalized = String(category || '').trim().toLowerCase();
  if (normalized === 'ai') {
    return config?.globalAiLogChannelId || config?.globalLogChannelId || null;
  }
  if (normalized === 'error' || normalized === 'errors') {
    return config?.globalErrorLogChannelId || config?.globalLogChannelId || config?.globalModActionsLogChannelId || null;
  }
  return config?.globalModActionsLogChannelId || config?.globalLogChannelId || null;
}

function buildUserIdRevealComponents(userId) {
  const id = String(userId || '').trim();
  if (!/^\d{6,}$/.test(id)) return [];
  return [{
    type: 1,
    components: [{
      type: 2,
      style: 2,
      custom_id: `loguserid:${id}`,
      label: 'Show user ID',
    }],
  }];
}

function isRateLimitError(err) {
  if (!err) return false;
  if (Number(err?.status) === 429) return true;
  const code = String(err?.code || '').toUpperCase();
  if (
    code === 'RATE_LIMIT' ||
    code === '429' ||
    code === 'GROQ_KEYS_RATE_LIMITED' ||
    code === 'HF_KEYS_RATE_LIMITED' ||
    code === 'GEMINI_KEYS_RATE_LIMITED'
  ) {
    return true;
  }
  const text = `${String(err?.message || '')}\n${String(err?.body || '')}`.toLowerCase();
  return (
    text.includes('rate limit') ||
    text.includes('rate_limit') ||
    text.includes('ratelimit') ||
    text.includes('too many requests') ||
    text.includes('rate-limited')
  );
}

async function logErrorToGlobalLog({ client, config, error, context = '', source = '', extraFields = [], bypassRateLimitCheck = false } = {}) {
  try {
    if (!error) return;
    if (!bypassRateLimitCheck && isRateLimitError(error)) return;

    const resolvedConfig = config || client?.__config;
    const globalLogChannelId = resolveGlobalLogChannelId(resolvedConfig, 'error');
    if (!globalLogChannelId || !client) return;

    const globalChannel = await client.channels.fetch(globalLogChannelId).catch(() => null);
    if (!globalChannel || !globalChannel.isTextBased()) return;

    const errMsg = error?.stack || error?.message || String(error || 'Unknown error');
    const sanitizedErrMsg = errMsg
      .replace(/gsk_[a-zA-Z0-9_-]{16,}/g, 'gsk_***')
      .replace(/sk-[a-zA-Z0-9_-]{20,}/g, 'sk-***')
      .replace(/hf_[a-zA-Z0-9_-]{20,}/g, 'hf_***');

    const truncatedErr = sanitizedErrMsg.length > 1000 ? `${sanitizedErrMsg.slice(0, 997)}...` : sanitizedErrMsg;
    const errorTitle = String(context || source || 'Error').slice(0, 100);

    const embed = new EmbedBuilder()
      .setTitle(`Error: ${errorTitle}`)
      .setColor(0xed4245)
      .setTimestamp(new Date());

    if (source && source !== context) {
      embed.addFields({ name: 'Source', value: `\`${String(source).slice(0, 100)}\``, inline: true });
    }
    if (context) {
      embed.addFields({ name: 'Context', value: `\`${String(context).slice(0, 100)}\``, inline: true });
    }
    if (Array.isArray(extraFields)) {
      for (const field of extraFields) {
        if (field?.name && field?.value) {
          embed.addFields({ name: String(field.name).slice(0, 256), value: String(field.value).slice(0, 1024), inline: !!field.inline });
        }
      }
    }
    embed.addFields({ name: 'Error Details', value: `\`\`\`js\n${truncatedErr}\n\`\`\``, inline: false });

    if (!hasEmbedLinksPermission(globalChannel, client.user)) {
      await globalChannel.send({
        content: `**Error: ${errorTitle}**\n${context ? `**Context:** \`${context}\`\n` : ''}\`\`\`js\n${truncatedErr}\n\`\`\``,
      }).catch(() => {});
    } else {
      await globalChannel.send({
        embeds: [embed],
      }).catch(() => {});
    }
  } catch (err) {
    console.error('Failed to log error to global log:', err);
  }
}

async function logCommandErrorToGlobalLog({ client, config, command, error } = {}) {
  try {
    if (!error) return;
    if (isRateLimitError(error)) return;

    const resolvedConfig = config || client?.__config;
    const globalLogChannelId = resolveGlobalLogChannelId(resolvedConfig, 'error');
    if (!globalLogChannelId || !client) return;

    const globalChannel = await client.channels.fetch(globalLogChannelId).catch(() => null);
    if (!globalChannel || !globalChannel.isTextBased()) return;

    const errMsg = error?.stack || error?.message || String(error || 'Unknown error');
    const truncatedErr = errMsg.length > 1000 ? `${errMsg.slice(0, 997)}...` : errMsg;
    const cmdName = String(command || 'unknown').slice(0, 100);

    const embed = new EmbedBuilder()
      .setTitle('Command Execution Error')
      .setColor(0xed4245)
      .setTimestamp(new Date())
      .addFields(
        { name: 'Command', value: `\`${cmdName}\``, inline: true },
        { name: 'Error', value: `\`\`\`js\n${truncatedErr}\n\`\`\``, inline: false },
      );

    if (!hasEmbedLinksPermission(globalChannel, client.user)) {
      await globalChannel.send({
        content: `**Command Execution Error**\n**Command:** \`${cmdName}\`\n**Error:**\n\`\`\`js\n${truncatedErr}\n\`\`\``,
      }).catch(() => {});
    } else {
      await globalChannel.send({
        embeds: [embed],
      }).catch(() => {});
    }
  } catch (err) {
    console.error('Failed to log command error to global log:', err);
  }
}

async function sendLogEmbed({ guild, config, getGuildConfig, client, category, globalComponents = [], skipGlobalLog = false } = {}, embed) {
  try {
    const guildCfg = guild?.id ? getGuildConfig(config, guild.id) : {};
    const inferredCategory = category || 'modactions';
    const globalLogChannelId = skipGlobalLog ? null : resolveGlobalLogChannelId(config, inferredCategory);

    const hasGuildLog = !!guildCfg.logChannelId;
    const hasGlobalLog = !!globalLogChannelId;
    if (!hasGuildLog && !hasGlobalLog) return;

    if (hasGuildLog) {
      const ch = await guild.channels.fetch(guildCfg.logChannelId).catch(() => null);
      if (ch && ch.isTextBased()) {
        if (!hasEmbedLinksPermission(ch, guild.members?.me || client?.user)) {
          await ch.send({ content: NO_EMBED_PERM_MESSAGE }).catch(() => {});
        } else {
          await ch.send({ embeds: [sanitizeEmbedFields(embed)] }).catch(() => {});
        }
      }
    }

    if (hasGlobalLog && globalLogChannelId !== guildCfg.logChannelId) {
      const globalChannel = client
        ? await client.channels.fetch(globalLogChannelId).catch(() => null)
        : await guild?.channels?.fetch(globalLogChannelId).catch(() => null);

      if (globalChannel && globalChannel.isTextBased()) {
        if (!hasEmbedLinksPermission(globalChannel, guild?.members?.me || client?.user)) {
          await globalChannel.send({ content: NO_EMBED_PERM_MESSAGE }).catch(() => {});
        } else {
          const globalEmbed = sanitizeEmbedFields(embed).addFields({
            name: 'Server',
            value: stripSnowflakeIds(guild?.name || 'Unknown'),
            inline: false,
          });
          await globalChannel.send({
            embeds: [globalEmbed],
            ...(Array.isArray(globalComponents) && globalComponents.length ? { components: globalComponents } : {}),
          }).catch(() => {});
        }
      }
    }
  } catch (e) {
    console.error('Failed to send log embed:', e);
  }
}

module.exports = {
  buildModLogEmbed,
  resolveGlobalLogChannelId,
  logCommandErrorToGlobalLog,
  logErrorToGlobalLog,
  isRateLimitError,
  sendLogEmbed,
  stripSnowflakeIds,
  buildUserIdRevealComponents,
};
