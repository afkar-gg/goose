const { isCreatorBypassUser } = require('../utils/creatorBypass');
const { parseDurationToMs } = require('../utils/time');
const {
  addAutoRespondMessage,
  getAutoRespondMessages,
  removeAutoRespondMessage,
  syncAutoRespondConfig,
} = require('../utils/autorespond');
const {
  normalizeSnowflakeList,
  resolveSlashAutorespondTarget,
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
  parseKnowledgeLines,
  buildKnowledgeUsageEmbed,
  buildKnowledgeListEmbed,
  buildAutorespondUsageEmbed,
  buildAutorespondStatusEmbed,
} = require('./moderationCommon');

function normalizeInteractionReplyPayload(payload, allowedMentions) {
  let normalized;
  if (typeof payload === 'string') {
    normalized = {
      content: payload,
      allowedMentions,
    };
  } else {
    normalized = {
      ...(payload && typeof payload === 'object' ? payload : {}),
      allowedMentions: payload?.allowedMentions || allowedMentions,
    };
  }
  if (normalized.ephemeral) {
    normalized.flags = (normalized.flags || 0) | 64;
  }
  return normalized;
}

async function replyInteraction(interaction, payload, deps = {}) {
  const allowedMentions = typeof deps.allowedMentionsCommandReply === 'function'
    ? deps.allowedMentionsCommandReply()
    : defaultCommandAllowedMentions();
  const normalized = normalizeInteractionReplyPayload(payload, allowedMentions);

  const embeds = Array.isArray(normalized.embeds) ? normalized.embeds : (normalized.embeds ? [normalized.embeds] : []);
  if (embeds.length > 0 && !hasEmbedLinksPermission(interaction.channel, interaction.guild?.members?.me || interaction.client?.user)) {
    delete normalized.embeds;
    normalized.content = normalized.content
      ? `${normalized.content}\n\n*${NO_EMBED_PERM_MESSAGE}*`
      : NO_EMBED_PERM_MESSAGE;
  }

  try {
    if (interaction.deferred || interaction.replied) {
      return await interaction.editReply(normalized);
    }
    return await interaction.reply(normalized);
  } catch (err) {
    if (embeds.length > 0 && (err?.code === 50013 || err?.message?.toLowerCase()?.includes('embed') || err?.message?.toLowerCase()?.includes('permission'))) {
      const textFallback = { content: NO_EMBED_PERM_MESSAGE, embeds: [] };
      if (interaction.deferred || interaction.replied) {
        return await interaction.editReply(textFallback).catch(() => {});
      }
      return await interaction.reply(textFallback).catch(() => {});
    }
    throw err;
  }
}

