const crypto = require('node:crypto');
const {
  parseSnowflakeToken,
  parseUserIdToken: defaultParseUserIdToken,
  parseChannelId: defaultParseChannelId,
} = require('./messageReference');
const { canSendTextInChannel } = require('../ai/aiMessageHandler');
const { isCommandDisabled } = require('../commands/commandDisable');
const { isCreatorBypassUser } = require('../utils/creatorBypass');
const { handleTranslateCommand } = require('../commands/translateCommand');
const { handleUpdateCommand } = require('../commands/updateCommand');
const { buildVersionReply } = require('../commands/versionCommand');

const GUILD_SCOPED_ADMIN_COMMANDS = new Set(['lb', 'leaderboard', 'botreply', 'br', 'debug', 'dbg']);
const { buildAiRoutingPanelPayload } = require('../services/aiRoutingPanelService');
const { buildServerInventoryPanelPayload } = require('../services/serverInventoryPanelService');
const { formatServerDebugOutput, clearServerAiDebug } = require('../services/aiDebugStateService');
const {
  findAutoRespondMatch,
  getAutoRespondMessages,
} = require('../utils/autorespond');
const { normalizeStringList, normalizeSnowflakeList } = require('../utils/sanitize');
const { getCpuUsagePercent } = require('../utils/time');
const {
  runTestBotEnvironment,
  formatEnvironmentTestReport,
} = require('../services/realEnvironmentTestService');
const { groqChatCompletion } = require('../services/groqService');
const { huggingfaceChatCompletion } = require('../services/huggingfaceService');
const {
  geminiChatCompletion,
  DEFAULT_GEMINI_MODEL,
} = require('../services/geminiChatService');
const { GEMINI_API_KEY } = require('../services/runtimeConfig');

function isSnowflakeId(value) {
  return /^\d{6,}$/.test(String(value || '').trim());
}

function getMemberRoleIds(member) {
  const roles = member?.roles;
  if (!roles) return [];

  if (roles.cache && typeof roles.cache.keys === 'function') {
    return Array.from(roles.cache.keys()).map(String);
  }
  if (roles.cache && typeof roles.cache.values === 'function') {
    return Array.from(roles.cache.values()).map((role) => String(role?.id || role)).filter(Boolean);
  }
  if (Array.isArray(roles.cache)) {
    return roles.cache.map((role) => String(role?.id || role)).filter(Boolean);
  }
  if (Array.isArray(roles)) {
    return roles.map((role) => String(role?.id || role)).filter(Boolean);
  }
  if (typeof roles.keys === 'function') {
    return Array.from(roles.keys()).map(String);
  }
  return [];
}

function isHuggingFaceRepoId(value) {
  const raw = String(value || '').trim();
  if (!raw || /\s/.test(raw)) return false;
  if (/^\d+$/.test(raw)) return false;
  return /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*(?::[A-Za-z0-9][A-Za-z0-9._-]*)?$/.test(raw);
}

function parseSayPrefixArgs(args = [], parseChannelId = () => '') {
  const tokens = Array.isArray(args) ? [...args] : [];
  if (tokens.length < 2) return null;

  let guildId = null;
  let channelId = null;
  let textStartIndex = 1;

  const first = String(tokens[0] || '').trim();
  const commaMatch = first.match(/^(\d{6,}),(\d{6,})$/);
  if (commaMatch) {
    guildId = commaMatch[1];
    channelId = commaMatch[2];
  } else {
    const firstId = parseChannelId(first) || parseSnowflakeToken(first);
    const secondId = parseChannelId(tokens[1]) || parseSnowflakeToken(tokens[1]);
    if (!firstId) return null;

    if (secondId && tokens.length >= 3) {
      guildId = firstId;
      channelId = secondId;
      textStartIndex = 2;
    } else {
      channelId = firstId;
    }
  }

  const content = tokens.slice(textStartIndex).join(' ').trim();
  if (!channelId || !content) return null;

  return {
    guildId,
    channelId,
    content,
    replyRef: null,
  };
}

function parseBooleanMode(value) {
  const token = String(value || '').trim().toLowerCase();
  if (['true', 'on', 'enable', 'enabled', '1'].includes(token)) return true;
  if (['false', 'off', 'disable', 'disabled', '0'].includes(token)) return false;
  return null;
}

function normalizeApiUsageStats(stats = {}) {
  return {
    total: Number(stats.total || 0),
    success: Number(stats.success || 0),
    failed: Number(stats.failed || 0),
    chat: Number(stats.chat || 0),
    imageCaption: Number(stats.imageCaption || 0),
    imageOcr: Number(stats.imageOcr || 0),
    lastUsedAt: Number(stats.lastUsedAt || 0),
    blockedUntilAt: Number(stats.blockedUntilAt || 0),
  };
}

function detectApiProviderFromKey(keyRaw = '') {
  const key = String(keyRaw || '').trim();
  if (/^gsk_[a-zA-Z0-9_-]{16,}$/.test(key)) return 'groq';
  if (/^hf_[a-zA-Z0-9_-]{16,}$/.test(key)) return 'huggingface';
  if (/^AQ\.[a-zA-Z0-9_-]{20,}$/.test(key)) return 'gemini';
  if (/^AIza[a-zA-Z0-9_-]{20,}$/.test(key)) return 'gemini';
  return '';
}

function getApiProviderLabel(provider) {
  if (provider === 'groq') return 'Groq';
  if (provider === 'huggingface') return 'Hugging Face';
  if (provider === 'gemini') return 'Google Gemini';
  return 'API';
}

function buildApiProviderOptions(providerStates = {}) {
  return ['groq', 'huggingface', 'gemini'].flatMap((provider) => {
    const label = getApiProviderLabel(provider);
    const ready = providerStates?.[provider]?.ready?.length || 0;
    const rateLimited = providerStates?.[provider]?.rl?.length || 0;
    return [
      {
        provider,
        status: 'ready',
        label: `${label} ready`,
        description: `${ready} ready key${ready === 1 ? '' : 's'}`,
      },
      {
        provider,
        status: 'rl',
        label: `${label} rate-limited`,
        description: `${rateLimited} cooling key${rateLimited === 1 ? '' : 's'}`,
      },
    ];
  });
}

