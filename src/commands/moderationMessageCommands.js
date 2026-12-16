const { isCreatorBypassUser } = require('../utils/creatorBypass');
const { parseDurationToMs } = require('../utils/time');
const {
  addAutoRespondMessage,
  getAutoRespondMessages,
  removeAutoRespondMessage,
  syncAutoRespondConfig,
} = require('../utils/autorespond');
const {
  UNDISABLEABLE_COMMANDS,
  formatDisabledCommands,
  normalizeCommandName,
  normalizeDisabledCommands,
} = require('./commandDisable');
const {
  normalizeSnowflakeList,
  parseAutorespondTargetArgs,
  mentionAutorespondTarget,
  formatAutorespondTargetLabel,
  formatAutorespondIgnoredList,
} = require('./autorespondIgnore');
const { hasAdministratorPermission, hasEmbedLinksPermission } = require('../utils/permissions');
const { defaultCommandAllowedMentions } = require('../utils/discord');

const {
  NO_EMBED_PERM_MESSAGE,
  KNOWLEDGE_MAX_LINES,
  KNOWLEDGE_MAX_LINE_CHARS,
  KNOWLEDGE_MAX_TOTAL_CHARS,
  hasManageGuildPermission,
  parseKnowledgeLines,
  buildKnowledgeUsageEmbed,
  buildKnowledgeListEmbed,
  buildAutorespondUsageEmbed,
  buildAutorespondStatusEmbed,
} = require('./moderationCommon');

function normalizeReplyPayload(payload, allowedMentions) {
  if (typeof payload === 'string') {
    return {
      content: payload,
      allowedMentions,
    };
  }

  return {
    ...(payload && typeof payload === 'object' ? payload : {}),
    allowedMentions: payload?.allowedMentions || allowedMentions,
  };
}

async function replyCommand(message, payload, deps = {}) {
  const allowedMentions = typeof deps.allowedMentionsCommandReply === 'function'
    ? deps.allowedMentionsCommandReply()
    : defaultCommandAllowedMentions();
  const normalized = normalizeReplyPayload(payload, allowedMentions);

  const embeds = Array.isArray(normalized.embeds) ? normalized.embeds : (normalized.embeds ? [normalized.embeds] : []);
  if (embeds.length > 0 && !hasEmbedLinksPermission(message.channel, message.guild?.members?.me || message.client?.user)) {
    delete normalized.embeds;
    normalized.content = normalized.content
      ? `${normalized.content}\n\n*${NO_EMBED_PERM_MESSAGE}*`
      : NO_EMBED_PERM_MESSAGE;
  }

  try {
    return await message.reply(normalized);
  } catch (err) {
    if (embeds.length > 0 && (err?.code === 50013 || err?.message?.toLowerCase()?.includes('embed') || err?.message?.toLowerCase()?.includes('permission'))) {
      return await message.reply({ content: NO_EMBED_PERM_MESSAGE, allowedMentions }).catch(() => {});
    }
    throw err;
  }
}