async function handleModerationSlashCommand({
  interaction,
  resolvedGuild,
  guildCfg,
  deps,
}) {
  if (!interaction?.isChatInputCommand?.()) return false;

  const {
    hasBanPermission,
    hasModPermission,
    getRandomTriggerPercentForGuild,
    clampRandomTriggerPercent,
    formatPercent,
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

  const creatorBypass = isCreatorBypassUser(interaction.user?.id, CREATOR_USER_ID);
    const {
      UNDISABLEABLE_COMMANDS,
      formatDisabledCommands,
      normalizeCommandName,
      normalizeDisabledCommands,
    } = require('./commandDisable');
  const creatorAccess = typeof hasCreatorWhitelistAccess === 'function'
    ? hasCreatorWhitelistAccess(config, interaction.user?.id)
    : creatorBypass;

  if (interaction.commandName === 'honeypot') {
    if (!creatorBypass && !hasBanPermission(interaction.memberPermissions || interaction.member)) {
      await replyInteraction(interaction, {
        content: 'You need **Ban Members** (or **Administrator**) permission to use this command.',
        ephemeral: true,
      });
      return true;
    }

    const action = interaction.options.getString('action');
    const mode = interaction.options.getString('mode');
    const muteDurationRaw = interaction.options.getString('mute_duration');
    const targetChannel = interaction.options.getChannel('channel') || interaction.channel;

    if (!Array.isArray(guildCfg.honeypots)) {
      guildCfg.honeypots = [];
    }

    if (action === 'list') {
      if (guildCfg.honeypots.length === 0) {
        await replyInteraction(interaction, {
          content: 'No honeypots are set on this server.',
          ephemeral: true,
        });
      } else {
        const lines = guildCfg.honeypots.map((h, i) => {
          const modeLabel = h.mode === 'softban' ? 'Softban' : `Mute (${h.muteDuration || '?'})`;
          return `**${i + 1}.** <#${h.channelId}> — ${modeLabel}`;
        });
        await replyInteraction(interaction, {
          content: `**Honeypot channels:**\n${lines.join('\n')}`,
          ephemeral: false,
        });
      }
      return true;
    }

    if (action === 'remove') {
      const idx = guildCfg.honeypots.findIndex(h => h.channelId === targetChannel.id);
      if (idx === -1) {
        await replyInteraction(interaction, {
          content: `No honeypot is set on <#${targetChannel.id}>.`,
          ephemeral: true,
        });
      } else {
        guildCfg.honeypots.splice(idx, 1);
        saveConfig(config);

        await replyInteraction(interaction, {
          content: `Honeypot removed from <#${targetChannel.id}>.`,
          ephemeral: false,
        });

        const embed = buildModLogEmbed({
          title: 'Honeypot removed',
          moderator: interaction.user,
          target: null,
          reason: 'Remove honeypot',
          extraFields: [
            { name: 'Channel', value: `<#${targetChannel.id}> (\`${targetChannel.id}\`)`, inline: false },
          ],
          color: 0xfee75c,
        });
        await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client, skipGlobalLog: true }, embed);
      }
      return true;
    }

    if (action === 'set') {
      if (!mode) {
        await replyInteraction(interaction, {
          content: 'You must specify a **mode** (`softban` or `mute`).',
          ephemeral: true,
        });
        return true;
      }

      if (mode === 'mute') {
        if (!muteDurationRaw) {
          await replyInteraction(interaction, {
            content: 'You must specify a **mute_duration** for mute mode (e.g. `10m`, `1h`, `3d`).',
            ephemeral: true,
          });
          return true;
        }

        const durationMs = parseDurationToMs(muteDurationRaw);
        if (!durationMs || durationMs <= 0) {
          await replyInteraction(interaction, {
            content: `Invalid duration \`${muteDurationRaw}\`. Use formats like \`10m\`, \`1h\`, \`3d\`.`,
            ephemeral: true,
          });
          return true;
        }

        if (durationMs > 28 * 24 * 60 * 60 * 1000) {
          await replyInteraction(interaction, {
            content: 'Mute duration cannot exceed 28 days.',
            ephemeral: true,
          });
          return true;
        }
      }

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
      await replyInteraction(interaction, {
        content: `Honeypot set on <#${targetChannel.id}> — mode: **${modeLabel}**.`,
        ephemeral: false,
      });

      const embed = buildModLogEmbed({
        title: 'Honeypot set',
        moderator: interaction.user,
        target: null,
        reason: `Set honeypot (${modeLabel})`,
        extraFields: [
          { name: 'Channel', value: `<#${targetChannel.id}> (\`${targetChannel.id}\`)`, inline: false },
          { name: 'Mode', value: modeLabel, inline: true },
        ],
        color: 0x5865f2,
      });
      await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client, skipGlobalLog: true }, embed);
      return true;
    }

    await replyInteraction(interaction, {
      content: 'Invalid action. Use `set`, `list`, or `remove`.',
      ephemeral: true,
    });
    return true;
  }

  if (interaction.commandName === 'setlogchannel') {
    if (!creatorBypass && !hasModPermission(interaction.memberPermissions || interaction.member)) {
      await replyInteraction(interaction, {
        content: 'You need **Manage Messages** (or similar moderator permissions) to use this command.',
        ephemeral: true,
      });
      return true;
    }

    guildCfg.logChannelId = interaction.channelId;
    saveConfig(config);

    await replyInteraction(interaction, { content: `Log channel set to <#${interaction.channelId}>.`, ephemeral: false }, replyDeps);

    const embed = buildModLogEmbed({
      title: 'Log channel updated',
      moderator: interaction.user,
      target: null,
      reason: 'Set log channel',
      extraFields: [
        { name: 'Channel', value: `<#${interaction.channelId}> (\`${interaction.channelId}\`)`, inline: false },
      ],
      color: 0x5865f2,
    });
    await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
    return true;
  }

  if (interaction.commandName === 'attachments') {
    if (!creatorAccess) {
      await replyInteraction(interaction, {
        content: typeof pickRoast === 'function' ? pickRoast() : 'creator only',
        ephemeral: true,
      });
      return true;
    }

    const modeRaw = interaction.options.getString('mode', false);
    const mode = String(modeRaw || '').trim().toLowerCase();
    const current = !!config.allowAttachments;

    if (mode === 'status') {
      await replyInteraction(interaction, {
        content: `Global attachment reading is currently **${current ? 'enabled' : 'disabled'}**.`,
        ephemeral: true,
      });
      return true;
    }

    let next = current;
    if (!mode || mode === 'toggle') next = !current;
    else if (mode === 'on' || mode === 'enable' || mode === 'enabled') next = true;
    else if (mode === 'off' || mode === 'disable' || mode === 'disabled') next = false;

    config.allowAttachments = next;
    saveConfig(config);

    await replyInteraction(interaction, {
      content: `Global attachment reading ${next ? 'enabled' : 'disabled'}. Allowed: images, .txt, .js, .lua.`,
      ephemeral: false,
    });

    const embed = buildModLogEmbed({
      title: 'Global attachment reading updated',
      moderator: interaction.user,
      target: null,
      reason: `Set global attachments ${next ? 'on' : 'off'}`,
      extraFields: [
        { name: 'Enabled', value: String(next), inline: true },
        { name: 'Scope', value: 'Global', inline: true },
      ],
      color: 0x5865f2,
    });
    await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
    return true;
  }

  if (interaction.commandName === 'setprefix') {
    if (!creatorBypass && !hasBanPermission(interaction.memberPermissions || interaction.member)) {
      await replyInteraction(interaction, {
        content: 'You need **Ban Members** (or **Administrator**) permission to use this command.',
        ephemeral: true,
      });
      return true;
    }

    const nextPrefix = interaction.options.getString('prefix', true).trim();
    if (!nextPrefix) {
      await replyInteraction(interaction, { content: 'Prefix cannot be empty.', ephemeral: true }, replyDeps);
      return true;
    }

    guildCfg.prefix = nextPrefix;
    saveConfig(config);
    await replyInteraction(interaction, { content: `Prefix updated to \`${nextPrefix}\``, ephemeral: false }, replyDeps);
    return true;
  }

  if (interaction.commandName === 'weao') {
    if (!creatorBypass && !hasCreatorWhitelistAccess(config, interaction.user?.id)) {
      await replyInteraction(interaction, {
        content: typeof pickRoast === 'function' ? pickRoast() : 'creator only',
        ephemeral: true,
      });
      return true;
    }

    const action = String(interaction.options.getString('action', true) || 'status').trim().toLowerCase();
    const current = !!guildCfg.weaoEnabled;

    if (action === 'status') {
      await replyInteraction(interaction, {
        content: `WEAO API is **${current ? 'enabled' : 'disabled'}** for this server.`,
        ephemeral: true,
      });
      return true;
    }

    let next = current;
    if (action === 'on' || action === 'enable' || action === 'enabled' || action === 'true' || action === '1') next = true;
    else if (action === 'off' || action === 'disable' || action === 'disabled' || action === 'false' || action === '0') next = false;
    else if (action === 'toggle') next = !current;
    else {
      await replyInteraction(interaction, {
        content: 'Usage: `/weao <on|off|toggle|status>`',
        ephemeral: true,
      });
      return true;
    }

    guildCfg.weaoEnabled = next;
    saveConfig(config);
    await replyInteraction(interaction, {
      content: `WEAO API ${next ? 'enabled' : 'disabled'} for this server.`,
      ephemeral: false,
    });
    return true;
  }

  if (interaction.commandName === 'disable') {
    if (!creatorBypass && !hasBanPermission(interaction.memberPermissions || interaction.member)) {
      await replyInteraction(interaction, {
        content: 'You need **Ban Members** (or **Administrator**) permission to use this command.',
        ephemeral: true,
      });
      return true;
    }

    const commandName = String(interaction.options.getString('command', true) || '').trim();
    const normalized = normalizeCommandName(commandName);
    if (!commandName) {
      const disabledList = formatDisabledCommands(guildCfg);
      await replyInteraction(interaction, {
        content: `Disabled commands: ${disabledList}`,
        ephemeral: true,
      });
      return true;
    }

    const names = normalizeDisabledCommands(guildCfg.disabledCommands);
    const wasDisabled = names.includes(normalized);
    const nextDisabled = wasDisabled
      ? names.filter((name) => name !== normalized)
      : [...names, normalized];

    if (!normalized || UNDISABLEABLE_COMMANDS.has(normalized)) {
      await replyInteraction(interaction, {
        content: 'Usage: `/disable <command>`',
        ephemeral: true,
      });
      return true;
    }

    guildCfg.disabledCommands = nextDisabled;
    saveConfig(config);
    await replyInteraction(interaction, {
      content: `Command \`${normalized}\` ${wasDisabled ? 'enabled' : 'disabled'} for this server.`,
      ephemeral: false,
    });
    return true;
  }

  if (interaction.commandName === 'maintenance') {
    if (!creatorBypass && !hasCreatorWhitelistAccess(config, interaction.user?.id)) {
      await replyInteraction(interaction, {
        content: typeof pickRoast === 'function' ? pickRoast() : 'creator only',
        ephemeral: true,
      });
      return true;
    }

    const action = String(interaction.options.getString('action', true) || 'status').trim().toLowerCase();
    const messageText = String(interaction.options.getString('message', false) || '').trim();

    if (action === 'status') {
      await replyInteraction(interaction, {
        content: config.maintenanceEnabled && String(config.maintenanceMessage || '').trim()
          ? `Maintenance mode is on: ${String(config.maintenanceMessage || '').trim()}`
          : 'Maintenance mode is off.',
        ephemeral: true,
      });
      return true;
    }

    if (['off', 'disable', 'disabled', 'false', '0'].includes(action)) {
      config.maintenanceEnabled = false;
      config.maintenanceMessage = '';
      saveConfig(config);
      await replyInteraction(interaction, {
        content: 'Maintenance mode disabled.',
        ephemeral: false,
      });
      return true;
    }

    if (action !== 'on' && action !== 'enable' && action !== 'enabled' && action !== 'true' && action !== '1') {
      await replyInteraction(interaction, {
        content: 'Usage: `/maintenance <status|on|off> [message]`',
        ephemeral: true,
      });
      return true;
    }

    if (!messageText) {
      await replyInteraction(interaction, {
        content: 'Provide a message for maintenance mode, such as `/maintenance on Server is restarting now.`',
        ephemeral: true,
      });
      return true;
    }

    config.maintenanceEnabled = true;
    config.maintenanceMessage = messageText;
    saveConfig(config);
    await replyInteraction(interaction, {
      content: `Maintenance mode enabled: ${messageText}`,
      ephemeral: false,
    });
    return true;
  }

  if (interaction.commandName === 'knowledge') {
    const hasAdmin = hasAdministratorPermission(interaction.memberPermissions || interaction.member, PermissionsBitField);
    if (!creatorBypass && !hasAdmin) {
      await replyInteraction(interaction, {
        content: 'You need **Administrator** permission to use this command.',
        ephemeral: true,
      });
      return true;
    }

    const action = String(interaction.options.getString('action', true) || 'help').trim().toLowerCase();
    const maxLines = KNOWLEDGE_MAX_LINES;
    const maxLineChars = KNOWLEDGE_MAX_LINE_CHARS;
    const maxChars = KNOWLEDGE_MAX_TOTAL_CHARS;
    const currentLines = Array.isArray(guildCfg.knowledgeLines) ? guildCfg.knowledgeLines : [];

    if (action === 'help') {
      await replyInteraction(interaction, { embeds: [buildKnowledgeUsageEmbed()], ephemeral: true }, replyDeps);
      return true;
    }

    if (action === 'list') {
      await replyInteraction(interaction, { embeds: [buildKnowledgeListEmbed(currentLines, { maxLines, maxChars })], ephemeral: true }, replyDeps);
      return true;
    }

    if (action === 'clear') {
      const removedCount = currentLines.length;
      guildCfg.knowledgeLines = [];
      saveConfig(config);
      await replyInteraction(interaction, { content: 'Server knowledge cleared.', ephemeral: false }, replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server knowledge updated',
        moderator: interaction.user,
        target: null,
        reason: 'Cleared server knowledge',
        extraFields: [
          { name: 'Removed lines', value: String(removedCount), inline: true },
          { name: 'Stored lines', value: '0', inline: true },
        ],
        color: 0xed4245,
      });
      await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'remove') {
      const index = interaction.options.getInteger('index', false);
      if (!Number.isInteger(index) || index < 1 || index > currentLines.length) {
        await replyInteraction(interaction, {
          content: 'For `remove`, provide a valid `index` from the current list.',
          ephemeral: true,
        });
        return true;
      }
      const removed = currentLines.splice(index - 1, 1)[0] || '';
      guildCfg.knowledgeLines = currentLines;
      saveConfig(config);
      await replyInteraction(interaction, { content: `Removed knowledge line ${index}: ${removed}`, ephemeral: false }, replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server knowledge updated',
        moderator: interaction.user,
        target: null,
        reason: 'Removed knowledge line',
        extraFields: [
          { name: 'Index', value: String(index), inline: true },
          { name: 'Stored lines', value: String(currentLines.length), inline: true },
          { name: 'Removed text', value: removed.length > 1000 ? `${removed.slice(0, 997)}...` : (removed || '(empty)'), inline: false },
        ],
        color: 0xed4245,
      });
      await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'add') {
      const rawText = interaction.options.getString('text', false);
      const incoming = parseKnowledgeLines(rawText);
      if (incoming.length === 0) {
        await replyInteraction(interaction, {
          content: 'For `add`, provide `text` (you can include multiple lines).',
          ephemeral: true,
        });
        return true;
      }

      const oversizedLine = incoming.find((line) => line.length > maxLineChars);
      if (oversizedLine) {
        await replyInteraction(interaction, {
          content: `Cannot add: a knowledge line exceeds the ${maxLineChars} character limit (${oversizedLine.length} chars).`,
          ephemeral: true,
        });
        return true;
      }

      if (currentLines.length + incoming.length > maxLines) {
        await replyInteraction(interaction, {
          content: `Cannot add: total would exceed ${maxLines} lines limit (currently ${currentLines.length}/${maxLines} lines, attempting to add ${incoming.length}).`,
          ephemeral: true,
        });
        return true;
      }

      const currentChars = currentLines.join('\n').length;
      const incomingChars = incoming.join('\n').length;
      if (currentChars + incomingChars > maxChars) {
        await replyInteraction(interaction, {
          content: `Cannot add: total would exceed ${maxChars} character limit (currently ${currentChars}/${maxChars}).`,
          ephemeral: true,
        });
        return true;
      }

      const next = [...currentLines, ...incoming];
      guildCfg.knowledgeLines = next;
      saveConfig(config);
      await replyInteraction(interaction, { content: `Added ${incoming.length} line(s). Total: ${next.length}/${maxLines} lines, ${next.join('\n').length}/${maxChars} characters.`, ephemeral: false }, replyDeps);

      const preview = incoming.slice(0, 5).join('\n');
      const embed = buildModLogEmbed({
        title: 'Server knowledge updated',
        moderator: interaction.user,
        target: null,
        reason: 'Added knowledge line(s)',
        extraFields: [
          { name: 'Added lines', value: String(incoming.length), inline: true },
          { name: 'Stored lines', value: String(next.length), inline: true },
          { name: 'Preview', value: preview.length > 1000 ? `${preview.slice(0, 997)}...` : (preview || '(empty)'), inline: false },
        ],
        color: 0x57f287,
      });
      await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    await replyInteraction(interaction, { embeds: [buildKnowledgeUsageEmbed()], ephemeral: true }, replyDeps);
    return true;
  }

  if (interaction.commandName === 'autorespond') {
    if (!creatorBypass && !hasModPermission(interaction.memberPermissions || interaction.member)) {
      await replyInteraction(interaction, {
        content: 'You need **Manage Messages** (or similar moderator permissions) to use this command.',
        ephemeral: true,
      });
      return true;
    }

    const action = String(interaction.options.getString('action', true) || 'help').trim().toLowerCase();
    const ignoredUsers = normalizeSnowflakeList(guildCfg.autoRespondIgnoredUserIds);
    const ignoredRoles = normalizeSnowflakeList(guildCfg.autoRespondIgnoredRoleIds);

    if (action === 'help') {
      await replyInteraction(interaction, { embeds: [buildAutorespondUsageEmbed()], ephemeral: true }, replyDeps);
      return true;
    }

    if (action === 'show' || action === 'status') {
      const enabled = !!guildCfg.autoRespondEnabled;
      const triggers = getAutoRespondMessages(guildCfg);
      await replyInteraction(interaction, {
        embeds: [buildAutorespondStatusEmbed({
          enabled,
          triggers,
          ignoredUserCount: ignoredUsers.length,
          ignoredRoleCount: ignoredRoles.length,
        })],
        ephemeral: true,
      });
      return true;
    }

    if (action === 'ignored' || action === 'ignorelist' || action === 'listignored') {
      await replyInteraction(interaction, { content: formatAutorespondIgnoredList(ignoredUsers, ignoredRoles), ephemeral: true }, replyDeps);
      return true;
    }

    if (action === 'ignore' || action === 'unignore') {
      const target = resolveSlashAutorespondTarget(interaction.options);
      if (!target) {
        await replyInteraction(interaction, {
          content: `For \`${action}\`, provide exactly one valid \`user\`, \`userid\`, \`role\`, or numeric \`roleid\`.`,
          ephemeral: true,
        });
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
        await replyInteraction(interaction, { content: `Ignored ${mention} ${label} from server autorespond.`, ephemeral: false }, replyDeps);

        const embed = buildModLogEmbed({
          title: 'Server autorespond ignore list updated',
          moderator: interaction.user,
          target: { id: target.id, tag: mention },
          reason: `Ignored ${label} from autorespond`,
          extraFields: [
            { name: 'Action', value: 'ignore', inline: true },
            { name: 'Target type', value: label, inline: true },
            { name: 'Ignored users', value: String(ignoredUsers.length), inline: true },
            { name: 'Ignored roles', value: String(ignoredRoles.length), inline: true },
          ],
          color: 0x57f287,
        });
        await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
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
      await replyInteraction(interaction, { content: `Removed ${mention} ${label} from server autorespond ignore list.`, ephemeral: false }, replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server autorespond ignore list updated',
        moderator: interaction.user,
        target: { id: target.id, tag: mention },
        reason: `Unignored ${label} from autorespond`,
        extraFields: [
          { name: 'Action', value: 'unignore', inline: true },
          { name: 'Target type', value: label, inline: true },
          { name: 'Ignored users', value: String(guildCfg.autoRespondIgnoredUserIds.length), inline: true },
          { name: 'Ignored roles', value: String(guildCfg.autoRespondIgnoredRoleIds.length), inline: true },
        ],
        color: 0xed4245,
      });
      await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'off' || action === 'disable' || action === 'disabled' || action === 'clear') {
      guildCfg.autoRespondEnabled = false;
      syncAutoRespondConfig(guildCfg, []);
      saveConfig(config);
      await replyInteraction(interaction, { content: 'Server autorespond disabled.', ephemeral: false }, replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server autorespond updated',
        moderator: interaction.user,
        target: null,
        reason: 'Disabled autorespond',
        extraFields: [
          { name: 'Enabled', value: 'false', inline: true },
        ],
        color: 0xed4245,
      });
      await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'add') {
      const rawText = interaction.options.getString('text', false);
      const result = addAutoRespondMessage(getAutoRespondMessages(guildCfg), rawText);
      if (!result.added) {
        const content = result.reason === 'duplicate'
          ? 'That autorespond trigger already exists.'
          : result.reason === 'limit'
            ? 'Autorespond trigger limit reached.'
            : 'For `add`, provide `text` (match text; case-insensitive includes).';
        await replyInteraction(interaction, { content, ephemeral: true }, replyDeps);
        return true;
      }

      syncAutoRespondConfig(guildCfg, result.triggers);
      guildCfg.autoRespondEnabled = true;
      saveConfig(config);
      await replyInteraction(interaction, { content: `Added autorespond trigger #${result.triggers.length}.`, ephemeral: false }, replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server autorespond updated',
        moderator: interaction.user,
        target: null,
        reason: 'Added autorespond includes-match trigger',
        extraFields: [
          { name: 'Enabled', value: 'true', inline: true },
          { name: 'Trigger count', value: String(result.triggers.length), inline: true },
          { name: 'Preview', value: result.text.length > 1000 ? `${result.text.slice(0, 997)}...` : result.text, inline: false },
        ],
        color: 0x57f287,
      });
      await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'remove' || action === 'delete') {
      const index = interaction.options.getInteger?.('index', false);
      const rawText = interaction.options.getString('text', false);
      const selector = index != null ? String(index) : rawText;
      const result = removeAutoRespondMessage(getAutoRespondMessages(guildCfg), selector);
      if (!result.removed) {
        await replyInteraction(interaction, {
          content: 'For `remove`, provide `index` or exact `text` for an existing trigger.',
          ephemeral: true,
        }, replyDeps);
        return true;
      }

      syncAutoRespondConfig(guildCfg, result.triggers);
      guildCfg.autoRespondEnabled = result.triggers.length > 0;
      saveConfig(config);
      await replyInteraction(interaction, { content: `Removed autorespond trigger: ${result.removedText}`, ephemeral: false }, replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server autorespond updated',
        moderator: interaction.user,
        target: null,
        reason: 'Removed autorespond includes-match trigger',
        extraFields: [
          { name: 'Enabled', value: String(guildCfg.autoRespondEnabled), inline: true },
          { name: 'Trigger count', value: String(result.triggers.length), inline: true },
          { name: 'Removed', value: result.removedText.length > 1000 ? `${result.removedText.slice(0, 997)}...` : result.removedText, inline: false },
        ],
        color: 0xed4245,
      });
      await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    if (action === 'set') {
      const rawText = interaction.options.getString('text', false);
      const nextText = String(rawText || '').trim().slice(0, 1900);
      if (!nextText) {
        await replyInteraction(interaction, {
          content: 'For `set`, provide `text` (match text; case-insensitive includes).',
          ephemeral: true,
        });
        return true;
      }

      syncAutoRespondConfig(guildCfg, [nextText]);
      guildCfg.autoRespondEnabled = true;
      saveConfig(config);
      await replyInteraction(interaction, { content: 'Server autorespond enabled (1 includes-match trigger, case-insensitive).', ephemeral: false }, replyDeps);

      const embed = buildModLogEmbed({
        title: 'Server autorespond updated',
        moderator: interaction.user,
        target: null,
        reason: 'Enabled/updated autorespond includes-match trigger',
        extraFields: [
          { name: 'Enabled', value: 'true', inline: true },
          { name: 'Length', value: String(nextText.length), inline: true },
          { name: 'Preview', value: nextText.length > 1000 ? `${nextText.slice(0, 997)}...` : nextText, inline: false },
        ],
        color: 0x57f287,
      });
      await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
      return true;
    }

    await replyInteraction(interaction, { embeds: [buildAutorespondUsageEmbed()], ephemeral: true }, replyDeps);
    return true;
  }

  if (interaction.commandName === 'setrandomtrigger') {
    if (!creatorBypass && !hasModPermission(interaction.memberPermissions || interaction.member)) {
      await replyInteraction(interaction, {
        content: 'You need **Manage Messages** (or similar moderator permissions) to use this command.',
        ephemeral: true,
      });
      return true;
    }

    const currentPercent = getRandomTriggerPercentForGuild(guildCfg);
    const inputPercent = interaction.options.getNumber('percent', false);

    if (inputPercent == null) {
      await replyInteraction(interaction, {
        content: `Random AI trigger chance is currently **${formatPercent(currentPercent)}** for this server.`,
        ephemeral: true,
      });
      return true;
    }

    const nextPercent = clampRandomTriggerPercent(
      Math.min(inputPercent, MAX_AI_RANDOM_TRIGGER_PERCENT),
      currentPercent
    );
    guildCfg.aiRandomTriggerPercent = nextPercent;
    saveConfig(config);

    await replyInteraction(interaction, {
      content: `Random AI trigger chance set to **${formatPercent(nextPercent)}** for this server.`,
      ephemeral: false,
    });

    const embed = buildModLogEmbed({
      title: 'AI random trigger chance updated',
      moderator: interaction.user,
      target: null,
      reason: 'Set per-server random trigger percentage',
      extraFields: [
        { name: 'Before', value: formatPercent(currentPercent), inline: true },
        { name: 'After', value: formatPercent(nextPercent), inline: true },
      ],
      color: 0x5865f2,
    });
    await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
    return true;
  }

  if (interaction.commandName === 'setlownoise') {
    if (!creatorBypass && !hasModPermission(interaction.memberPermissions || interaction.member)) {
      await replyInteraction(interaction, {
        content: 'You need **Manage Messages** (or similar moderator permissions) to use this command.',
        ephemeral: true,
      });
      return true;
    }

    const currentThreshold = Number(guildCfg.aiBusyChannelThreshold ?? 5);
    const inputThreshold = interaction.options.getInteger('threshold', false);

    if (inputThreshold == null) {
      await replyInteraction(interaction, {
        content: `Low-noise auto-reply threshold is currently **${currentThreshold}** active users for this server.`,
        ephemeral: true,
      });
      return true;
    }

    const nextThreshold = Math.max(0, Math.min(25, Number(inputThreshold) || 0));
    guildCfg.aiBusyChannelThreshold = nextThreshold;
    saveConfig(config);

    await replyInteraction(interaction, {
      content: `Low-noise auto-reply threshold set to **${nextThreshold}** for this server.`,
      ephemeral: false,
    });
    return true;
  }

  return false;
}

module.exports = {
  handleModerationSlashCommand,
};