function createMessageCreateHandler({
  client,
  trackBotMessage,
  getGuildConfig,
  config,
  DEFAULT_PREFIX,
  EXEMPT_USER_ID,
  buildModLogEmbed,
  toEmbedFieldValue,
  sendLogEmbed,
  getExactQuickReply,
  safeReplyTracked,
  allowedMentionsSafe,
  handleAiMessageTriggers,
  runAiChat,
  callAiInference,
  replyTargetTracker,
  fetchReferenceMessage,
  detectDangerousMentions,
  hasMediaAttachment,
  getRandomTriggerProbabilityForGuild,
  getLowNoiseThresholdForGuild = () => 0,
  isLikelyModerationCommandText,
  isUserAiBlacklisted = () => false,
  aiRateLimitBuckets,
  addToUserBucket,
  hasModPermission,
  AI_RATE_LIMIT_PER_MINUTE,
  AI_RATE_LIMIT_PING_ONLY_PER_MINUTE,
  hasCreatorWhitelistAccess,
  pickRoast,
  safeReply,
  parseUserIdToken = defaultParseUserIdToken,
  allowedMentionsAiSafe,
  allowedMentionsCommandReply,
  neutralizeMentions,
  saveConfig,
  dmHelp,
  buildHelpText,
  buildHelpEmbeds,
  CREATOR_USER_ID,
  resolveInferenceProviders,
  maskApiKey,
  ensureGroqUsageRecord,
  groqRestrictedCreatorNotified,
  parseListIndex,
  dropGroqManagedKey,
  chunkLines,
  clearGroqKeyRateLimitIfExpired,
  readGroqUsageStats,
  formatUsageTimestamp,
  formatGroqKeyAvailability,
  pendingApiListPanels,
  buildApiListPagePayload,
  fetchAvailableGroqModels,
  isGroqRateLimitError,
  formatRetryAfterHuman,
  resolveGroqRetryAfterMs,
  buildModelListPagePayload,
  resolveGroqChatModels,
  fetchAvailableGroqOcrModels,
  resolveGroqOcrModels,
  applyGroqProviders,
  applyGroqOcrProviders,
  normalizeGroqModelId,
  dropGeminiManagedKey = () => ({ remaining: 0 }),
  ensureGeminiUsageRecord = () => {},
  clearGeminiKeyRateLimitIfExpired = () => {},
  readGeminiUsageStats = () => ({ lastUsedAt: 0, blockedUntilAt: 0 }),
  formatGeminiKeyAvailability = () => ({ status: 'n/a' }),
  markGroqInferenceUsage = () => {},
  markHfInferenceUsage = () => {},
  markGeminiInferenceUsage = () => {},
  ensureHfUsageRecord,
  dropHfManagedKey,
  clearHfKeyRateLimitIfExpired,
  readHfUsageStats,
  formatHfKeyAvailability,
  resolveHfChatModels,
  fetchAvailableHfModels,
  resolveHfOcrModels,
  fetchAvailableHfOcrModels,
  normalizeHfModelId,
  applyHfProviders,
  applyHfOcrProviders,
  deliverServerInventory,
  getGuildInviteUrl,
  sendWithMentionReview,
  sayDraftSubsystem,
  handleModerationPrefixCommand = () => false,
  hasBanPermission,
  parseDurationToMs,
  parseDurationToSeconds,
  normalizeBanDeleteSeconds,
  formatDuration,
  getRandomTriggerPercentForGuild,
  clampRandomTriggerPercent,
  formatPercent,
  DEFAULT_AI_RANDOM_TRIGGER_PERCENT,
  MAX_AI_RANDOM_TRIGGER_PERCENT,
  PermissionsBitField,
  parseChannelId = defaultParseChannelId,
  notifyProviderOutageRecovered,
  notifyAiRateLimitHalfway,
  resetProviderOutageReplies,
  setNextPresence,
  responseLeaderboard,
  autoUpdateService,
  logCommandErrorToGlobalLog,
  logErrorToGlobalLog,
  pendingServerInventoryPanels,
} = {}) {
  const maintenanceReplyCounts = new Map();

  function getMaintenanceReplyScope(message) {
    const guildId = String(message?.guild?.id || '').trim();
    if (guildId) return `guild:${guildId}`;
    const channelId = String(message?.channel?.id || '').trim();
    if (channelId) return `channel:${channelId}`;
    const authorId = String(message?.author?.id || '').trim();
    if (authorId) return `user:${authorId}`;
    return 'global';
  }

  function resetMaintenanceReplyCounts() {
    maintenanceReplyCounts.clear();
  }

  const MAX_MAINTENANCE_REPLY_CACHE_ENTRIES = 500;

  async function sendMaintenanceReply(message) {
    const content = String(config?.maintenanceMessage || '').trim();
    if (!content) return null;

    const scope = getMaintenanceReplyScope(message);
    const count = Number(maintenanceReplyCounts.get(scope) || 0);
    if (count >= 3) return null;
    if (maintenanceReplyCounts.size >= MAX_MAINTENANCE_REPLY_CACHE_ENTRIES) {
      maintenanceReplyCounts.clear();
    }
    maintenanceReplyCounts.set(scope, count + 1);

    return safeReply(message, {
      content,
      allowedMentions: allowedMentionsSafe(),
    });
  }

  async function isMaintenanceReplyTarget(message) {
    const clientUserId = client?.user?.id ? String(client.user.id) : '';
    if (!clientUserId) return false;

    if (message?.mentions?.has?.(clientUserId)) return true;

    const replyToMessageId = message?.reference?.messageId
      ? String(message.reference.messageId)
      : '';
    if (!replyToMessageId) return false;

    if (replyTargetTracker?.has?.(replyToMessageId)) return true;

    if (typeof fetchReferenceMessage !== 'function') return false;
    const repliedMessage = await fetchReferenceMessage(message).catch(() => null);
    return String(repliedMessage?.author?.id || '') === clientUserId;
  }

  function buildApiEntriesForProvider(provider) {
    const now = Date.now();
    const providerConfig = {
      groq: {
        keys: Array.isArray(config.groqApiKeys) ? config.groqApiKeys : [],
        clear: clearGroqKeyRateLimitIfExpired,
        read: readGroqUsageStats,
        availability: formatGroqKeyAvailability,
      },
      huggingface: {
        keys: Array.isArray(config.hfApiKeys) ? config.hfApiKeys : [],
        clear: clearHfKeyRateLimitIfExpired,
        read: readHfUsageStats,
        availability: formatHfKeyAvailability,
      },
      gemini: {
        keys: Array.isArray(config.geminiApiKeys) ? config.geminiApiKeys : [],
        clear: clearGeminiKeyRateLimitIfExpired,
        read: readGeminiUsageStats,
        availability: formatGeminiKeyAvailability,
      },
    }[provider];

    if (!providerConfig) return { ready: [], rl: [], total: 0 };
    const entries = providerConfig.keys.map((key) => {
      if (typeof providerConfig.clear === 'function') providerConfig.clear(key);
      const stats = normalizeApiUsageStats(providerConfig.read(key));
      return {
        key,
        masked: maskApiKey(key),
        stats,
        lastUsed: formatUsageTimestamp(stats.lastUsedAt),
        blockedUntilAt: stats.blockedUntilAt,
        availability: providerConfig.availability(stats),
      };
    });
    return {
      ready: entries.filter((entry) => Number(entry.blockedUntilAt || 0) <= now),
      rl: entries.filter((entry) => Number(entry.blockedUntilAt || 0) > now),
      total: providerConfig.keys.length,
    };
  }

  function buildApiProviderStates() {
    return {
      groq: buildApiEntriesForProvider('groq'),
      huggingface: buildApiEntriesForProvider('huggingface'),
      gemini: buildApiEntriesForProvider('gemini'),
    };
  }

  async function sendMergedApiList(message, {
    wantsRateLimitedOnly = false,
    wantsUnmasked = false,
    preferredProvider = '',
  } = {}) {
    const providerStates = buildApiProviderStates();
    const selectedProvider = (preferredProvider && providerStates[preferredProvider] ? preferredProvider : '')
      || ['groq', 'huggingface', 'gemini'].find((provider) => (
      providerStates[provider]?.[wantsRateLimitedOnly ? 'rl' : 'ready']?.length > 0
    )) || 'groq';
    const selectedStatus = wantsRateLimitedOnly ? 'rl' : 'ready';
    const entries = providerStates[selectedProvider]?.[selectedStatus] || [];
    const providerLabel = `${getApiProviderLabel(selectedProvider)}${selectedStatus === 'rl' ? ' (Rate Limited)' : ''}`;

    if (wantsUnmasked) {
      if (!entries.length) {
        await safeReply(message, {
          content: `no ${selectedStatus === 'rl' ? 'rate-limited' : 'ready'} ${getApiProviderLabel(selectedProvider).toLowerCase()} keys saved`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }
      const lines = [
        `${providerLabel.toLowerCase()} keys (unmasked) | total: ${entries.length}`,
        '',
        ...entries.map((entry, i) => `${i + 1}. ${entry.key}`),
      ];
      try {
        for (const chunk of chunkLines(lines, 1750)) {
          await message.author.send({ content: chunk });
        }
        await safeReply(message, { content: 'sent unmasked keys to your dms', allowedMentions: allowedMentionsSafe() });
      } catch {
        await safeReply(message, {
          content: 'could not dm you the unmasked keys (enable dms and try again)',
          allowedMentions: allowedMentionsSafe(),
        });
      }
      return;
    }

    const panelId = crypto.randomBytes(12).toString('hex');
    const providerOptions = buildApiProviderOptions(providerStates);
    pendingApiListPanels.set(panelId, {
      ownerId: message.author.id,
      panelType: 'api-keys',
      providerStates,
      providerOptions,
      selectedProvider,
      selectedStatus,
      selectedSort: 'default',
      entries,
      providerLabel,
      createdAt: Date.now(),
    });

    const payload = buildApiListPagePayload({
      entries,
      page: 1,
      panelId,
      providerLabel,
      providerOptions,
      selectedProvider,
      selectedStatus,
    });
    const sent = await safeReply(message, { ...payload, allowedMentions: allowedMentionsSafe() });
    if (!sent) pendingApiListPanels.delete(panelId);
  }

  return async function onMessageCreate(message) {
    if (message.author.bot) {
      if (client.user && message.author.id === client.user.id) {
        trackBotMessage(message, 'messageCreate');
        return;
      }

      const botGuildMessage = !!message.guild;
      const botGuildCfg = botGuildMessage ? getGuildConfig(config, message.guild.id) : null;
      if (botGuildMessage && !canSendTextInChannel(message, { client, PermissionsBitField })) {
        return;
      }
      const botReplyChannelIds = normalizeSnowflakeList(botGuildCfg?.botReplyChannelIds);
      const isBotReplyEnabled = botGuildMessage
        && botReplyChannelIds.includes(String(message.channel?.id || ''));

      if (!isBotReplyEnabled) return;

      if (config?.maintenanceEnabled === true && String(config?.maintenanceMessage || '').trim()) {
        if (await isMaintenanceReplyTarget(message)) {
          await sendMaintenanceReply(message);
        }
        return;
      }

      const botAiTriggerRes = await handleAiMessageTriggers({
        message,
        prefix: botGuildCfg?.prefix || DEFAULT_PREFIX,
        isGuildMessage: botGuildMessage,
        guildCfg: botGuildCfg,
        config,
        client,
        runAiChat,
        replyTargetTracker,
        fetchReferenceMessage,
        detectDangerousMentions,
        hasMediaAttachment,
        getRandomTriggerProbabilityForGuild: () => 0,
        getLowNoiseThresholdForGuild,
        isLikelyModerationCommandText,
        isUserAiBlacklisted,
        aiRateLimitBuckets,
        addToUserBucket,
        safeReply,
        allowedMentionsSafe,
        hasModPermission,
        AI_RATE_LIMIT_PER_MINUTE,
        AI_RATE_LIMIT_PING_ONLY_PER_MINUTE,
        notifyAiRateLimitHalfway,
        PermissionsBitField,
        allowBotAuthorReplyToBot: true,
      });
      if (botAiTriggerRes.stopProcessing) return;
      return;
    }

    const isGuildMessage = !!message.guild;
    const guildCfg = isGuildMessage ? getGuildConfig(config, message.guild.id) : null;
    const prefix = message.isSlashCommand
      ? '/'
      : isGuildMessage
        ? (guildCfg.prefix || DEFAULT_PREFIX)
        : DEFAULT_PREFIX;

    if (isGuildMessage && Array.isArray(guildCfg.honeypots) && guildCfg.honeypots.length) {
      const honeypot = guildCfg.honeypots.find(h => h.channelId === message.channel.id);
      if (honeypot && message.author.id !== EXEMPT_USER_ID) {
        try {
          if (honeypot.mode === 'mute') {
            const member = await message.guild.members.fetch(message.author.id).catch(() => null);
            if (member) {
              const durationMs = parseDurationToMs(honeypot.muteDuration) || 10 * 60 * 1000;
              await member.timeout(durationMs, `Honeypot mute (${honeypot.muteDuration}) in #${message.channel.id}`);

              let triggerDeletionFailed = false;
              try {
                await message.delete();
              } catch {
                triggerDeletionFailed = true;
              }

              let totalDeleted = 0;
              let affectedChannels = 0;
              const textChannels = message.guild.channels.cache.filter(c =>
                c.isTextBased && c.isTextBased() && !c.isThread &&
                c.permissionsFor?.(message.guild.members.me)?.has(PermissionsBitField.Flags.ViewChannel) &&
                c.permissionsFor?.(message.guild.members.me)?.has(PermissionsBitField.Flags.ReadMessageHistory) &&
                c.permissionsFor?.(message.guild.members.me)?.has(PermissionsBitField.Flags.ManageMessages)
              );

              for (const [, channel] of textChannels) {
                try {
                  const fetched = await channel.messages.fetch({ limit: 20 });
                  const toDelete = fetched
                    .filter(msg => msg.author.id === message.author.id)
                    .first(5);
                  if (toDelete && toDelete.length > 0) {
                    if (toDelete.length === 1) {
                      await toDelete[0].delete();
                    } else {
                      await channel.bulkDelete(toDelete, true);
                    }
                    totalDeleted += toDelete.length;
                    affectedChannels += 1;
                  }
                } catch {
                  // skip channel on error
                }
              }

              const embed = buildModLogEmbed({
                title: 'Auto-mute (honeypot)',
                moderator: client.user ? { id: client.user.id, tag: client.user.tag } : null,
                target: message.author,
                reason: `Honeypot mute in #${message.channel.id}`,
                extraFields: [
                  { name: 'Channel', value: `${message.channel} (\`${message.channel.id}\`)`, inline: false },
                  { name: 'Duration', value: honeypot.muteDuration || '10m', inline: true },
                  { name: 'Message', value: `[Jump](${message.url})`, inline: false },
                  ...(totalDeleted > 0 ? [{ name: 'Cleanup', value: `Deleted ${totalDeleted} messages across ${affectedChannels} channel(s)`, inline: false }] : []),
                  ...(triggerDeletionFailed ? [{ name: 'Warning', value: 'Could not delete the triggering message (missing permissions?).', inline: false }] : []),
                ],
                color: 0xfee75c,
              });
              await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client, skipGlobalLog: true }, embed);
            } else {
              try {
                await message.delete();
              } catch {}
            }
          } else {
            // softban mode (default)
            await message.guild.members.ban(message.author.id, {
              reason: `Honeypot softban in #${message.channel.id}`,
              deleteMessageSeconds: 24 * 60 * 60,
            });
            await message.guild.members.unban(message.author.id, 'Honeypot softban — unbanning after message delete').catch(() => {});

            const embed = buildModLogEmbed({
              title: 'Auto-softban (honeypot)',
              moderator: client.user ? { id: client.user.id, tag: client.user.tag } : null,
              target: message.author,
              reason: `Honeypot softban in #${message.channel.id}`,
              extraFields: [
                { name: 'Channel', value: `${message.channel} (\`${message.channel.id}\`)`, inline: false },
                { name: 'Message', value: `[Jump](${message.url})`, inline: false },
              ],
              color: 0xed4245,
            });
            await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client, skipGlobalLog: true }, embed);
          }
        } catch (err) {
          console.error('Failed to enforce honeypot rule');
          try {
            await message.delete();
          } catch {}

          const errorEmbed = buildModLogEmbed({
            title: 'Honeypot enforcement error',
            color: 0xed4245,
            moderator: client.user ? { id: client.user.id, tag: client.user.tag } : null,
            target: message.author,
            reason: `Honeypot enforcement failed: ${(err.message || String(err)).slice(0, 1900)}`,
            extraFields: [
              { name: 'Channel', value: `${message.channel} (\`${message.channel.id}\`)`, inline: false },
              { name: 'Mode', value: honeypot.mode || 'softban', inline: true },
            ],
          });
          await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client, skipGlobalLog: true }, errorEmbed).catch(() => {});
        }
        return;
      }
    }

    if (!message.isSlashCommand && message.content?.trim().toLowerCase() === `${prefix}presence optout`.toLowerCase()) {
      const { handlePresencePrefix } = require('../commands/presenceCommand');
      return handlePresencePrefix({ message, args: ['optout'], config, prefix, safeReply, allowedMentionsSafe });
    }

    if (isUserAiBlacklisted(config, guildCfg, message.author.id)) return;

    if (
      !message.isSlashCommand
      && config?.maintenanceEnabled === true
      && String(config?.maintenanceMessage || '').trim()
      && !String(message.content || '').startsWith(prefix)
    ) {
      if (await isMaintenanceReplyTarget(message)) {
        await sendMaintenanceReply(message);
      }
      return;
    }

    const quickReply = getExactQuickReply(message.content || '');
    if (!message.isSlashCommand && quickReply && !String(message.content || '').startsWith(prefix)) {
      await safeReplyTracked(message, {
        content: quickReply,
        allowedMentions: allowedMentionsSafe(),
      }, 'quick-reply-yo');
      return;
    }

    const autoRespondTriggers = getAutoRespondMessages(guildCfg);
    const ignoredAutoRespondUserIds = normalizeStringList(guildCfg?.autoRespondIgnoredUserIds);
    const ignoredAutoRespondRoleIds = normalizeSnowflakeList(guildCfg?.autoRespondIgnoredRoleIds);
    const isIgnoredFromAutoRespond = ignoredAutoRespondUserIds.includes(String(message.author?.id || ''));
    const hasIgnoredAutoRespondRole = getMemberRoleIds(message.member)
      .some((roleId) => ignoredAutoRespondRoleIds.includes(roleId));
    const matchedAutoRespondTrigger = findAutoRespondMatch(autoRespondTriggers, message.content);
    const shouldAutoRespond = !message.isSlashCommand
      && isGuildMessage
      && !!guildCfg?.autoRespondEnabled
      && autoRespondTriggers.length > 0
      && !!matchedAutoRespondTrigger
      && !isIgnoredFromAutoRespond
      && !hasIgnoredAutoRespondRole
      && !String(message.content || '').startsWith(prefix);

    if (shouldAutoRespond) {
      if (!canSendTextInChannel(message, { client, PermissionsBitField })) {
        return;
      }
      runAiChat(message, {
        isRandomTrigger: false,
        triggerReason: 'server-autorespond-includes-match',
        autoRespondMatchedTrigger: matchedAutoRespondTrigger,
        matchedTriggerText: matchedAutoRespondTrigger,
        replySource: 'server-autorespond',
        rateLimitSkip: true,
      }).catch(() => {});
      return;
    }

    const aiTriggerRes = message.isSlashCommand
      ? { stopProcessing: false }
      : await handleAiMessageTriggers({
      message,
      prefix,
      isGuildMessage,
      guildCfg,
      config,
      client,
      runAiChat,
      replyTargetTracker,
      fetchReferenceMessage,
      detectDangerousMentions,
      hasMediaAttachment,
      getRandomTriggerProbabilityForGuild,
      getLowNoiseThresholdForGuild,
      isLikelyModerationCommandText,
      isUserAiBlacklisted,
      aiRateLimitBuckets,
      addToUserBucket,
      safeReply,
      allowedMentionsSafe,
      hasModPermission,
      AI_RATE_LIMIT_PER_MINUTE,
      AI_RATE_LIMIT_PING_ONLY_PER_MINUTE,
      notifyAiRateLimitHalfway,
      PermissionsBitField,
      });
    if (aiTriggerRes.stopProcessing) return;

    if (!message.isSlashCommand && !message.content?.startsWith(prefix)) return;

    const rawCommandBody = message.content.slice(prefix.length).trimStart();
    const [rawCmd, ...args] = rawCommandBody.trim().split(/\s+/);
    const cmd = (rawCmd || '').toLowerCase();
    const creatorBypass = isCreatorBypassUser(message.author?.id, CREATOR_USER_ID);

    if (cmd !== 'disable' && isCommandDisabled(guildCfg, cmd, { creatorBypass })) {
      await safeReply(message, {
        content: `\`${cmd}\` is disabled in this server.`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    try {
    const isUnblacklist = cmd === 'unblacklist' || cmd === 'unbl' || cmd === 'ubl';
    if (cmd === 'blacklist' || cmd === 'bl' || isUnblacklist) {
      if (!isGuildMessage) return;
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const action = isUnblacklist ? 'remove' : String(args[0] || '').toLowerCase() === 'list' ? 'list' : 'add';
      if (action === 'list') {
        const rawList = [
          ...(Array.isArray(config.aiBlacklistUserIds) ? config.aiBlacklistUserIds : []),
          ...(Array.isArray(config.aiBlacklistedUsers) ? config.aiBlacklistedUsers : []),
        ];
        const seen = new Set();
        const list = [];
        for (const item of rawList) {
          const id = String(typeof item === 'object' && item !== null ? (item.id || item.userId || '') : (item || '')).trim();
          if (id && !seen.has(id)) {
            seen.add(id);
            list.push(id);
          }
        }
        const expiry = config.aiBlacklistExpiry && typeof config.aiBlacklistExpiry === 'object'
          ? config.aiBlacklistExpiry
          : {};
        const now = Date.now();
        const lines = list.length
          ? list.map((id, index) => {
              const expiryTs = Number(expiry[id] || 0);
              const duration = expiryTs > now
                ? `expires <t:${Math.floor(expiryTs / 1000)}:R>`
                : expiryTs > 0 ? 'expired' : 'permanent';
              return `${index + 1}. <@${id}> (\`${id}\`) - ${duration}`;
            })
          : ['(empty)'];
        const chunks = chunkLines(lines, 1800);
        for (let i = 0; i < chunks.length; i++) {
          const header = chunks.length > 1
            ? `bot blacklist (global) [${i + 1}/${chunks.length}]:\n`
            : 'bot blacklist (global):\n';
          await safeReply(message, {
            content: neutralizeMentions(`${header}${chunks[i]}`),
            allowedMentions: allowedMentionsAiSafe(),
          });
        }
        return;
      }

      const targetToken = String(args[0] || '').trim();
      const targetId = parseUserIdToken(targetToken);

      if (!targetId) {
        await safeReply(message, {
          content: isUnblacklist
            ? `usage: \`${prefix}unblacklist <@user|id>\``
              : `usage: \`${prefix}blacklist <@user|id> [duration] <reason>\``,
          allowedMentions: allowedMentionsAiSafe(),
        });
        return;
      }

      const requestedDuration = action === 'add' ? parseDurationToMs(args[1]) : null;
      const hasDuration = requestedDuration != null;
      const reason = action === 'add'
        ? args.slice(hasDuration ? 2 : 1).join(' ').trim()
        : 'removed from bot global blacklist';
      if (action === 'add' && !reason) {
        await safeReply(message, {
          content: `usage: \`${prefix}blacklist <@user|id> [duration] <reason>\``,
          allowedMentions: allowedMentionsAiSafe(),
        });
        return;
      }

      const countTotal = () =>
        (Array.isArray(config.aiBlacklistUserIds) ? config.aiBlacklistUserIds.length : 0) +
        (Array.isArray(config.aiBlacklistedUsers) ? config.aiBlacklistedUsers.length : 0);

      const before = countTotal();
      if (!config.aiBlacklistReasons || typeof config.aiBlacklistReasons !== 'object' || Array.isArray(config.aiBlacklistReasons)) {
        config.aiBlacklistReasons = {};
      }
      if (!config.aiBlacklistExpiry || typeof config.aiBlacklistExpiry !== 'object' || Array.isArray(config.aiBlacklistExpiry)) {
        config.aiBlacklistExpiry = {};
      }

      if (action === 'add') {
        const list = Array.isArray(config.aiBlacklistUserIds) ? config.aiBlacklistUserIds : [];
        if (!list.includes(targetId)) list.push(targetId);
        config.aiBlacklistUserIds = list;
        config.aiBlacklistReasons[targetId] = reason;
        if (hasDuration && requestedDuration > 0) {
          config.aiBlacklistExpiry[targetId] = Date.now() + requestedDuration;
        } else {
          delete config.aiBlacklistExpiry[targetId];
        }
        saveConfig(config);
        const user = await client.users.fetch(targetId).catch(() => null);
        if (user) {
          await user.send(`You have been blacklisted from using this bot.\nReason: ${reason}`).catch(() => null);
        }
        await safeReply(message, {
          content: neutralizeMentions(`blacklisted <@${targetId}> from using the bot globally (${hasDuration ? formatDuration(requestedDuration) : 'permanent'})`),
          allowedMentions: allowedMentionsAiSafe(),
        });
      } else {
        const filterOutTarget = (item) => {
          if (!item) return false;
          let rawId = item;
          if (typeof item === 'object') {
            rawId = item.id !== undefined && item.id !== null ? item.id : item.userId;
          }
          const strId = typeof rawId === 'bigint' ? rawId.toString() : String(rawId || '').trim();
          return strId !== targetId;
        };
        if (Array.isArray(config.aiBlacklistUserIds)) {
          config.aiBlacklistUserIds = config.aiBlacklistUserIds.filter(filterOutTarget);
        }
        if (Array.isArray(config.aiBlacklistedUsers)) {
          config.aiBlacklistedUsers = config.aiBlacklistedUsers.filter(filterOutTarget);
        }
        if (config.aiBlacklistReasons && typeof config.aiBlacklistReasons === 'object') {
          delete config.aiBlacklistReasons[targetId];
        }
        if (config.aiBlacklistExpiry && typeof config.aiBlacklistExpiry === 'object') {
          delete config.aiBlacklistExpiry[targetId];
        }
        saveConfig(config);
        await safeReply(message, {
          content: neutralizeMentions(`unblacklisted <@${targetId}> from using the bot globally`),
          allowedMentions: allowedMentionsAiSafe(),
        });
      }

      const after = countTotal();
      const embed = buildModLogEmbed({
        title: 'Bot blacklist updated',
        moderator: message.author,
        target: { id: targetId, tag: `id ${targetId}` },
        reason,
        extraFields: [
          { name: 'Before', value: String(before), inline: true },
          { name: 'After', value: String(after), inline: true },
          { name: 'Message', value: `[Jump](${message.url})`, inline: false },
        ],
        color: action === 'add' ? 0xed4245 : 0x57f287,
      });
      await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
      return;
    }

    // AI slang/idiom translation command
    if (cmd === 'translate' || cmd === 'tr') {
      await handleTranslateCommand({
        message,
        args,
        prefix,
        config,
        callAiInference,
        replyCommand: safeReply,
      });
      return;
    }

    if (cmd === 'botupdate' || cmd === 'update' || cmd === 'bu' || cmd === 'reload' || cmd === 'rl' || cmd === 'gitpull' || cmd === 'pull') {
      if (!message.isSlashCommand && autoUpdateService) {
        await handleUpdateCommand({
          message,
          command: cmd,
          args,
          CREATOR_USER_ID,
          autoUpdateService,
          safeReply,
          allowedMentionsSafe,
        });
        return;
      }
    }

    if (cmd === 'ping') {
      const sent = await safeReply(message, {
        content: 'pinging',
        allowedMentions: allowedMentionsSafe(),
      });
      if (!sent) return;
      const apiLatency = sent.createdTimestamp - message.createdTimestamp;
      const wsLatency = Math.round(client.ws.ping);
      await sent.edit(`pong\napi ${apiLatency}ms\nws ${wsLatency}ms`);
      return;
    }

    if (cmd === 'help') {
      const wantsAll = String(args[0] || '').toLowerCase() === 'all';
      if (wantsAll && !hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (!isGuildMessage) {
        await safeReply(message, {
          embeds: buildHelpEmbeds(prefix, { includeAll: wantsAll }),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      try {
        await dmHelp(message.author, prefix, { includeAll: wantsAll });
        await safeReply(message, {
          content: `I sent you a DM with the ${wantsAll ? 'full ' : ''}commands list.`,
          allowedMentions: allowedMentionsSafe(),
        });
      } catch {
        await safeReply(message, {
          content: 'I could not DM you. Please enable DMs from server members.',
          allowedMentions: allowedMentionsSafe(),
        });
      }
      return;
    }

    if (cmd === 'version') {
      const content = buildVersionReply(message.author?.id);
      if (!content) return;
      await safeReply(message, {
        content,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'say') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const parsed = parseSayPrefixArgs(args, parseChannelId);
      if (!parsed) {
        await safeReply(message, {
          content: `usage: \`${prefix}say <channelId> <text> [reply_id|message_url]\` or \`${prefix}say <serverId,channelId> <text> [reply_id|message_url]\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const channel = await client.channels.fetch(parsed.channelId).catch(() => null);
      if (!channel || !channel.isTextBased?.() || !channel.guildId) {
        await safeReply(message, {
          content: 'invalid channel use a text channel in a server',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (parsed.guildId && String(channel.guildId) !== String(parsed.guildId)) {
        await safeReply(message, {
          content: 'server/channel mismatch',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      let targetGuild = channel.guild || client.guilds?.cache?.get?.(channel.guildId) || null;
      if (!targetGuild && typeof client.guilds?.fetch === 'function') {
        targetGuild = await client.guilds.fetch(channel.guildId).catch(() => null);
      }
      if (!targetGuild) {
        await safeReply(message, {
          content: 'could not resolve target server',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      try {
        const draft = sayDraftSubsystem.createDraft({
          guild: targetGuild,
          requestedBy: message.author,
          channel,
          content: parsed.content,
        });

        if (!draft.ok) {
          await safeReply(message, {
            content: draft.reason || 'could not create say draft',
            allowedMentions: allowedMentionsSafe(),
          });
          return;
        }

        const sent = await safeReply(message, draft.payload);
        sayDraftSubsystem.attachDraftMessage(draft.id, sent);
        if (!sent) {
          await safeReply(message, {
            content: 'Failed to create confirmation panel. Check bot permissions.',
            allowedMentions: allowedMentionsSafe(),
          });
          return;
        }
      } catch (err) {
        console.error('Failed to run prefix say');
        await safeReply(message, {
          content: 'Failed to create the say confirmation panel. Check bot permissions.',
          allowedMentions: allowedMentionsSafe(),
        });
      }
      return;
    }

    if (cmd === 'mt' || cmd === 'maintenance') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const mode = String(args[0] || '').trim().toLowerCase();
      if (!mode || mode === 'status') {
        await safeReply(message, {
          content: config.maintenanceEnabled && String(config.maintenanceMessage || '').trim()
            ? `maintenance mode is on: ${String(config.maintenanceMessage || '').trim()}`
            : 'maintenance mode is off',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (['off', 'disable', 'disabled', 'false', '0'].includes(mode)) {
        config.maintenanceEnabled = false;
        config.maintenanceMessage = '';
        saveConfig(config);
        resetMaintenanceReplyCounts();
        if (typeof resetProviderOutageReplies === 'function') resetProviderOutageReplies();
        if (typeof setNextPresence === 'function') setNextPresence();
        await safeReply(message, {
          content: 'maintenance mode disabled',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const maintenanceMessage = rawCommandBody
        .slice(String(rawCmd || '').length)
        .replace(/^[ \t]+/, '')
        .trim();
      if (!maintenanceMessage) {
        await safeReply(message, {
          content: `usage: \`${prefix}mt <message|off|status>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      config.maintenanceEnabled = true;
      config.maintenanceMessage = maintenanceMessage;
      saveConfig(config);
      resetMaintenanceReplyCounts();
      if (typeof resetProviderOutageReplies === 'function') resetProviderOutageReplies();
      if (typeof setNextPresence === 'function') setNextPresence();
      await safeReply(message, {
        content: `maintenance mode enabled: ${maintenanceMessage}`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'botstatus' || cmd === 'setstatus' || cmd === 'bs') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const mode = String(args[0] || '').trim().toLowerCase();
      if (!mode || mode === 'status') {
        const currentCustomStatus = typeof config.botCustomStatus === 'string'
          ? config.botCustomStatus.trim()
          : DEFAULT_BOT_CUSTOM_STATUS;
        const guildCount = client.guilds?.cache?.size || 0;
        const defaultPrefix = config?.prefix || 's.';
        await safeReply(message, {
          content: [
            '**Bot Presence Status:**',
            `- Custom Status: \`${currentCustomStatus || '(none)'}\``,
            `- Rotating Activities: \`Watching ${guildCount} Servers\`, \`Watching Goose\`, \`Listening ${defaultPrefix}help\``,
            `- Maintenance: \`${config.maintenanceEnabled ? 'enabled' : 'disabled'}\``,
          ].join('\n'),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (['off', 'disable', 'disabled', 'clear', 'none', 'remove'].includes(mode)) {
        config.botCustomStatus = '';
        saveConfig(config);
        if (typeof setNextPresence === 'function') setNextPresence();
        await safeReply(message, {
          content: 'Bot custom status cleared (only rotating activities will show).',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (['default', 'reset'].includes(mode)) {
        config.botCustomStatus = DEFAULT_BOT_CUSTOM_STATUS;
        saveConfig(config);
        if (typeof setNextPresence === 'function') setNextPresence();
        await safeReply(message, {
          content: `Bot custom status reset to default: \`${DEFAULT_BOT_CUSTOM_STATUS}\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const newStatus = rawCommandBody
        .slice(String(rawCmd || '').length)
        .replace(/^[ \t]+/, '')
        .trim();

      if (!newStatus) {
        await safeReply(message, {
          content: `usage: \`${prefix}botstatus <text|off|reset|status>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (newStatus.length > 128) {
        await safeReply(message, {
          content: 'Custom status text cannot exceed 128 characters.',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      config.botCustomStatus = newStatus;
      saveConfig(config);
      if (typeof setNextPresence === 'function') setNextPresence();
      await safeReply(message, {
        content: `Bot custom status updated to: \`${newStatus}\``,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'presence') {
      const { handlePresencePrefix } = require('../commands/presenceCommand');
      await handlePresencePrefix({ message, args, config, prefix, safeReply, allowedMentionsSafe });
      return;
    }

    if (cmd === 'exit' || cmd === 'leave' || cmd === 'ex') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const subcmd = String(args[0] || '').trim().toLowerCase();

      if (subcmd === 'list' || subcmd === 'ls') {
        const list = normalizeSnowflakeList(config.exitGuildIds);
        if (list.length === 0) {
          await safeReply(message, {
            content: 'exit list is empty',
            allowedMentions: allowedMentionsSafe(),
          });
          return;
        }

        const lines = list.map((id, index) => {
          const cached = client.guilds?.cache?.get?.(id);
          const namePart = cached?.name ? `${cached.name} ` : '';
          return `${index + 1}. ${namePart}(\`${id}\`)`;
        });
        const chunks = chunkLines(lines, 1800);
        for (let i = 0; i < chunks.length; i++) {
          const header = chunks.length > 1
            ? `exit list [${i + 1}/${chunks.length}]:\n`
            : 'exit list:\n';
          await safeReply(message, {
            content: `${header}${chunks[i]}`,
            allowedMentions: allowedMentionsSafe(),
          });
        }
        return;
      }

      if (subcmd === 'auto' || subcmd === 'toggle-auto') {
        const autoArg = String(args[1] || 'toggle').trim().toLowerCase();
        const current = config.autoExitEnabled !== false;
        if (autoArg === 'status') {
          await safeReply(message, {
            content: `auto exit mode is ${current ? 'enabled' : 'disabled'}`,
            allowedMentions: allowedMentionsSafe(),
          });
          return;
        }
        let next = !current;
        if (['on', 'enable', 'enabled', '1', 'true'].includes(autoArg)) next = true;
        if (['off', 'disable', 'disabled', '0', 'false'].includes(autoArg)) next = false;
        config.autoExitEnabled = next;
        saveConfig(config);
        await safeReply(message, {
          content: `auto exit mode ${next ? 'enabled' : 'disabled'} (auto-leave on server join)`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (subcmd === 'remove' || subcmd === 'rm' || subcmd === 'del') {
        const targetId = parseSnowflakeToken(args[1]) || String(args[1] || '').trim();
        if (!isSnowflakeId(targetId)) {
          await safeReply(message, {
            content: `usage: \`${prefix}exit remove <serverid>\``,
            allowedMentions: allowedMentionsSafe(),
          });
          return;
        }
        const list = normalizeSnowflakeList(config.exitGuildIds);
        config.exitGuildIds = list.filter((id) => id !== targetId);
        saveConfig(config);
        await safeReply(message, {
          content: `server ${targetId} removed from exit list`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (subcmd === 'add') {
        const targetId = parseSnowflakeToken(args[1]) || String(args[1] || '').trim();
        if (!isSnowflakeId(targetId)) {
          await safeReply(message, {
            content: `usage: \`${prefix}exit add <serverid> [--leave]\``,
            allowedMentions: allowedMentionsSafe(),
          });
          return;
        }
        const list = normalizeSnowflakeList(config.exitGuildIds);
        if (!list.includes(targetId)) list.push(targetId);
        config.exitGuildIds = list;
        saveConfig(config);

        const wantsLeave = args.slice(2).some((a) => a.toLowerCase() === '--leave');
        if (wantsLeave) {
          let targetGuild = client.guilds?.cache?.get?.(targetId) || null;
          if (!targetGuild && typeof client.guilds?.fetch === 'function') {
            targetGuild = await client.guilds.fetch(targetId).catch(() => null);
          }
          if (targetGuild && typeof targetGuild.leave === 'function') {
            await targetGuild.leave().catch(() => {});
            await safeReply(message, {
              content: `left server ${targetGuild.name || targetId} (${targetId}) and saved it to exit list`,
              allowedMentions: allowedMentionsSafe(),
            });
            return;
          }
        }
        await safeReply(message, {
          content: `server ${targetId} saved to exit list (toggleable)`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (subcmd === 'toggle') {
        const targetId = parseSnowflakeToken(args[1]) || String(args[1] || '').trim();
        if (isSnowflakeId(targetId)) {
          const list = normalizeSnowflakeList(config.exitGuildIds);
          if (list.includes(targetId)) {
            config.exitGuildIds = list.filter((id) => id !== targetId);
            saveConfig(config);
            await safeReply(message, {
              content: `server ${targetId} removed from exit list`,
              allowedMentions: allowedMentionsSafe(),
            });
            return;
          }
          list.push(targetId);
          config.exitGuildIds = list;
          saveConfig(config);
          await safeReply(message, {
            content: `server ${targetId} saved to exit list (toggleable)`,
            allowedMentions: allowedMentionsSafe(),
          });
          return;
        }
        config.autoExitEnabled = !(config.autoExitEnabled !== false);
        saveConfig(config);
        await safeReply(message, {
          content: `auto exit mode is now ${config.autoExitEnabled ? 'enabled' : 'disabled'}`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const guildId = parseSnowflakeToken(args[0]) || String(args[0] || '').trim();
      if (!isSnowflakeId(guildId)) {
        await safeReply(message, {
          content: `usage: \`${prefix}exit <serverid|list|add|remove|auto|toggle>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const list = normalizeSnowflakeList(config.exitGuildIds);
      if (list.includes(guildId)) {
        config.exitGuildIds = list.filter((id) => id !== guildId);
        saveConfig(config);
        await safeReply(message, {
          content: `server ${guildId} removed from exit list`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (!list.includes(guildId)) list.push(guildId);
      config.exitGuildIds = list;
      saveConfig(config);

      let targetGuild = client.guilds?.cache?.get?.(guildId) || null;
      if (!targetGuild && typeof client.guilds?.fetch === 'function') {
        targetGuild = await client.guilds.fetch(guildId).catch(() => null);
      }

      if (!targetGuild) {
        await safeReply(message, {
          content: `server ${guildId} saved to exit list; bot is not currently in that server`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      try {
        if (typeof targetGuild.leave !== 'function') {
          throw new Error('guild leave is unavailable');
        }
        await targetGuild.leave();
        await safeReply(message, {
          content: `left server ${targetGuild.name || guildId} (${guildId}) and saved it to exit list`,
          allowedMentions: allowedMentionsSafe(),
        });
      } catch (err) {
        console.error('Failed to leave exit-listed server');
        await safeReply(message, {
          content: `server ${guildId} saved to exit list, but leave failed`,
          allowedMentions: allowedMentionsSafe(),
        });
      }
      return;
    }

    if (!isGuildMessage && GUILD_SCOPED_ADMIN_COMMANDS.has(cmd)) {
      await safeReply(message, {
        content: 'run this in a server channel goose is in',
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'lb' || cmd === 'leaderboard') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (!responseLeaderboard || typeof responseLeaderboard.toggleLeaderboardMessage !== 'function') {
        await safeReply(message, {
          content: 'leaderboard service unavailable',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      try {
        await responseLeaderboard.toggleLeaderboardMessage(message.channel, message.guild);
        await message.delete?.().catch(() => null);
      } catch (err) {
        await safeReply(message, {
          content: 'failed to set leaderboard here',
          allowedMentions: allowedMentionsSafe(),
        });
      }
      return;
    }

    if (cmd === 'botreply' || cmd === 'br') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const nextEnabled = parseBooleanMode(args[0]);
      const channelId = parseChannelId(args[1]) || parseSnowflakeToken(args[1]);

      if (nextEnabled === null || !channelId) {
        await safeReply(message, {
          content: `usage: \`${prefix}botreply <true|false> <channelid>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased?.() || String(channel.guildId || '') !== String(message.guild.id)) {
        await safeReply(message, {
          content: 'invalid channel use a text channel in this server',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const current = normalizeSnowflakeList(guildCfg.botReplyChannelIds);
      const next = nextEnabled
        ? [...new Set([...current, String(channel.id)])]
        : current.filter((id) => id !== String(channel.id));
      guildCfg.botReplyChannelIds = next;
      saveConfig(config);

      await safeReply(message, {
        content: `bot reply AI ${nextEnabled ? 'enabled' : 'disabled'} in <#${channel.id}>`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'wl' || cmd === 'whitelist') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const action = String(args[0] || '').toLowerCase();
      const targetToken = String(args[1] || '').trim();
      const targetId = parseUserIdToken(targetToken);
      const list = Array.isArray(config.creatorWhitelistUserIds) ? config.creatorWhitelistUserIds : [];

      if (action === 'list') {
        const lines = list.length
          ? list.map((id, i) => `${i + 1}. <@${id}> (\`${id}\`)`)
          : ['(empty)'];
        const chunks = chunkLines(lines, 1800);
        for (let i = 0; i < chunks.length; i++) {
          const header = chunks.length > 1
            ? `creator whitelist [${i + 1}/${chunks.length}]:\n`
            : 'creator whitelist:\n';
          await safeReply(message, {
            content: `${header}${chunks[i]}`,
            allowedMentions: allowedMentionsAiSafe(),
          });
        }
        return;
      }

      if (action !== 'add' && action !== 'remove') {
        await safeReply(message, {
          content: `usage: \`${prefix}wl <add|remove|list> <@user|id?>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (!targetId) {
        await safeReply(message, {
          content: `pick a user: \`${prefix}wl ${action} <@user|id>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (targetId === CREATOR_USER_ID) {
        await safeReply(message, {
          content: 'creator already has access',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const before = list.length;
      if (action === 'add') {
        if (!list.includes(targetId)) list.push(targetId);
        config.creatorWhitelistUserIds = list;
        saveConfig(config);
        await safeReply(message, {
          content: neutralizeMentions(`creator-whitelisted <@${targetId}>`),
          allowedMentions: allowedMentionsAiSafe(),
        });
      } else {
        config.creatorWhitelistUserIds = list.filter((id) => id !== targetId);
        saveConfig(config);
        await safeReply(message, {
          content: neutralizeMentions(`removed <@${targetId}> from creator whitelist`),
          allowedMentions: allowedMentionsAiSafe(),
        });
      }

      const after = Array.isArray(config.creatorWhitelistUserIds) ? config.creatorWhitelistUserIds.length : before;
      const embed = buildModLogEmbed({
        title: 'Creator whitelist updated',
        moderator: message.author,
        target: { id: targetId, tag: `id ${targetId}` },
        reason: `${action} creator whitelist`,
        extraFields: [
          { name: 'Before', value: String(before), inline: true },
          { name: 'After', value: String(after), inline: true },
          { name: 'Message', value: `[Jump](${message.url})`, inline: false },
        ],
        color: action === 'add' ? 0x57f287 : 0xed4245,
      });
      await sendLogEmbed({ guild: message.guild, config, getGuildConfig, client }, embed);
      return;
    }

    if (cmd === 'q' || cmd === 'raw' || cmd === 'rawmode') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const mode = String(args[0] || 'status').trim().toLowerCase();
      const current = !!config.aiRawMode;

      if (mode === 'status') {
        await safeReply(message, {
          content: `q mode is ${current ? 'on' : 'off'}`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      let next = current;
      if (mode === 'toggle') next = !current;
      else if (mode === 'on' || mode === 'enable' || mode === 'enabled' || mode === '1' || mode === 'true') next = true;
      else if (mode === 'off' || mode === 'disable' || mode === 'disabled' || mode === '0' || mode === 'false') next = false;
      else {
        await safeReply(message, {
          content: `usage: \`${prefix}q <on|off|toggle|status>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      config.aiRawMode = next;
      saveConfig(config);

      await safeReply(message, {
        content: `q mode ${next ? 'enabled' : 'disabled'}${next ? ' (personality/sanitize off)' : ''}`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'debug' || cmd === 'dbg') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const mode = String(args[0] || 'toggle').trim().toLowerCase();
      const current = !!guildCfg?.aiDebugEnabled;

      if (mode === 'show' || mode === 'info' || mode === 'last') {
        const debugText = message.guild?.id
          ? formatServerDebugOutput(message.guild.id, guildCfg)
          : 'debug info is only available in server context';
        await safeReply(message, {
          content: debugText,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (mode === 'status') {
        const baseStatus = `ai debug mode is ${current ? 'on' : 'off'} for this server`;
        const serverDebug = message.guild?.id ? formatServerDebugOutput(message.guild.id, guildCfg) : '';
        await safeReply(message, {
          content: serverDebug ? `${baseStatus}\n\n${serverDebug}` : baseStatus,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      let next = current;
      if (mode === 'toggle') next = !current;
      else if (mode === 'on' || mode === 'enable' || mode === 'enabled' || mode === '1' || mode === 'true') next = true;
      else if (mode === 'off' || mode === 'disable' || mode === 'disabled' || mode === '0' || mode === 'false') next = false;
      else {
        await safeReply(message, {
          content: `usage: \`${prefix}debug <on|off|toggle|status|show>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      if (next && !message.member?.permissions?.has?.('Administrator')) {
        await safeReply(message, {
          content: 'Only a server administrator can enable diagnostics.',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }
      guildCfg.aiDebugEnabled = next;
      if (!next) clearServerAiDebug(message.guild?.id);
      saveConfig(config);

      const serverDebug = message.guild?.id ? formatServerDebugOutput(message.guild.id, guildCfg) : '';
      const toggleMsg = `ai debug mode ${next ? 'enabled' : 'disabled'} for this server`;
      await safeReply(message, {
        content: serverDebug ? `${toggleMsg}\n\n${serverDebug}` : toggleMsg,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'addapi' || cmd === 'aa' || cmd === 'apiadd' || cmd === 'addgq' || cmd === 'addhf' || cmd === 'addgm') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const key = String(args[0] || '').trim();
      if (!key) {
        await safeReply(message, {
          content: `usage: \`${prefix}addapi <key>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const forcedProvider = cmd === 'addgq' ? 'groq' : (cmd === 'addhf' ? 'huggingface' : (cmd === 'addgm' ? 'gemini' : ''));
      const provider = forcedProvider || detectApiProviderFromKey(key);
      const validForProvider = provider === 'groq'
        ? /^gsk_[a-zA-Z0-9_-]{16,}$/.test(key)
        : provider === 'huggingface'
          ? /^hf_[a-zA-Z0-9_-]{16,}$/.test(key)
          : provider === 'gemini'
            ? /^(AQ\.|AIza)[a-zA-Z0-9_-]{20,}$/.test(key)
            : false;
      if (!provider || !validForProvider) {
        await safeReply(message, {
          content: 'invalid api key format',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const providerConfig = {
        groq: {
          keyName: 'groqApiKeys',
          ensure: ensureGroqUsageRecord,
          onAdd: () => groqRestrictedCreatorNotified.delete(key),
        },
        huggingface: {
          keyName: 'hfApiKeys',
          ensure: ensureHfUsageRecord,
          onAdd: () => {},
        },
        gemini: {
          keyName: 'geminiApiKeys',
          ensure: ensureGeminiUsageRecord,
          onAdd: () => clearGeminiKeyRateLimitIfExpired(key),
        },
      }[provider];
      const keys = Array.isArray(config[providerConfig.keyName]) ? config[providerConfig.keyName] : [];
      const added = !keys.includes(key);
      if (added) keys.push(key);
      config[providerConfig.keyName] = keys;
      if (typeof providerConfig.ensure === 'function') providerConfig.ensure(key);
      if (typeof providerConfig.onAdd === 'function') providerConfig.onAdd();
      saveConfig(config);

      await safeReply(message, {
        content: `added ${getApiProviderLabel(provider).toLowerCase()} key ${maskApiKey(key)} (total ${keys.length})`,
        allowedMentions: allowedMentionsSafe(),
      });
      if (added && typeof notifyProviderOutageRecovered === 'function') {
        await notifyProviderOutageRecovered({ provider });
      }
      return;
    }

    if (cmd === 'rmgq' || cmd === 'removegq') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const token = String(args[0] || '').trim();
      if (!token) {
        await safeReply(message, {
          content: `usage: \`${prefix}rmgq <number|key|masked>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const keys = Array.isArray(config.groqApiKeys) ? config.groqApiKeys : [];
      const index = parseListIndex(token);
      const matchFromIndex = index > 0 ? keys[index - 1] : '';
      const match = matchFromIndex || keys.find((k) => k === token) || keys.find((k) => maskApiKey(k) === token);
      if (!match) {
        await safeReply(message, {
          content: index > 0 ? 'key number out of range' : 'key not found',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const removed = dropGroqManagedKey(match);

      await safeReply(message, {
        content: `removed groq key ${maskApiKey(match)} (total ${removed.remaining})`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'lsapi' || cmd === 'listapi' || cmd === 'apis') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const argFlags = new Set(
        args
          .map((arg) => String(arg || '').trim().toLowerCase())
          .filter(Boolean)
      );
      await sendMergedApiList(message, {
        wantsUnmasked: argFlags.has('un'),
        wantsRateLimitedOnly: argFlags.has('rl'),
      });
      return;
    }

    if (cmd === 'lsgq' || cmd === 'lshf' || cmd === 'lsgm') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, { content: pickRoast(), allowedMentions: allowedMentionsSafe() });
        return;
      }
      const argFlags = new Set(args.map((arg) => String(arg || '').trim().toLowerCase()).filter(Boolean));
      const preferredProvider = cmd === 'lsgq' ? 'groq' : (cmd === 'lshf' ? 'huggingface' : 'gemini');
      await sendMergedApiList(message, {
        wantsUnmasked: argFlags.has('un'),
        wantsRateLimitedOnly: argFlags.has('rl'),
        preferredProvider,
      });
      return;
    }

    if (cmd === 'lsgqmodel' || cmd === 'listgqmodel') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const currentModels = resolveGroqChatModels();
      const modelState = await fetchAvailableGroqModels();
      const emptyHint = modelState.error && isGroqRateLimitError(modelState.error)
        ? `All keys cooling down, retry in ${formatRetryAfterHuman(resolveGroqRetryAfterMs(modelState.error))}.`
        : 'No model list available yet.';

      const panelId = crypto.randomBytes(12).toString('hex');
      pendingApiListPanels.set(panelId, {
        ownerId: message.author.id,
        panelType: 'models',
        entries: modelState.models,
        providerLabel: 'Groq',
        source: modelState.source,
        stale: !!modelState.stale,
        currentModels,
        setCommandHint: `${prefix}setgq <number>[,<number2>,...]`,
        emptyHint,
        deprecatedExcluded: true,
        createdAt: Date.now(),
      });

      const payload = buildModelListPagePayload({
        entries: modelState.models,
        page: 1,
        panelId,
        providerLabel: 'Groq',
        source: modelState.source,
        stale: !!modelState.stale,
        currentModels,
        setCommandHint: `${prefix}setgq <number>[,<number2>,...]`,
        emptyHint,
        deprecatedExcluded: true,
      });
      const sent = await safeReply(message, {
        ...payload,
        allowedMentions: allowedMentionsSafe(),
      });
      if (!sent) pendingApiListPanels.delete(panelId);
      return;
    }

    if (cmd === 'lsgqocrmodel' || cmd === 'listgqocrmodel') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const currentModels = resolveGroqOcrModels();
      const modelState = await fetchAvailableGroqOcrModels();
      const emptyHint = modelState.error && isGroqRateLimitError(modelState.error)
        ? `All keys cooling down, retry in ${formatRetryAfterHuman(resolveGroqRetryAfterMs(modelState.error))}.`
        : 'No OCR model list available yet.';

      const panelId = crypto.randomBytes(12).toString('hex');
      pendingApiListPanels.set(panelId, {
        ownerId: message.author.id,
        panelType: 'models',
        entries: modelState.models,
        providerLabel: 'Groq OCR',
        source: modelState.source,
        stale: !!modelState.stale,
        currentModels,
        setCommandHint: `${prefix}setgqocr <number>[,<number2>,...]`,
        emptyHint,
        deprecatedExcluded: true,
        createdAt: Date.now(),
      });

      const payload = buildModelListPagePayload({
        entries: modelState.models,
        page: 1,
        panelId,
        providerLabel: 'Groq OCR',
        source: modelState.source,
        stale: !!modelState.stale,
        currentModels,
        setCommandHint: `${prefix}setgqocr <number>[,<number2>,...]`,
        emptyHint,
        deprecatedExcluded: true,
      });
      const sent = await safeReply(message, {
        ...payload,
        allowedMentions: allowedMentionsSafe(),
      });
      if (!sent) pendingApiListPanels.delete(panelId);
      return;
    }

    if (cmd === 'setgq') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      // Support comma-separated list of models: <primary>,<model2>,<model3>,...
      const modelInputRaw = args.join(' ');
      if (!modelInputRaw || !modelInputRaw.trim()) {
        const currentModels = resolveGroqChatModels();
        await safeReply(message, {
          content: `usage: \`${prefix}setgq <model|number>[,<model|number>,...]\`\ncurrent: ${currentModels.join(' → ')}\nuse \`${prefix}lsgqmodel\` to pick by number`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const modelInputs = modelInputRaw.split(',').map((s) => s.trim()).filter(Boolean);
      const modelState = await fetchAvailableGroqModels({ forceRefresh: true });
      const matchedModels = [];

      for (const modelInput of modelInputs) {
        const normalizedInput = normalizeGroqModelId(modelInput);
        const modelIndex = parseListIndex(normalizedInput);
        const matchByIndex = modelIndex > 0 ? modelState.models[modelIndex - 1] : '';
        const match = matchByIndex || modelState.models.find((m) => m.toLowerCase() === normalizedInput.toLowerCase());
        if (!match) {
          await safeReply(message, {
            content: modelState.models.length
              ? (
                modelIndex > 0
                  ? `invalid model number "${modelIndex}". run \`${prefix}lsgqmodel\` to see available models`
                  : `invalid model "${normalizedInput}". run \`${prefix}lsgqmodel\` to see available models`
              )
              : 'could not fetch Groq model list. add a valid Groq key and try again',
            allowedMentions: allowedMentionsSafe(),
          });
          return;
        }
        matchedModels.push(match);
      }

      const res = applyGroqProviders(matchedModels);
      await safeReply(message, {
        content: `models set to ${res.models.join(' → ')} (primary: ${res.models[0]})`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'setgqocr') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const modelInputRaw = args.join(' ');
      if (!modelInputRaw || !modelInputRaw.trim()) {
        const currentModels = resolveGroqOcrModels();
        await safeReply(message, {
          content: `usage: \`${prefix}setgqocr <model|number>[,<model|number>,...]\`\ncurrent: ${currentModels.join(' → ')}\nuse \`${prefix}lsgqocrmodel\` to pick by number`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const modelInputs = modelInputRaw.split(',').map((s) => s.trim()).filter(Boolean);
      const modelState = await fetchAvailableGroqOcrModels({ forceRefresh: true });
      const matchedModels = [];

      for (const modelInput of modelInputs) {
        const normalizedInput = normalizeGroqModelId(modelInput);
        const modelIndex = parseListIndex(normalizedInput);
        const matchByIndex = modelIndex > 0 ? modelState.models[modelIndex - 1] : '';
        const match = matchByIndex || modelState.models.find((m) => m.toLowerCase() === normalizedInput.toLowerCase());
        if (!match) {
          await safeReply(message, {
            content: modelState.models.length
              ? (
                modelIndex > 0
                  ? `invalid model number "${modelIndex}". run \`${prefix}lsgqocrmodel\` to see available models`
                  : `invalid model "${normalizedInput}". run \`${prefix}lsgqocrmodel\` to see available models`
              )
              : 'could not fetch Groq OCR model list. add a valid Groq key and try again',
            allowedMentions: allowedMentionsSafe(),
          });
          return;
        }
        matchedModels.push(match);
      }

      const res = applyGroqOcrProviders(matchedModels);
      await safeReply(message, {
        content: `groq ocr models set to ${res.models.join(' → ')} (primary: ${res.models[0]})`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'rmhf' || cmd === 'removehf') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, { content: pickRoast(), allowedMentions: allowedMentionsSafe() });
        return;
      }
      const token = String(args[0] || '').trim();
      if (!token) {
        await safeReply(message, {
          content: `usage: \`${prefix}rmhf <number|key|masked>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }
      const keys = Array.isArray(config.hfApiKeys) ? config.hfApiKeys : [];
      const index = parseListIndex(token);
      const matchFromIndex = index > 0 ? keys[index - 1] : '';
      const match = matchFromIndex || keys.find((k) => k === token) || keys.find((k) => maskApiKey(k) === token);
      if (!match) {
        await safeReply(message, {
          content: index > 0 ? 'key number out of range' : 'key not found',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }
      const removed = dropHfManagedKey(match);
      await safeReply(message, {
        content: `removed hf key ${maskApiKey(match)} (total ${removed.remaining})`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }


    if (cmd === 'rmgm' || cmd === 'removegm') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, { content: pickRoast(), allowedMentions: allowedMentionsSafe() });
        return;
      }
      const token = String(args[0] || '').trim();
      if (!token) {
        await safeReply(message, {
          content: `usage: \`${prefix}rmgm <number|key|masked>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }
      const keys = Array.isArray(config.geminiApiKeys) ? config.geminiApiKeys : [];
      const index = parseListIndex(token);
      const matchFromIndex = index > 0 ? keys[index - 1] : '';
      const match = matchFromIndex || keys.find((k) => k === token) || keys.find((k) => maskApiKey(k) === token);
      if (!match) {
        await safeReply(message, {
          content: index > 0 ? 'key number out of range' : 'key not found',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }
      const removed = dropGeminiManagedKey(match);
      await safeReply(message, {
        content: `removed gemini key ${maskApiKey(match)} (total ${removed.remaining})`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }


    if (cmd === 'lshfmodel' || cmd === 'listhfmodel') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, { content: pickRoast(), allowedMentions: allowedMentionsSafe() });
        return;
      }
      const currentModels = resolveHfChatModels();
      const modelState = await fetchAvailableHfModels();
      const emptyHint = 'No model list available yet.';

      const panelId = crypto.randomBytes(12).toString('hex');
      pendingApiListPanels.set(panelId, {
        ownerId: message.author.id,
        panelType: 'models',
        entries: modelState.models,
        providerLabel: 'Hugging Face',
        source: modelState.source,
        stale: !!modelState.stale,
        currentModels,
        setCommandHint: `${prefix}sethf <modelcompany/modelname[:provider]>[,<modelcompany/modelname[:provider]>,...]`,
        setCommandHintLabel: 'Set by exact model ID/provider',
        emptyHint,
        deprecatedExcluded: false,
        createdAt: Date.now(),
      });

      const payload = buildModelListPagePayload({
        entries: modelState.models,
        page: 1,
        panelId,
        providerLabel: 'Hugging Face',
        source: modelState.source,
        stale: !!modelState.stale,
        currentModels,
        setCommandHint: `${prefix}sethf <modelcompany/modelname[:provider]>[,<modelcompany/modelname[:provider]>,...]`,
        setCommandHintLabel: 'Set by exact model ID/provider',
        emptyHint,
        deprecatedExcluded: false,
      });
      const sent = await safeReply(message, { ...payload, allowedMentions: allowedMentionsSafe() });
      if (!sent) pendingApiListPanels.delete(panelId);
      return;
    }

    if (cmd === 'sethf') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, { content: pickRoast(), allowedMentions: allowedMentionsSafe() });
        return;
      }
      const modelInputRaw = args.join(' ');
      if (!modelInputRaw || !modelInputRaw.trim()) {
        const currentModels = resolveHfChatModels();
        await safeReply(message, {
          content: `usage: \`${prefix}sethf <modelcompany/modelname[:provider]>[,<modelcompany/modelname[:provider]>,...]\`\ncurrent: ${currentModels.join(' → ')}\nexample: \`${prefix}sethf moonshotai/Kimi-K2.6:deepinfra\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const modelInputs = modelInputRaw.split(',').map((s) => s.trim()).filter(Boolean);
      const modelState = await fetchAvailableHfModels({ forceRefresh: true });
      const matchedModels = [];

      for (const modelInput of modelInputs) {
        const normalizedInput = normalizeHfModelId(modelInput);
        const modelIndex = parseListIndex(normalizedInput);
        if (modelIndex > 0) {
          await safeReply(message, {
            content: `invalid model "${normalizedInput}". use exact Hugging Face repo ID, optionally with provider, e.g. \`${prefix}sethf moonshotai/Kimi-K2.6:deepinfra\``,
            allowedMentions: allowedMentionsSafe(),
          });
          return;
        }

        const baseInput = normalizedInput.split(':')[0];
        const match = modelState.models.find((m) => m.toLowerCase() === normalizedInput.toLowerCase());
        const baseMatch = modelState.models.find((m) => m.toLowerCase() === baseInput.toLowerCase());
        if (match && isHuggingFaceRepoId(match)) {
          matchedModels.push(match);
          continue;
        }
        if (baseMatch && isHuggingFaceRepoId(normalizedInput)) {
          matchedModels.push(normalizedInput);
          continue;
        }
        if (isHuggingFaceRepoId(normalizedInput)) {
          matchedModels.push(normalizedInput);
          continue;
        }

        await safeReply(message, {
          content: `invalid model "${normalizedInput}". use exact Hugging Face repo ID, optionally with provider, e.g. \`${prefix}sethf moonshotai/Kimi-K2.6:deepinfra\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const res = applyHfProviders(matchedModels);
      await safeReply(message, {
        content: `hf models set to ${res.models.join(' → ')} (primary: ${res.models[0]})`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'sethfocr') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, { content: pickRoast(), allowedMentions: allowedMentionsSafe() });
        return;
      }
      const modelInputRaw = args.join(' ');
      if (!modelInputRaw || !modelInputRaw.trim()) {
        const currentModels = resolveHfOcrModels();
        await safeReply(message, {
          content: `usage: \`${prefix}sethfocr <modelcompany/modelname[:provider]>[,<modelcompany/modelname[:provider]>,...]\`\ncurrent: ${currentModels.join(' → ')}\nexample: \`${prefix}sethfocr Qwen/Qwen2.5-VL-7B-Instruct:nebius\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const modelInputs = modelInputRaw.split(',').map((s) => s.trim()).filter(Boolean);
      const modelState = await fetchAvailableHfOcrModels({ forceRefresh: true });
      const matchedModels = [];

      for (const modelInput of modelInputs) {
        const normalizedInput = normalizeHfModelId(modelInput);
        const modelIndex = parseListIndex(normalizedInput);
        if (modelIndex > 0) {
          await safeReply(message, {
            content: `invalid model "${normalizedInput}". use exact Hugging Face repo ID, optionally with provider, e.g. \`${prefix}sethfocr Qwen/Qwen2.5-VL-7B-Instruct:nebius\``,
            allowedMentions: allowedMentionsSafe(),
          });
          return;
        }

        const baseInput = normalizedInput.split(':')[0];
        const match = modelState.models.find((m) => m.toLowerCase() === normalizedInput.toLowerCase());
        const baseMatch = modelState.models.find((m) => m.toLowerCase() === baseInput.toLowerCase());
        if (match && isHuggingFaceRepoId(match)) {
          matchedModels.push(match);
          continue;
        }
        if (baseMatch && isHuggingFaceRepoId(normalizedInput)) {
          matchedModels.push(normalizedInput);
          continue;
        }
        if (isHuggingFaceRepoId(normalizedInput)) {
          matchedModels.push(normalizedInput);
          continue;
        }

        await safeReply(message, {
          content: `invalid model "${normalizedInput}". use exact Hugging Face repo ID, optionally with provider, e.g. \`${prefix}sethfocr Qwen/Qwen2.5-VL-7B-Instruct:nebius\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const res = applyHfOcrProviders(matchedModels);
      await safeReply(message, {
        content: `hf ocr models set to ${res.models.join(' → ')} (primary: ${res.models[0]})`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'servers' || cmd === 'guilds' || cmd === 'srv') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const panelId = crypto.randomBytes(8).toString('hex');
      if (pendingServerInventoryPanels) {
        pendingServerInventoryPanels.set(panelId, {
          ownerId: message.author.id,
          createdAt: Date.now(),
          page: 1,
          selectedSort: 'recently_joined',
          searchQuery: '',
        });
      }

      const panelPayload = buildServerInventoryPanelPayload({
        client,
        panelId,
        page: 1,
        selectedSort: 'recently_joined',
        searchQuery: '',
      });

      const sent = await safeReply(message, {
        ...panelPayload,
        allowedMentions: allowedMentionsSafe(),
      });

      if (!sent && pendingServerInventoryPanels) {
        pendingServerInventoryPanels.delete(panelId);
      }
      return;
    }

    if (cmd === 'airouting' || cmd === 'aipanel' || cmd === 'airoute' || cmd === 'ar') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const panelPayload = buildAiRoutingPanelPayload(config);
      await safeReply(message, {
        ...panelPayload,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'stats') {
      const memory = process.memoryUsage();
      const cpu = process.cpuUsage();
      const uptime = Math.floor(process.uptime());
      const cpuStats = getCpuUsagePercent(cpu, uptime);
      const toMb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
      const days = Math.floor(uptime / 86_400);
      const hours = Math.floor((uptime % 86_400) / 3_600);
      const minutes = Math.floor((uptime % 3_600) / 60);
      const seconds = uptime % 60;
      const uptimeText = [days && `${days}d`, hours && `${hours}h`, minutes && `${minutes}m`, `${seconds}s`]
        .filter(Boolean)
        .join(' ');
      await safeReply(message, {
        content: [
          '**Bot Stats**',
          `**RAM (heap):** ${toMb(memory.heapUsed)} / ${toMb(memory.heapTotal)}`,
          `**RAM (rss):** ${toMb(memory.rss)}`,
          `**CPU:** ${cpuStats.totalPercent} (user ${cpuStats.userPercent} | system ${cpuStats.systemPercent})`,
          `**WS latency:** ${client.ws.ping >= 0 ? `${Math.round(client.ws.ping)}ms` : 'N/A'}`,
          `**Uptime:** ${uptimeText}`,
          `**Servers:** ${client.guilds.cache.size}`,
        ].join('\n'),
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'getinvite' || cmd === 'gi' || cmd === 'invite') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, { content: pickRoast(), allowedMentions: allowedMentionsSafe() });
        return;
      }

      const guildId = String(args[0] || '').trim();
      if (!/^\d{6,}$/.test(guildId)) {
        await safeReply(message, {
          content: `usage: \`${prefix}getinvite <serverId>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const guild = await client.guilds.fetch(guildId).catch(() => null);
      if (!guild) {
        await safeReply(message, { content: 'server not found or bot is not in it', allowedMentions: allowedMentionsSafe() });
        return;
      }

      const inviteUrl = await getGuildInviteUrl(guild);
      await safeReply(message, {
        content: inviteUrl || 'could not find or create an invite for that server',
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }

    if (cmd === 'testbot' || cmd === 'tb') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      await message.delete().catch(() => {});

      if (!args[0] || args[0].toLowerCase() === 'help') {
        await safeReply(message, {
          content: [
            `usage: \`${prefix}testbot <bot_token> [guild_id]\` (alias: \`${prefix}tb\`)`,
            'tests a bot token and verifies its permissions, gateway, and message roundtrip in this server.',
          ].join('\n'),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const rawToken = String(args[0] || '').replace(/^["']|["']$/g, '').trim();
      const targetGuildId = String(args[1] || message.guild?.id || '').trim();

      if (!targetGuildId) {
        await safeReply(message, {
          content: `please specify a server id when running from DM: \`${prefix}testbot <bot_token> <server_id>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const statusMsg = await safeReply(message, {
        content: 'testing bot environment...',
        allowedMentions: allowedMentionsSafe(),
      });

      const targetChannelId = (message.guild?.id === targetGuildId) ? message.channel?.id : null;
      const report = await runTestBotEnvironment({
        token: rawToken,
        guildId: targetGuildId,
        channelId: targetChannelId,
        timeoutMs: 20000,
      });

      const output = formatEnvironmentTestReport(report);
      if (statusMsg && typeof statusMsg.edit === 'function') {
        await statusMsg.edit({
          content: output,
          allowedMentions: allowedMentionsSafe(),
        }).catch(async () => {
          await safeReply(message, {
            content: output,
            allowedMentions: allowedMentionsSafe(),
          });
        });
      } else {
        await safeReply(message, {
          content: output,
          allowedMentions: allowedMentionsSafe(),
        });
      }
      return;
    }

    if (cmd === 'testai' || cmd === 'ta' || cmd === 'testmsg') {
      if (!isCreatorBypassUser(message.author?.id, CREATOR_USER_ID)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      await message.delete().catch(() => {});

      if (args[0] && args[0].toLowerCase() === 'help') {
        await safeReply(message, {
          content: `usage: \`${prefix}testai\` (aliases: \`${prefix}ta\`, \`${prefix}testmsg\`) | makes one live ai call per configured provider using a ready key.`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const statusMsg = await safeReply(message, {
        content: 'testing ai providers...',
        allowedMentions: allowedMentionsSafe(),
      });

      const testMessages = [{ role: 'user', content: 'Reply with exactly: ok' }];
      const providerTesters = {
        groq: {
          label: 'Groq',
          keys: () => normalizeStringList(config.groqApiKeys),
          isBlocked: (key) => readGroqUsageStats(key).blockedUntilAt > Date.now(),
          model: () => resolveGroqChatModels()[0] || 'llama-3.3-70b-versatile',
          run: (key, model) => groqChatCompletion({
            apiKey: key,
            messages: testMessages,
            model,
            temperature: 0.1,
            maxTokens: 8,
            timeoutMs: 15000,
          }),
          recordSuccess: (key) => markGroqInferenceUsage(key, { kind: 'chat', ok: true }),
          recordFailure: (key, err) => markGroqInferenceUsage(key, { kind: 'chat', ok: false, error: String(err?.message || err) }),
        },
        huggingface: {
          label: 'HuggingFace',
          keys: () => normalizeStringList(config.hfApiKeys),
          isBlocked: (key) => readHfUsageStats(key).blockedUntilAt > Date.now(),
          model: () => resolveHfChatModels()[0] || 'meta-llama/Llama-3.3-70B-Instruct',
          run: (key, model) => huggingfaceChatCompletion({
            apiKey: key,
            messages: testMessages,
            model,
            temperature: 0.1,
            maxTokens: 8,
            timeoutMs: 15000,
          }),
          recordSuccess: (key) => markHfInferenceUsage(key, { kind: 'chat', ok: true }),
          recordFailure: (key, err) => markHfInferenceUsage(key, { kind: 'chat', ok: false, error: String(err?.message || err) }),
        },
        gemini: {
          label: 'Gemini',
          keys: () => {
            const keys = normalizeStringList(config.geminiApiKeys);
            return keys.length > 0 ? keys : [GEMINI_API_KEY].filter(Boolean);
          },
          model: () => (Array.isArray(config.geminiChatModels) && config.geminiChatModels[0]) ? config.geminiChatModels[0] : DEFAULT_GEMINI_MODEL,
          run: (key, model) => geminiChatCompletion({
            apiKey: key,
            messages: testMessages,
            model,
            temperature: 0.1,
            maxTokens: 8,
            timeoutMs: 15000,
          }),
          recordSuccess: (key) => markGeminiInferenceUsage(key, { kind: 'chat', ok: true }),
          recordFailure: (key, err) => markGeminiInferenceUsage(key, { kind: 'chat', ok: false, error: String(err?.message || err) }),
        },
      };

      const configured = resolveInferenceProviders()
        .map((providerId) => ({ providerId, tester: providerTesters[providerId] }))
        .filter((entry) => entry.tester);

      const lines = [
        `ai provider test (${configured.length} provider${configured.length === 1 ? '' : 's'})`,
      ];

      for (const { providerId, tester } of configured) {
        const keys = tester.keys();
        const readyKeys = tester.isBlocked
          ? keys.filter((key) => !tester.isBlocked(key))
          : keys;
        const key = readyKeys[0];

        if (!key) {
          lines.push(`${tester.label}: skipped - no ready keys configured`);
          continue;
        }

        const startedAt = Date.now();
        try {
          const replyText = await tester.run(key, tester.model());
          const latencyMs = Date.now() - startedAt;
          const snippet = String(replyText || '').replace(/\s+/g, ' ').trim().slice(0, 40);
          if (typeof tester.recordSuccess === 'function') tester.recordSuccess(key);
          lines.push(
            `${tester.label}: OK in ${latencyMs}ms (${maskApiKey(key)}, ${tester.model()})${snippet ? ` - ${snippet}` : ''}`
          );
        } catch (error) {
          const latencyMs = Date.now() - startedAt;
          if (typeof tester.recordFailure === 'function') tester.recordFailure(key, error);
          lines.push(
            `${tester.label}: FAIL in ${latencyMs}ms (${maskApiKey(key)}) - ${String(error?.message || error).replace(/\s+/g, ' ').slice(0, 120)}`
          );
        }
      }

      const output = lines.join('\n');
      if (statusMsg && typeof statusMsg.edit === 'function') {
        await statusMsg.edit({
          content: output,
          allowedMentions: allowedMentionsSafe(),
        }).catch(async () => {
          await safeReply(message, {
            content: output,
            allowedMentions: allowedMentionsSafe(),
          });
        });
      } else {
        await safeReply(message, {
          content: output,
          allowedMentions: allowedMentionsSafe(),
        });
      }
      return;
    }

    const moderationPrefixHandled = await handleModerationPrefixCommand({
      cmd,
      args,
      prefix,
      message,
      guildCfg,
      deps: {
        hasBanPermission,
        hasModPermission,
        parseDurationToMs,
        parseDurationToSeconds,
        normalizeBanDeleteSeconds,
        formatDuration,
        getRandomTriggerPercentForGuild,
        clampRandomTriggerPercent,
        formatPercent,
        DEFAULT_AI_RANDOM_TRIGGER_PERCENT,
        MAX_AI_RANDOM_TRIGGER_PERCENT,
        EXEMPT_USER_ID,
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
        allowedMentionsCommandReply: allowedMentionsCommandReply || allowedMentionsSafe,
      },
    });
    if (moderationPrefixHandled) return;

    if (cmd === 'setglog' || cmd === 'setlog' || cmd === 'glog') {
      if (!hasCreatorWhitelistAccess(config, message.author.id)) {
        await safeReply(message, {
          content: pickRoast(),
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const scope = String(args[0] || '').trim().toLowerCase();
      const scopeToConfigKey = {
        ai: 'globalAiLogChannelId',
        modactions: 'globalModActionsLogChannelId',
        error: 'globalErrorLogChannelId',
        errors: 'globalErrorLogChannelId',
      };
      const configKey = scopeToConfigKey[scope];
      if (!configKey) {
        await safeReply(message, {
          content: `usage: \`${prefix}setglog <ai|modactions|error> <#channel|channelId|off>\``,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const token = (args[1] || '').trim();
      if (token && ['off', 'none', 'clear', 'disable'].includes(token.toLowerCase())) {
        config[configKey] = null;
        saveConfig(config);
        await safeReply(message, {
          content: `global ${scope} log disabled`,
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      const channelId = parseChannelId(token) || message.channel?.id;
      const target = await client.channels.fetch(channelId).catch(() => null);
      if (!target || !target.isTextBased?.() || !target.guildId) {
        await safeReply(message, {
          content: 'invalid channel use a text channel in a server',
          allowedMentions: allowedMentionsSafe(),
        });
        return;
      }

      config[configKey] = target.id;
      saveConfig(config);

      await safeReply(message, {
        content: `global ${scope} log set to <#${target.id}>`,
        allowedMentions: allowedMentionsSafe(),
      });
      return;
    }
    } catch (err) {
      console.error('[command] execution failed');
      if (typeof logCommandErrorToGlobalLog === 'function') {
        await logCommandErrorToGlobalLog({
          client,
          config,
          command: `${prefix}${cmd}`,
          error: err,
        });
      }
      await safeReply(message, {
        content: 'an error occurred while running this command',
        allowedMentions: allowedMentionsSafe(),
      }).catch(() => {});
    }

  };
}

module.exports = {
  createMessageCreateHandler,
  parseUserIdToken: defaultParseUserIdToken,
  parseChannelId: defaultParseChannelId,
};