async function handleModerationPrefixCommand({
  cmd,
  args,
  prefix,
  message,
  guildCfg,
  deps,
}) {
  if (!message?.guild || !guildCfg) return false;

  const {
    hasBanPermission,
    hasModPermission,
    getRandomTriggerPercentForGuild,
    clampRandomTriggerPercent,
    formatPercent,
    DEFAULT_AI_RANDOM_TRIGGER_PERCENT,
    MAX_AI_RANDOM_TRIGGER_PERCENT = 10,
    saveConfig,
    buildModLogEmbed,
    sendLogEmbed,
    config,
    getGuildConfig,
    client,
    PermissionsBitField,
    CREATOR_USER_ID,
    hasCreatorWhitelistAccess,
    pickRoast,
    allowedMentionsCommandReply,
  } = deps;
  const replyDeps = { allowedMentionsCommandReply };

  const creatorBypass = isCreatorBypassUser(message.author?.id, CREATOR_USER_ID);
  const creatorAccess = typeof hasCreatorWhitelistAccess === 'function'
    ? hasCreatorWhitelistAccess(config, message.author?.id)
    : creatorBypass;

  if (cmd === 'honeypot') {
    if (!creatorBypass && !hasBanPermission(message.member)) {
      await replyCommand(message, 'You need **Ban Members** (or **Administrator**) permission to use this command.', replyDeps);
      return true;
    }

    const sub = (args[0] || '').toLowerCase();

    if (!Array.isArray(guildCfg.honeypots)) {
      guildCfg.honeypots = [];
    }

    if (sub === 'list') {
      if (guildCfg.honeypots.length === 0) {
        await replyCommand(message, 'No honeypots are set on this server.', replyDeps);
      } else {
        const lines = guildCfg.honeypots.map((h, i) => {
          const modeLabel = h.mode === 'softban' ? 'Softban' : `Mute (${h.muteDuration || '?'})`;
          return `**${i + 1}.** <#${h.channelId}> — ${modeLabel}`;
        });
        await replyCommand(message, `**Honeypot channels:**\n${lines.join('\n')}`, replyDeps);
      }
      return true;
    }

    if (sub === 'remove') {
      const targetChannel = message.mentions.channels.first() || message.channel;
      const idx = guildCfg.honeypots.findIndex(h => h.channelId === targetChannel.id);
      if (idx === -1) {
        await replyCommand(
          message,
          `No honeypot is set on ${targetChannel}.`,
          replyDeps
        );
      } else {
        guildCfg.honeypots.splice(idx, 1);
        saveConfig(config);

        await replyCommand(message, `Honeypot removed from ${targetChannel}.`, replyDeps);

        const embed = buildModLogEmbed({
          title: 'Honeypot removed',
          moderator: message.author,
          target: null,
          reason: 'Remove honeypot',
          extraFields: [
            { name: 'Channel', value: `${targetChannel} (\`${targetChannel.id}\`)`, inline: false },
            { name: 'Message', value: `[Jump](${message.url})`, inline: false },
          ],
          color: 0xfee75c,
        });
        await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client, skipGlobalLog: true }, embed);
      }
      return true;
    }

    if (sub === 'set') {
      const mode = (args[1] || '').toLowerCase();
      if (mode !== 'softban' && mode !== 'mute') {
        await replyCommand(
          message,
          'Usage: `s.honeypot set <softban|mute> <duration> [#channel]`\n- `s.honeypot set softban` — softban mode\n- `s.honeypot set mute 10m` — mute mode with duration',
          replyDeps
        );
        return true;
      }

      let muteDurationRaw = null;

      if (mode === 'mute') {
        muteDurationRaw = args[2];
        if (!muteDurationRaw) {
          await replyCommand(
            message,
            'You must specify a duration for mute mode. Example: `s.honeypot set mute 10m`',
            replyDeps
          );
          return true;
        }

        const durationMs = parseDurationToMs(muteDurationRaw);
        if (!durationMs || durationMs <= 0) {
          await replyCommand(
            message,
            `Invalid duration \`${muteDurationRaw}\`. Use formats like \`10m\`, \`1h\`, \`3d\`.`,
            replyDeps
          );
          return true;
        }

        if (durationMs > 28 * 24 * 60 * 60 * 1000) {
          await replyCommand(
            message,
            'Mute duration cannot exceed 28 days.',
            replyDeps
          );
          return true;
        }
      }

      const targetChannel = message.mentions.channels.first() || message.channel;

      const existing = guildCfg.honeypots.find(h => h.channelId === targetChannel.id);
      if (existing) {
        existing.mode = mode;
        existing.muteDuration = mode === 'mute' ? muteDurationRaw : null;
      } else {
        guildCfg.honeypots.push({
          channelId: targetChannel.id,
          mode,
          muteDuration: mode === 'mute' ? muteDurationRaw : null,
        });
      }
      saveConfig(config);

      const modeLabel = mode === 'softban' ? 'softban' : `mute (${muteDurationRaw})`;
      await replyCommand(
        message,
        `Honeypot set on ${targetChannel} — mode: **${modeLabel}**.`,
        replyDeps
      );

      const embed = buildModLogEmbed({
        title: 'Honeypot set',
        moderator: message.author,
        target: null,
        reason: `Set honeypot (${modeLabel})`,
        extraFields: [
          { name: 'Channel', value: `${targetChannel} (\`${targetChannel.id}\`)`, inline: false },
          { name: 'Mode', value: modeLabel, inline: true },
          { name: 'Message', value: `[Jump](${message.url})`, inline: false },
        ],
        color: 0x5865f2,
      });
      await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client, skipGlobalLog: true }, embed);
      return true;
    }

    await replyCommand(
      message,
      'Usage: `s.honeypot <set|list|remove> <softban|mute> [duration] [#channel]`',
      replyDeps
    );
    return true;
  }

  if (cmd === 'setlogchannel' || cmd === 'setlogch') {
    if (!creatorBypass && !hasModPermission(message.member)) {
      await replyCommand(message, 'You need **Manage Messages** (or similar moderator permissions) to use this command.', replyDeps);
      return true;
    }

    guildCfg.logChannelId = message.channel.id;
    saveConfig(config);

    await replyCommand(message, `Log channel set to ${message.channel}.`, replyDeps);

    const embed = buildModLogEmbed({
      title: 'Log channel updated',
      moderator: message.author,
      target: null,
      reason: 'Set log channel',
      extraFields: [
        { name: 'Channel', value: `${message.channel} (\`${message.channel.id}\`)`, inline: false },
        { name: 'Message', value: `[Jump](${message.url})`, inline: false },
      ],
      color: 0x5865f2,
    });
    await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
    return true;
  }

  if (cmd === 'attachments') {
    if (!creatorAccess) {
      await replyCommand(message, typeof pickRoast === 'function' ? pickRoast() : 'creator only', replyDeps);
      return true;
    }

    const mode = (args[0] || '').trim().toLowerCase();
    const current = !!config.allowAttachments;

    if (mode === 'status') {
      await replyCommand(message, `Global attachment reading is currently **${current ? 'enabled' : 'disabled'}**.`, replyDeps);
      return true;
    }

    let next = current;
    if (!mode || mode === 'toggle') next = !current;
    else if (mode === 'on' || mode === 'enable' || mode === 'enabled') next = true;
    else if (mode === 'off' || mode === 'disable' || mode === 'disabled') next = false;

    config.allowAttachments = next;
    saveConfig(config);

    await replyCommand(message, `Global attachment reading ${next ? 'enabled' : 'disabled'}. Allowed: images, .txt, .js, .lua.`, replyDeps);

    const embed = buildModLogEmbed({
      title: 'Global attachment reading updated',
      moderator: message.author,
      target: null,
      reason: `Set global attachments ${next ? 'on' : 'off'}`,
      extraFields: [
        { name: 'Enabled', value: String(next), inline: true },
        { name: 'Scope', value: 'Global', inline: true },
        { name: 'Message', value: `[Jump](${message.url})`, inline: false },
      ],
      color: 0x5865f2,
    });
    await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
    return true;
  }

  if (cmd === 'weao') {
    if (!creatorAccess) {
      await replyCommand(message, typeof pickRoast === 'function' ? pickRoast() : 'creator only', replyDeps);
      return true;
    }

    const mode = (args[0] || 'status').trim().toLowerCase();
    const current = !!guildCfg.weaoEnabled;

    if (mode === 'status') {
      await replyCommand(message, `WEAO API is **${current ? 'enabled' : 'disabled'}** for this server.`, replyDeps);
      return true;
    }

    let next = current;
    if (mode === 'on' || mode === 'enable' || mode === 'enabled' || mode === 'true' || mode === '1') next = true;
    else if (mode === 'off' || mode === 'disable' || mode === 'disabled' || mode === 'false' || mode === '0') next = false;
    else if (mode === 'toggle') next = !current;
    else {
      await replyCommand(message, `Usage: \`${prefix}weao <on|off|toggle|status>\``, replyDeps);
      return true;
    }

    guildCfg.weaoEnabled = next;
    saveConfig(config);
    await replyCommand(message, `WEAO API ${next ? 'enabled' : 'disabled'} for this server.`, replyDeps);
    return true;
  }

  if (cmd === 'setprefix') {
    if (!creatorBypass && !hasBanPermission(message.member)) {
      await replyCommand(message, 'You need **Ban Members** (or **Administrator**) permission to use this command.', replyDeps);
      return true;
    }

    const nextPrefix = (args[0] || '').trim();
    if (!nextPrefix) {
      await replyCommand(message, `Usage: \`${prefix}setprefix <newPrefix>\``, replyDeps);
      return true;
    }

    guildCfg.prefix = nextPrefix;
    saveConfig(config);

    await replyCommand(message, `Prefix updated to \`${nextPrefix}\``, replyDeps);
    return true;
  }

  if (cmd === 'disable') {
    if (!creatorBypass && !hasManageGuildPermission(message.member, PermissionsBitField)) {
      await replyCommand(message, 'You need **Manage Server** permission to use this command.', replyDeps);
      return true;
    }

    const action = String(args[0] || '').trim().toLowerCase();
    if (!action || action === 'status' || action === 'list') {
      await replyCommand(message, `Disabled commands: ${formatDisabledCommands(guildCfg)}`, replyDeps);
      return true;
    }

    const target = normalizeCommandName(action);
    if (!target || UNDISABLEABLE_COMMANDS.has(target)) {
      await replyCommand(message, `Usage: \`${prefix}disable <command|list>\``, replyDeps);
      return true;
    }

    const current = normalizeDisabledCommands(guildCfg.disabledCommands);
    const wasDisabled = current.includes(target);
    guildCfg.disabledCommands = wasDisabled
      ? current.filter((name) => name !== target)
      : [...current, target];
    saveConfig(config);

    await replyCommand(message, `Command \`${target}\` ${wasDisabled ? 'enabled' : 'disabled'} for this server.`, replyDeps);
    return true;
  }

  if (cmd === 'knowledge') {
    const hasAdmin = hasAdministratorPermission(message.member, PermissionsBitField);
    if (!creatorBypass && !hasAdmin) {
      await replyCommand(message, 'You need **Administrator** permission to use this command.', replyDeps);
      return true;
    }

    const action = String(args[0] || 'help').trim().toLowerCase();
    const maxLines = KNOWLEDGE_MAX_LINES;
    const maxLineChars = KNOWLEDGE_MAX_LINE_CHARS;
    const maxChars = KNOWLEDGE_MAX_TOTAL_CHARS;
    const currentLines = Array.isArray(guildCfg.knowledgeLines) ? guildCfg.knowledgeLines : [];

    if (action === 'help') {
      await replyCommand(message, { embeds: [buildKnowledgeUsageEmbed(prefix)] }, replyDeps);
      return true;
    }

    if (action === 'list') {
      await replyCommand(message, { embeds: [buildKnowledgeListEmbed(currentLines, { maxLines, maxChars })] }, replyDeps);
      return true;
    }

    if (action === 'clear') {
      const removedCount = currentLines.length;
      guildCfg.knowledgeLines = [];
      saveConfig(config);
      await replyCommand(message, 'Server knowledge cleared.', replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server knowledge updated',
        moderator: message.author,
        target: null,
        reason: 'Cleared server knowledge',
        extraFields: [
          { name: 'Removed lines', value: String(removedCount), inline: true },
          { name: 'Stored lines', value: '0', inline: true },
          { name: 'Message', value: `[Jump](${message.url})`, inline: false },
        ],
        color: 0xed4245,
      });
      await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'remove') {
      const index = Number(args[1]);
      if (!Number.isInteger(index) || index < 1 || index > currentLines.length) {
        await replyCommand(message, `Usage: \`${prefix}knowledge remove <lineNumber>\``, replyDeps);
        return true;
      }
      const removed = currentLines.splice(index - 1, 1)[0] || '';
      guildCfg.knowledgeLines = currentLines;
      saveConfig(config);
      await replyCommand(message, `Removed knowledge line ${index}: ${removed}`, replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server knowledge updated',
        moderator: message.author,
        target: null,
        reason: 'Removed knowledge line',
        extraFields: [
          { name: 'Index', value: String(index), inline: true },
          { name: 'Stored lines', value: String(currentLines.length), inline: true },
          { name: 'Removed text', value: removed.length > 1000 ? `${removed.slice(0, 997)}...` : (removed || '(empty)'), inline: false },
          { name: 'Message', value: `[Jump](${message.url})`, inline: false },
        ],
        color: 0xed4245,
      });
      await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'add') {
      const rawBody = String(message.content || '').slice(`${prefix}${cmd}`.length).trimStart();
      const rawText = rawBody.replace(/^add\s*/i, '');
      const incoming = parseKnowledgeLines(rawText);
      if (incoming.length === 0) {
        await replyCommand(message, `Usage: \`${prefix}knowledge add <text>\` (multiline supported)`, replyDeps);
        return true;
      }

      const oversizedLine = incoming.find((line) => line.length > maxLineChars);
      if (oversizedLine) {
        await replyCommand(message, `Cannot add: a knowledge line exceeds the ${maxLineChars} character limit (${oversizedLine.length} chars).`, replyDeps);
        return true;
      }

      if (currentLines.length + incoming.length > maxLines) {
        await replyCommand(message, `Cannot add: total would exceed ${maxLines} lines limit (currently ${currentLines.length}/${maxLines} lines, attempting to add ${incoming.length}).`, replyDeps);
        return true;
      }

      const currentChars = currentLines.join('\n').length;
      const incomingChars = incoming.join('\n').length;
      if (currentChars + incomingChars > maxChars) {
        await replyCommand(message, `Cannot add: total would exceed ${maxChars} character limit (currently ${currentChars}/${maxChars}).`, replyDeps);
        return true;
      }

      const next = [...currentLines, ...incoming];
      guildCfg.knowledgeLines = next;
      saveConfig(config);
      await replyCommand(message, `Added ${incoming.length} line(s). Total: ${next.length}/${maxLines} lines, ${next.join('\n').length}/${maxChars} characters.`, replyDeps);

      const preview = incoming.slice(0, 5).join('\n');
      const embed = buildModLogEmbed({
        title: 'Server knowledge updated',
        moderator: message.author,
        target: null,
        reason: 'Added knowledge line(s)',
        extraFields: [
          { name: 'Added lines', value: String(incoming.length), inline: true },
          { name: 'Stored lines', value: String(next.length), inline: true },
          { name: 'Preview', value: preview.length > 1000 ? `${preview.slice(0, 997)}...` : (preview || '(empty)'), inline: false },
          { name: 'Message', value: `[Jump](${message.url})`, inline: false },
        ],
        color: 0x57f287,
      });
      await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    await replyCommand(message, { embeds: [buildKnowledgeUsageEmbed(prefix)] }, replyDeps);
    return true;
  }

  if (cmd === 'autorespond') {
    if (!creatorBypass && !hasModPermission(message.member)) {
      await replyCommand(message, 'You need **Manage Messages** (or similar moderator permissions) to use this command.', replyDeps);
      return true;
    }

    const action = String(args[0] || 'help').trim().toLowerCase();
    const ignoredUsers = normalizeSnowflakeList(guildCfg.autoRespondIgnoredUserIds);
    const ignoredRoles = normalizeSnowflakeList(guildCfg.autoRespondIgnoredRoleIds);

    if (action === 'help') {
      await replyCommand(message, { embeds: [buildAutorespondUsageEmbed(prefix)] }, replyDeps);
      return true;
    }

    if (action === 'show' || action === 'status') {
      const enabled = !!guildCfg.autoRespondEnabled;
      const triggers = getAutoRespondMessages(guildCfg);
      await replyCommand(message, {
        embeds: [buildAutorespondStatusEmbed({
          enabled,
          triggers,
          ignoredUserCount: ignoredUsers.length,
          ignoredRoleCount: ignoredRoles.length,
        })],
      }, replyDeps);
      return true;
    }

    if (action === 'ignored' || action === 'ignorelist' || action === 'listignored') {
      await replyCommand(message, formatAutorespondIgnoredList(ignoredUsers, ignoredRoles), replyDeps);
      return true;
    }

    if (action === 'ignore' || action === 'unignore') {
      const target = parseAutorespondTargetArgs(args);
      if (!target) {
        await replyCommand(message, `Usage: \`${prefix}autorespond ${action} <@user|id|@role>\` or \`${prefix}autorespond ${action} role <roleId>\``, replyDeps);
        return true;
      }

      const mention = mentionAutorespondTarget(target);
      const label = formatAutorespondTargetLabel(target);
      const list = target.type === 'role' ? ignoredRoles : ignoredUsers;

      if (action === 'ignore') {
        if (!list.includes(target.id)) list.push(target.id);
        guildCfg.autoRespondIgnoredUserIds = ignoredUsers;
        guildCfg.autoRespondIgnoredRoleIds = ignoredRoles;
        saveConfig(config);
        await replyCommand(message, `Ignored ${mention} ${label} from server autorespond.`, replyDeps);

        const embed = buildModLogEmbed({
          title: 'Server autorespond ignore list updated',
          moderator: message.author,
          target: { id: target.id, tag: mention },
          reason: `Ignored ${label} from autorespond`,
          extraFields: [
            { name: 'Action', value: 'ignore', inline: true },
            { name: 'Target type', value: label, inline: true },
            { name: 'Ignored users', value: String(ignoredUsers.length), inline: true },
            { name: 'Ignored roles', value: String(ignoredRoles.length), inline: true },
            { name: 'Message', value: `[Jump](${message.url})`, inline: false },
          ],
          color: 0x57f287,
        });
        await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
        return true;
      }

      if (target.type === 'role') {
        guildCfg.autoRespondIgnoredUserIds = ignoredUsers;
        guildCfg.autoRespondIgnoredRoleIds = ignoredRoles.filter((id) => id !== target.id);
      } else {
        guildCfg.autoRespondIgnoredUserIds = ignoredUsers.filter((id) => id !== target.id);
        guildCfg.autoRespondIgnoredRoleIds = ignoredRoles;
      }
      saveConfig(config);
      await replyCommand(message, `Removed ${mention} ${label} from server autorespond ignore list.`, replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server autorespond ignore list updated',
        moderator: message.author,
        target: { id: target.id, tag: mention },
        reason: `Unignored ${label} from autorespond`,
        extraFields: [
          { name: 'Action', value: 'unignore', inline: true },
          { name: 'Target type', value: label, inline: true },
          { name: 'Ignored users', value: String(guildCfg.autoRespondIgnoredUserIds.length), inline: true },
          { name: 'Ignored roles', value: String(guildCfg.autoRespondIgnoredRoleIds.length), inline: true },
          { name: 'Message', value: `[Jump](${message.url})`, inline: false },
        ],
        color: 0xed4245,
      });
      await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'off' || action === 'disable' || action === 'disabled' || action === 'clear') {
      guildCfg.autoRespondEnabled = false;
      syncAutoRespondConfig(guildCfg, []);
      saveConfig(config);
      await replyCommand(message, 'Server autorespond disabled.', replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server autorespond updated',
        moderator: message.author,
        target: null,
        reason: 'Disabled autorespond',
        extraFields: [
          { name: 'Enabled', value: 'false', inline: true },
          { name: 'Message', value: `[Jump](${message.url})`, inline: false },
        ],
        color: 0xed4245,
      });
      await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'add') {
      const rawBody = String(message.content || '').slice(`${prefix}${cmd}`.length).trimStart();
      const rawText = rawBody.replace(/^add\s*/i, '').trim();
      const result = addAutoRespondMessage(getAutoRespondMessages(guildCfg), rawText);
      if (!result.added) {
        const reason = result.reason === 'duplicate'
          ? 'That autorespond trigger already exists.'
          : result.reason === 'limit'
            ? 'Autorespond trigger limit reached.'
            : `Usage: \`${prefix}autorespond add <match-text>\``;
        await replyCommand(message, reason, replyDeps);
        return true;
      }

      syncAutoRespondConfig(guildCfg, result.triggers);
      guildCfg.autoRespondEnabled = true;
      saveConfig(config);
      await replyCommand(message, `Added autorespond trigger #${result.triggers.length}.`, replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server autorespond updated',
        moderator: message.author,
        target: null,
        reason: 'Added autorespond includes-match trigger',
        extraFields: [
          { name: 'Enabled', value: 'true', inline: true },
          { name: 'Trigger count', value: String(result.triggers.length), inline: true },
          { name: 'Preview', value: result.text.length > 1000 ? `${result.text.slice(0, 997)}...` : result.text, inline: false },
          { name: 'Message', value: `[Jump](${message.url})`, inline: false },
        ],
        color: 0x57f287,
      });
      await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'remove' || action === 'delete') {
      const rawBody = String(message.content || '').slice(`${prefix}${cmd}`.length).trimStart();
      const rawSelector = rawBody.replace(/^(?:remove|delete)\s*/i, '').trim();
      const result = removeAutoRespondMessage(getAutoRespondMessages(guildCfg), rawSelector);
      if (!result.removed) {
        await replyCommand(message, `Usage: \`${prefix}autorespond remove <index|exact text>\``, replyDeps);
        return true;
      }

      syncAutoRespondConfig(guildCfg, result.triggers);
      guildCfg.autoRespondEnabled = result.triggers.length > 0;
      saveConfig(config);
      await replyCommand(message, `Removed autorespond trigger: ${result.removedText}`, replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server autorespond updated',
        moderator: message.author,
        target: null,
        reason: 'Removed autorespond includes-match trigger',
        extraFields: [
          { name: 'Enabled', value: String(guildCfg.autoRespondEnabled), inline: true },
          { name: 'Trigger count', value: String(result.triggers.length), inline: true },
          { name: 'Removed', value: result.removedText.length > 1000 ? `${result.removedText.slice(0, 997)}...` : result.removedText, inline: false },
          { name: 'Message', value: `[Jump](${message.url})`, inline: false },
        ],
        color: 0xed4245,
      });
      await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'set') {
      const rawBody = String(message.content || '').slice(`${prefix}${cmd}`.length).trimStart();
      const rawText = rawBody.replace(/^set\s*/i, '').trim();
      const nextText = rawText.slice(0, 1900);
      if (!nextText) {
        await replyCommand(message, `Usage: \`${prefix}autorespond set <match-text>\``, replyDeps);
        return true;
      }

      syncAutoRespondConfig(guildCfg, [nextText]);
      guildCfg.autoRespondEnabled = true;
      saveConfig(config);
      await replyCommand(message, 'Server autorespond enabled (1 includes-match trigger, case-insensitive).', replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server autorespond updated',
        moderator: message.author,
        target: null,
        reason: 'Enabled/updated autorespond includes-match trigger',
        extraFields: [
          { name: 'Enabled', value: 'true', inline: true },
          { name: 'Length', value: String(nextText.length), inline: true },
          { name: 'Preview', value: nextText.length > 1000 ? `${nextText.slice(0, 997)}...` : nextText, inline: false },
          { name: 'Message', value: `[Jump](${message.url})`, inline: false },
        ],
        color: 0x57f287,
      });
      await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    await replyCommand(message, { embeds: [buildAutorespondUsageEmbed(prefix)] }, replyDeps);
    return true;
  }

  if (cmd === 'setrandomtrigger' || cmd === 'settrigger' || cmd === 'triggerchance') {
    if (!creatorBypass && !hasModPermission(message.member)) {
      await replyCommand(message, 'You need **Manage Messages** (or similar moderator permissions) to use this command.', replyDeps);
      return true;
    }

    const currentPercent = getRandomTriggerPercentForGuild(guildCfg);
    const token = String(args[0] || '').trim().toLowerCase();

    if (!token || token === 'status') {
      await replyCommand(message, `Random AI trigger chance is currently **${formatPercent(currentPercent)}** for this server.`, replyDeps);
      return true;
    }

    let nextPercent = currentPercent;
    if (token === 'off' || token === 'disable' || token === 'disabled') {
      nextPercent = 0;
    } else if (token === 'on' || token === 'enable' || token === 'enabled') {
      nextPercent = DEFAULT_AI_RANDOM_TRIGGER_PERCENT;
    } else {
      const parsed = Number(token.replace('%', ''));
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_AI_RANDOM_TRIGGER_PERCENT) {
        await replyCommand(message, `Usage: \`${prefix}setrandomtrigger <0-${MAX_AI_RANDOM_TRIGGER_PERCENT}|off|status>\``, replyDeps);
        return true;
      }
      nextPercent = clampRandomTriggerPercent(parsed, currentPercent);
    }

    guildCfg.aiRandomTriggerPercent = nextPercent;
    saveConfig(config);

    await replyCommand(message, `Random AI trigger chance set to **${formatPercent(nextPercent)}** for this server.`, replyDeps);

    const embed = buildModLogEmbed({
      title: 'AI random trigger chance updated',
      moderator: message.author,
      target: null,
      reason: 'Set per-server random trigger percentage',
      extraFields: [
        { name: 'Before', value: formatPercent(currentPercent), inline: true },
        { name: 'After', value: formatPercent(nextPercent), inline: true },
        { name: 'Message', value: `[Jump](${message.url})`, inline: false },
      ],
      color: 0x5865f2,
    });
    await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
    return true;
  }

  if (cmd === 'setlownoise') {
    if (!creatorBypass && !hasModPermission(message.member)) {
      await replyCommand(message, 'You need **Manage Messages** (or similar moderator permissions) to use this command.', replyDeps);
      return true;
    }

    const currentThreshold = guildCfg.aiBusyChannelThreshold ?? 5;
    const token = String(args[0] || '').trim().toLowerCase();

    if (!token || token === 'status') {
      await replyCommand(message, `Low-noise auto-reply threshold is currently **${currentThreshold}** active users for this server.`, replyDeps);
      return true;
    }

    let nextThreshold = currentThreshold;
    if (token === 'off' || token === 'disable' || token === 'disabled') {
      nextThreshold = 0;
    } else if (token === 'on' || token === 'enable' || token === 'enabled') {
      nextThreshold = 5;
    } else {
      const parsed = Number(token);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 25) {
        await replyCommand(message, `Usage: \`${prefix}setlownoise <0-25|off|status>\``, replyDeps);
        return true;
      }
      nextThreshold = parsed;
    }

    guildCfg.aiBusyChannelThreshold = nextThreshold;
    saveConfig(config);

    await replyCommand(message, `Low-noise auto-reply threshold set to **${nextThreshold}** for this server.`, replyDeps);
    return true;
  }

  return false;
}

module.exports = {
  handleModerationPrefixCommand,
};
