const {
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ApplicationIntegrationType,
} = require('discord.js');
const { isCreatorBypassUser } = require('../utils/creatorBypass');
const { isCommandDisabled } = require('../commands/commandDisable');
const { defaultCommandAllowedMentions } = require('../utils/discord');
const { clampOcrTemperature } = require('../services/configService');
const { hasEmbedLinksPermission } = require('../utils/permissions');
const { getCpuUsagePercent } = require('../utils/time');
const { handleTranslateCommand } = require('../commands/translateCommand');
const { buildVersionReply } = require('../commands/versionCommand');
const { executeSummarize } = require('../services/summarizeService');
const { ADMIN_SLASH_COMMAND_NAMES } = require('../commands/adminCommands');
const {
  buildAiRoutingPanelPayload,
  buildWordThresholdModal,
  parseWordThreshold,
  DEFAULT_AI_CIRCUMSTANCE_ROUTING,
  MIN_WORD_THRESHOLD,
  MAX_WORD_THRESHOLD,
} = require('../services/aiRoutingPanelService');
const { buildServerInventoryPanelPayload } = require('../services/serverInventoryPanelService');
const {
  buildTermsAgreementPayload,
  buildTermsAgreedSuccessPayload,
} = require('../services/termsService');
const {
  hasUserAgreedTerms: hasUserAgreedTermsDefault,
  recordUserTermsAgreement: recordUserTermsAgreementDefault,
} = require('../services/configService');
const { parseUserIdToken: defaultParseUserIdToken } = require('./messageReference');
const { buildGuidePagePayload } = require('../commands/guidePages');
const { chunkLines: defaultChunkLines } = require('../utils/text');

const NO_EMBED_PERM_MESSAGE = "I don't have permission to send embeds in this channel.";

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
  if (typeof normalized.content === 'string' && normalized.content.length > 2000) {
    normalized.content = `${normalized.content.slice(0, 1997)}...`;
  }
  if (normalized.ephemeral) {
    normalized.flags = (normalized.flags || 0) | 64;
  }
  return normalized;
}

async function replyInteraction(interaction, payload, allowedMentionsSafe) {
  const allowedMentions = typeof allowedMentionsSafe === 'function'
    ? allowedMentionsSafe()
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

function createInteractionCreateHandler({
  pendingApiListPanels,
  API_LIST_PANEL_TTL_MS,
  buildModelListPagePayload,
  buildApiListPagePayload,
  mentionReviewSubsystem,
  sayDraftSubsystem,
  getGuildConfig,
  config,
  DEFAULT_PREFIX,
  MODERATION_SLASH_COMMANDS = [],
  client,
  buildHelpText,
  buildHelpEmbeds,
  dmHelp,
  handleModerationSlashCommand = () => false,
  hasBanPermission,
  hasModPermission,
  parseDurationToMs,
  parseDurationToSeconds,
  normalizeBanDeleteSeconds,
  formatDuration,
  getRandomTriggerPercentForGuild,
  clampRandomTriggerPercent,
  formatPercent,
  MAX_AI_RANDOM_TRIGGER_PERCENT,
  EXEMPT_USER_ID,
  saveConfig,
  buildModLogEmbed,
  sendLogEmbed,
  buildUserIdRevealComponents = () => [],
  PermissionsBitField,
  hasCreatorWhitelistAccess,
  hasUserAgreedTerms = hasUserAgreedTermsDefault,
  recordUserTermsAgreement = recordUserTermsAgreementDefault,
  pickRoast,
  neutralizeMentions,
  allowedMentionsAiSafe,
  parseUserIdToken = defaultParseUserIdToken,
  CREATOR_USER_ID,
  sendWithMentionReview,
  allowedMentionsSafe,
  toEmbedFieldValue,
  chunkLines = defaultChunkLines,
  isUserAiBlacklisted = () => false,
  callAiInference,
  logCommandErrorToGlobalLog,
  logErrorToGlobalLog,
  pendingServerInventoryPanels,
  aiLimits,
  aiSlashCommand,
  searchCommand,
} = {}) {
  return async function onInteractionCreate(interaction) {
    const installOwners = interaction.authorizingIntegrationOwners;
    const isGuildInteraction = !!interaction.guildId
      && (!installOwners || installOwners[ApplicationIntegrationType.GuildInstall] !== undefined);
    const guildCfg = isGuildInteraction ? getGuildConfig(config, interaction.guildId) : null;
    const prefix = isGuildInteraction ? (guildCfg.prefix || DEFAULT_PREFIX) : DEFAULT_PREFIX;

    if (interaction.commandName === 'presence' && interaction.options?.getSubcommand?.(false) === 'optout') {
      const { handlePresenceSlash } = require('../commands/presenceCommand');
      return handlePresenceSlash(interaction, config, { replyInteraction });
    }

    if (isUserAiBlacklisted(config, guildCfg, interaction.user?.id)) {
      if (typeof interaction.reply === 'function' && !interaction.replied && !interaction.deferred) {
        await replyInteraction(interaction, {
          content: 'You are blacklisted from using this bot.',
          ephemeral: true,
        }).catch(() => {});
      }
      return;
    }

    if (aiSlashCommand && await aiSlashCommand.handleComponent(interaction)) return;

    if (interaction.isButton()) {
      const userIdParts = String(interaction.customId || '').split(':');
      if (userIdParts.length === 2 && userIdParts[0] === 'loguserid') {
        const targetId = String(userIdParts[1] || '').trim();
        const creatorBypass = hasCreatorWhitelistAccess(config, interaction.user?.id);
        const moderator = hasModPermission(interaction.memberPermissions || interaction.member);
        if (!creatorBypass && !moderator) {
          await replyInteraction(interaction, {
            content: 'You need moderator permissions to view this user ID.',
            ephemeral: true,
          }).catch(() => {});
          return;
        }
        await replyInteraction(interaction, {
          content: `User ID: \`${targetId}\``,
          ephemeral: true,
        }).catch(() => {});
        return;
      }

      const apiParts = String(interaction.customId || '').split(':');
      if (apiParts.length === 3 && apiParts[0] === 'apilist') {
        const panelId = String(apiParts[1] || '').trim();
        const requestedPage = Number.parseInt(apiParts[2], 10);
        const pending = pendingApiListPanels.get(panelId);

        if (!pending?.entries || !Array.isArray(pending.entries)) {
          await replyInteraction(interaction, { content: 'This list panel has expired. Run the list command again.', ephemeral: true }).catch(() => {});
          return;
        }

        if (interaction.user.id !== pending.ownerId) {
          await replyInteraction(interaction, { content: 'This panel belongs to another user.', ephemeral: true }).catch(() => {});
          return;
        }

        if (!pending.createdAt || Date.now() - pending.createdAt > API_LIST_PANEL_TTL_MS) {
          pendingApiListPanels.delete(panelId);
          await replyInteraction(interaction, { content: 'This list panel has expired. Run the list command again.', ephemeral: true }).catch(() => {});
          return;
        }

        const panelType = String(pending.panelType || 'api-keys');
        const payload = panelType === 'models'
          ? buildModelListPagePayload({
              entries: pending.entries,
              page: Number.isFinite(requestedPage) ? requestedPage : 1,
              panelId,
              providerLabel: String(pending.providerLabel || 'Groq'),
              source: String(pending.source || 'none'),
              stale: !!pending.stale,
              currentModels: Array.isArray(pending.currentModels) ? pending.currentModels : [],
              setCommandHint: String(pending.setCommandHint || ''),
              setCommandHintLabel: String(pending.setCommandHintLabel || 'Select by number'),
              emptyHint: String(pending.emptyHint || 'No model list available yet.'),
              deprecatedExcluded: !!pending.deprecatedExcluded,
            })
          : buildApiListPagePayload({
              entries: pending.entries,
              page: Number.isFinite(requestedPage) ? requestedPage : 1,
              panelId,
              providerLabel: String(pending.providerLabel || 'Groq'),
              providerOptions: pending.providerOptions,
              selectedProvider: String(pending.selectedProvider || ''),
              selectedStatus: String(pending.selectedStatus || 'ready'),
              selectedSort: String(pending.selectedSort || 'default'),
            });
        await interaction.update(payload).catch(async () => {
          if (!interaction.replied && !interaction.deferred) {
            await replyInteraction(interaction, { content: 'Failed to turn page.', ephemeral: true }).catch(() => {});
          }
        });
        return;
      }

      if (interaction.customId?.startsWith('airouting_')) {
        if (!hasCreatorWhitelistAccess(config, interaction.user?.id)) {
          await replyInteraction(interaction, {
            content: 'Only creators and whitelisted users can modify AI circumstance routing.',
            ephemeral: true,
          }).catch(() => {});
          return;
        }

        if (!config.aiCircumstanceRouting || typeof config.aiCircumstanceRouting !== 'object') {
          config.aiCircumstanceRouting = { ...DEFAULT_AI_CIRCUMSTANCE_ROUTING };
        }

        if (interaction.customId === 'airouting_thresh_edit') {
          await interaction.showModal(buildWordThresholdModal(config.aiCircumstanceRouting.wordThreshold)).catch(() => {});
          return;
        }

        if (interaction.customId === 'airouting_reset') {
          config.aiCircumstanceRouting = { ...DEFAULT_AI_CIRCUMSTANCE_ROUTING };
          saveConfig(config);
          await interaction.update(buildAiRoutingPanelPayload(config)).catch(() => {});
          return;
        }

        return;
      }

      if (interaction.customId?.startsWith('guide_page:')) {
        const parts = String(interaction.customId || '').split(':');
        const ownerId = String(parts[1] || '').trim();
        const requestedPage = Number.parseInt(parts[2], 10);

        if (ownerId && interaction.user.id !== ownerId) {
          await replyInteraction(interaction, {
            content: 'Only the person who opened this guide can flip through the pages.',
            ephemeral: true,
          }).catch(() => {});
          return;
        }

        const payload = buildGuidePagePayload({
          guildCfg: getGuildConfig(config, interaction.guildId),
          config,
          guildId: interaction.guildId,
          ownerId: ownerId || interaction.user.id,
          page: Number.isFinite(requestedPage) ? requestedPage : 1,
        });
        await interaction
          .update({
            embeds: [payload.embed],
            components: [{ type: 1, components: payload.buttons }],
          })
          .catch(() => {});
        return;
      }

      if (interaction.customId?.startsWith('serverinv_')) {
        const parts = String(interaction.customId || '').split(':');
        const action = parts[0];
        const panelId = String(parts[1] || '').trim();

        if (action === 'serverinv_noop') {
          await interaction.deferUpdate().catch(() => {});
          return;
        }

        const pending = pendingServerInventoryPanels?.get?.(panelId) || {
          ownerId: interaction.user.id,
          createdAt: Date.now(),
          page: 1,
          selectedSort: 'recently_joined',
          searchQuery: '',
        };

        if (interaction.user.id !== pending.ownerId && !hasCreatorWhitelistAccess(config, interaction.user?.id)) {
          await replyInteraction(interaction, {
            content: 'Only the creator or whitelisted user who requested this panel can interact with it.',
            ephemeral: true,
          }).catch(() => {});
          return;
        }

        if (action === 'serverinv_page') {
          const requestedPage = Number.parseInt(parts[2], 10);
          pending.page = Number.isFinite(requestedPage) ? requestedPage : 1;
          pendingServerInventoryPanels?.set?.(panelId, pending);
          const payload = buildServerInventoryPanelPayload({
            client,
            panelId,
            page: pending.page,
            selectedSort: pending.selectedSort,
            searchQuery: pending.searchQuery,
          });
          await interaction.update(payload).catch(() => {});
          return;
        }

        if (action === 'serverinv_search') {
          const modal = new ModalBuilder()
            .setCustomId(`serverinv_search_modal:${panelId}`)
            .setTitle('Search Servers');

          const input = new TextInputBuilder()
            .setCustomId('query')
            .setLabel('Server Name or Snowflake ID')
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('Type server name or ID')
            .setRequired(false);

          if (pending.searchQuery) {
            input.setValue(pending.searchQuery);
          }

          modal.addComponents(new ActionRowBuilder().addComponents(input));
          await interaction.showModal(modal).catch(() => {});
          return;
        }

        if (action === 'serverinv_clear_search') {
          pending.searchQuery = '';
          pending.page = 1;
          pendingServerInventoryPanels?.set?.(panelId, pending);
          const payload = buildServerInventoryPanelPayload({
            client,
            panelId,
            page: 1,
            selectedSort: pending.selectedSort,
            searchQuery: '',
          });
          await interaction.update(payload).catch(() => {});
          return;
        }

        if (action === 'serverinv_refresh') {
          const payload = buildServerInventoryPanelPayload({
            client,
            panelId,
            page: pending.page,
            selectedSort: pending.selectedSort,
            searchQuery: pending.searchQuery,
          });
          await interaction.update(payload).catch(() => {});
          return;
        }

        return;
      }

      if (typeof interaction.customId === 'string' && interaction.customId.startsWith('terms_agree:')) {
        const targetUserId = interaction.customId.slice('terms_agree:'.length).trim();
        if (targetUserId && interaction.user.id !== targetUserId) {
          await replyInteraction(interaction, {
            content: 'This agreement prompt belongs to another user.',
            ephemeral: true,
          }).catch(() => {});
          return;
        }

        recordUserTermsAgreement(config, interaction.user.id);
        const payload = buildTermsAgreedSuccessPayload();
        await interaction.update(payload).catch(async () => {
          await replyInteraction(interaction, { ...payload, ephemeral: true }).catch(() => {});
        });
        return;
      }

      const mentionReviewHandled = await mentionReviewSubsystem.handleButtonInteraction(interaction);
      if (mentionReviewHandled) return;

      if (sayDraftSubsystem?.handleButtonInteraction) {
        const sayDraftHandled = await sayDraftSubsystem.handleButtonInteraction(interaction);
        if (sayDraftHandled) return;
      }

      return;
    }

    if (typeof interaction.isStringSelectMenu === 'function' && interaction.isStringSelectMenu()) {
      if (
        interaction.customId === 'airouting_short' ||
        interaction.customId === 'airouting_long' ||
        interaction.customId === 'airouting_summarize' ||
        interaction.customId === 'airouting_translate'
      ) {
        if (!hasCreatorWhitelistAccess(config, interaction.user?.id)) {
          await replyInteraction(interaction, {
            content: 'Only creators and whitelisted users can modify AI circumstance routing.',
            ephemeral: true,
          }).catch(() => {});
          return;
        }

        if (!config.aiCircumstanceRouting || typeof config.aiCircumstanceRouting !== 'object') {
          config.aiCircumstanceRouting = { ...DEFAULT_AI_CIRCUMSTANCE_ROUTING };
        }

        const allowedProviders = ['gemini', 'groq', 'huggingface'];
        const selectedValues = (Array.isArray(interaction.values) ? interaction.values : [interaction.values])
          .map((v) => String(v || '').trim().toLowerCase())
          .filter((v) => allowedProviders.includes(v));

        const resolveTogglePair = (values, prevPrimary, prevSecondary) => {
          if (!values || values.length === 0) return { primary: prevPrimary || 'gemini', secondary: '' };
          if (values.length === 1) return { primary: values[0], secondary: '' };
          const [v0, v1] = values;
          if (prevPrimary && values.includes(prevPrimary)) {
            const sec = values.find((v) => v !== prevPrimary) || '';
            return { primary: prevPrimary, secondary: sec };
          }
          if (prevSecondary && values.includes(prevSecondary)) {
            const sec = values.find((v) => v !== prevSecondary) || '';
            return { primary: prevSecondary, secondary: sec };
          }
          return { primary: v0, secondary: v1 };
        };

        if (selectedValues.length > 0) {
          if (interaction.customId === 'airouting_short') {
            const pair = resolveTogglePair(
              selectedValues,
              config.aiCircumstanceRouting.shortProvider,
              config.aiCircumstanceRouting.shortSecondaryProvider,
            );
            config.aiCircumstanceRouting.shortProvider = pair.primary;
            config.aiCircumstanceRouting.shortSecondaryProvider = pair.secondary;
          } else if (interaction.customId === 'airouting_long') {
            const pair = resolveTogglePair(
              selectedValues,
              config.aiCircumstanceRouting.longProvider,
              config.aiCircumstanceRouting.longSecondaryProvider,
            );
            config.aiCircumstanceRouting.longProvider = pair.primary;
            config.aiCircumstanceRouting.longSecondaryProvider = pair.secondary;
          } else if (interaction.customId === 'airouting_summarize') {
            const pair = resolveTogglePair(
              selectedValues,
              config.aiCircumstanceRouting.summarizeProvider,
              config.aiCircumstanceRouting.summarizeSecondaryProvider,
            );
            config.aiCircumstanceRouting.summarizeProvider = pair.primary;
            config.aiCircumstanceRouting.summarizeSecondaryProvider = pair.secondary;
          } else if (interaction.customId === 'airouting_translate') {
            const pair = resolveTogglePair(
              selectedValues,
              config.aiCircumstanceRouting.translateProvider,
              config.aiCircumstanceRouting.translateSecondaryProvider,
            );
            config.aiCircumstanceRouting.translateProvider = pair.primary;
            config.aiCircumstanceRouting.translateSecondaryProvider = pair.secondary;
          }
          saveConfig(config);
        }

        await interaction.update(buildAiRoutingPanelPayload(config)).catch(() => {});
        return;
      }

      const selectParts = String(interaction.customId || '').split(':');
      if (selectParts.length === 2 && selectParts[0] === 'apilistselect') {
        const panelId = String(selectParts[1] || '').trim();
        const pending = pendingApiListPanels.get(panelId);

        if (!pending?.providerStates) {
          await replyInteraction(interaction, { content: 'This list panel has expired. Run the list command again.', ephemeral: true }).catch(() => {});
          return;
        }

        if (interaction.user.id !== pending.ownerId) {
          await replyInteraction(interaction, { content: 'This panel belongs to another user.', ephemeral: true }).catch(() => {});
          return;
        }

        if (!pending.createdAt || Date.now() - pending.createdAt > API_LIST_PANEL_TTL_MS) {
          pendingApiListPanels.delete(panelId);
          await replyInteraction(interaction, { content: 'This list panel has expired. Run the list command again.', ephemeral: true }).catch(() => {});
          return;
        }

        const [provider, status] = String(interaction.values?.[0] || '').split(':');
        const selectedProvider = ['groq', 'huggingface', 'gemini'].includes(provider) ? provider : pending.selectedProvider;
        const selectedStatus = status === 'rl' ? 'rl' : 'ready';
        let entries = pending.providerStates?.[selectedProvider]?.[selectedStatus] || [];
        const providerLabels = { groq: 'Groq', huggingface: 'Hugging Face', gemini: 'Google Gemini' };
        const providerLabel = `${providerLabels[selectedProvider] || 'API'}${selectedStatus === 'rl' ? ' (Rate Limited)' : ''}`;

        const sortMode = pending.selectedSort || 'default';
        if (sortMode === 'usage_desc') {
          entries = [...entries].sort((a, b) => (b.stats?.total || 0) - (a.stats?.total || 0));
        } else if (sortMode === 'usage_asc') {
          entries = [...entries].sort((a, b) => (a.stats?.total || 0) - (b.stats?.total || 0));
        } else if (sortMode === 'last_used_desc') {
          entries = [...entries].sort((a, b) => (b.stats?.lastUsedAt || 0) - (a.stats?.lastUsedAt || 0));
        } else if (sortMode === 'last_used_asc') {
          entries = [...entries].sort((a, b) => (a.stats?.lastUsedAt || 0) - (b.stats?.lastUsedAt || 0));
        }

        pending.selectedProvider = selectedProvider;
        pending.selectedStatus = selectedStatus;
        pending.entries = entries;
        pending.providerLabel = providerLabel;
        pendingApiListPanels.set(panelId, pending);

        const payload = buildApiListPagePayload({
          entries,
          page: 1,
          panelId,
          providerLabel,
          providerOptions: pending.providerOptions,
          selectedProvider,
          selectedStatus,
          selectedSort: sortMode,
        });
        await interaction.update(payload).catch(async () => {
          if (!interaction.replied && !interaction.deferred) {
            await replyInteraction(interaction, { content: 'Failed to update list.', ephemeral: true }).catch(() => {});
          }
        });
        return;
      }
      if (selectParts.length === 2 && selectParts[0] === 'apilistsort') {
        const panelId = String(selectParts[1] || '').trim();
        const pending = pendingApiListPanels.get(panelId);

        if (!pending?.providerStates) {
          await replyInteraction(interaction, { content: 'This list panel has expired. Run the list command again.', ephemeral: true }).catch(() => {});
          return;
        }

        if (interaction.user.id !== pending.ownerId) {
          await replyInteraction(interaction, { content: 'This panel belongs to another user.', ephemeral: true }).catch(() => {});
          return;
        }

        if (!pending.createdAt || Date.now() - pending.createdAt > API_LIST_PANEL_TTL_MS) {
          pendingApiListPanels.delete(panelId);
          await replyInteraction(interaction, { content: 'This list panel has expired. Run the list command again.', ephemeral: true }).catch(() => {});
          return;
        }

        const sortMode = String(interaction.values?.[0] || 'default');
        pending.selectedSort = sortMode;

        let entries = pending.providerStates?.[pending.selectedProvider]?.[pending.selectedStatus] || [];
        if (sortMode === 'usage_desc') {
          entries = [...entries].sort((a, b) => (b.stats?.total || 0) - (a.stats?.total || 0));
        } else if (sortMode === 'usage_asc') {
          entries = [...entries].sort((a, b) => (a.stats?.total || 0) - (b.stats?.total || 0));
        } else if (sortMode === 'last_used_desc') {
          entries = [...entries].sort((a, b) => (b.stats?.lastUsedAt || 0) - (a.stats?.lastUsedAt || 0));
        } else if (sortMode === 'last_used_asc') {
          entries = [...entries].sort((a, b) => (a.stats?.lastUsedAt || 0) - (b.stats?.lastUsedAt || 0));
        }

        pending.entries = entries;
        pendingApiListPanels.set(panelId, pending);

        const payload = buildApiListPagePayload({
          entries,
          page: 1,
          panelId,
          providerLabel: pending.providerLabel,
          providerOptions: pending.providerOptions,
          selectedProvider: pending.selectedProvider,
          selectedStatus: pending.selectedStatus,
          selectedSort: pending.selectedSort,
        });
        await interaction.update(payload).catch(async () => {
          if (!interaction.replied && !interaction.deferred) {
            await replyInteraction(interaction, { content: 'Failed to update list.', ephemeral: true }).catch(() => {});
          }
        });
        return;
      }

      if (interaction.customId?.startsWith('serverinv_sort:')) {
        const panelId = interaction.customId.split(':')[1];
        const pending = pendingServerInventoryPanels?.get?.(panelId) || {
          ownerId: interaction.user.id,
          createdAt: Date.now(),
          page: 1,
          selectedSort: 'recently_joined',
          searchQuery: '',
        };

        if (interaction.user.id !== pending.ownerId && !hasCreatorWhitelistAccess(config, interaction.user?.id)) {
          await replyInteraction(interaction, {
            content: 'Only the creator or whitelisted user who requested this panel can interact with it.',
            ephemeral: true,
          }).catch(() => {});
          return;
        }

        const selectedSort = String(interaction.values?.[0] || 'recently_joined');
        pending.selectedSort = selectedSort;
        pending.page = 1;
        pendingServerInventoryPanels?.set?.(panelId, pending);

        const payload = buildServerInventoryPanelPayload({
          client,
          panelId,
          page: 1,
          selectedSort,
          searchQuery: pending.searchQuery,
        });
        await interaction.update(payload).catch(() => {});
        return;
      }
    }

    if (typeof interaction.isModalSubmit === 'function' && interaction.isModalSubmit()) {
      if (interaction.customId === 'airouting_thresh_modal') {
        if (!hasCreatorWhitelistAccess(config, interaction.user?.id)) {
          await replyInteraction(interaction, {
            content: 'Only creators and whitelisted users can modify AI circumstance routing.',
            ephemeral: true,
          }).catch(() => {});
          return;
        }
        const threshold = parseWordThreshold(interaction.fields?.getTextInputValue?.('airouting_thresh_value'));
        if (threshold === null) {
          await replyInteraction(interaction, {
            content: `Word threshold must be a whole number from ${MIN_WORD_THRESHOLD} to ${MAX_WORD_THRESHOLD}.`,
            ephemeral: true,
          }).catch(() => {});
          return;
        }
        if (!config.aiCircumstanceRouting || typeof config.aiCircumstanceRouting !== 'object') {
          config.aiCircumstanceRouting = { ...DEFAULT_AI_CIRCUMSTANCE_ROUTING };
        }
        config.aiCircumstanceRouting.wordThreshold = threshold;
        saveConfig(config);
        await interaction.update(buildAiRoutingPanelPayload(config)).catch(() => {});
        return;
      }

      if (interaction.customId?.startsWith('serverinv_search_modal:')) {
        const panelId = interaction.customId.split(':')[1];
        const pending = pendingServerInventoryPanels?.get?.(panelId) || {
          ownerId: interaction.user.id,
          createdAt: Date.now(),
          page: 1,
          selectedSort: 'recently_joined',
          searchQuery: '',
        };

        const query = interaction.fields?.getTextInputValue?.('query')?.trim() || '';
        pending.searchQuery = query;
        pending.page = 1;
        pendingServerInventoryPanels?.set?.(panelId, pending);

        const payload = buildServerInventoryPanelPayload({
          client,
          panelId,
          page: 1,
          selectedSort: pending.selectedSort,
          searchQuery: query,
        });
        await interaction.update(payload).catch(() => {});
        return;
      }

      if (sayDraftSubsystem?.handleModalSubmit) {
        const sayModalHandled = await sayDraftSubsystem.handleModalSubmit(interaction);
        if (sayModalHandled) return;
      }
      return;
    }

    // Message context menu: right-click a message -> Apps -> "Translate-Message"
    if (typeof interaction.isMessageContextMenuCommand === 'function' && interaction.isMessageContextMenuCommand()) {
      if (interaction.commandName === 'Ask-Goose' && aiSlashCommand) {
        const creatorBypass = isCreatorBypassUser(interaction.user?.id, CREATOR_USER_ID);
        if (isGuildInteraction && isCommandDisabled(guildCfg, 'ai', { creatorBypass })) {
          await replyInteraction(interaction, { content: '`/ai` is disabled in this server.', ephemeral: true }).catch(() => {});
          return;
        }
        await aiSlashCommand.handleAskMessage(interaction);
        return;
      }
      if (interaction.commandName !== 'Translate-Message') return;

      const creatorBypass = isCreatorBypassUser(interaction.user?.id, CREATOR_USER_ID);
      if (isGuildInteraction && isCommandDisabled(guildCfg, 'translate', { creatorBypass })) {
        await replyInteraction(interaction, {
          content: '`/translate` is disabled in this server.',
          ephemeral: true,
        }).catch(() => {});
        return;
      }

      const target = interaction.targetMessage;
      let sourceText = String(target?.content || '').trim();
      if (!sourceText) {
        // Fall back to embed text (e.g. bot messages) when there is no plain content.
        sourceText = (target?.embeds || [])
          .map((e) => [e.title, e.description].filter(Boolean).join('\n'))
          .filter(Boolean)
          .join('\n')
          .trim();
      }
      if (!sourceText) {
        await replyInteraction(interaction, {
          content: 'That message has no text to translate.',
          ephemeral: true,
        }).catch(() => {});
        return;
      }

      // Translate into the clicker's Discord language (e.g. "id" -> Indonesian).
      let targetLanguage = 'English';
      try {
        const loc = interaction.locale || 'en-US';
        targetLanguage = new Intl.DisplayNames(['en'], { type: 'language' }).of(loc) || 'English';
      } catch {}

      // Ephemeral: only the person who clicked sees the result.
      await interaction.deferReply({ ephemeral: true }).catch(() => {});

      const resolvedGuildForMenu = isGuildInteraction
        ? (interaction.guild || (await client.guilds.fetch(interaction.guildId).catch(() => null)))
        : null;

      try {
        await handleTranslateCommand({
          message: {
            reference: null,
            referencedMessage: null,
            channel: interaction.channel,
            author: interaction.user,
            guild: resolvedGuildForMenu,
            guildId: interaction.guildId || null,
          },
          args: [targetLanguage, sourceText],
          prefix,
          callAiInference,
          replyCommand: (_fakeMsg, payload) => replyInteraction(interaction, payload, allowedMentionsSafe),
        });
      } catch (err) {
        console.error('Failed to run Translate-Message context menu');
        await interaction.editReply('Failed to translate that message.').catch(() => {});
      }
      return;
    }

    if (!interaction.isChatInputCommand()) return;

    try {
      const creatorBypass = isCreatorBypassUser(interaction.user?.id, CREATOR_USER_ID);
    if (isGuildInteraction && isCommandDisabled(guildCfg, interaction.commandName, { creatorBypass })) {
      await replyInteraction(interaction, {
        content: `\`/${interaction.commandName}\` is disabled in this server.`,
        ephemeral: true,
      }).catch(() => {});
      return;
    }

    // Rarely, Discord.js can deliver an interaction with guildId but interaction.guild is null.
    // Resolve it once so downstream handlers don't crash.
    const resolvedGuild = isGuildInteraction
      ? (interaction.guild || (await client.guilds.fetch(interaction.guildId).catch(() => null)))
      : null;
    const guildOnlyCommands = new Set([
      ...[...MODERATION_SLASH_COMMANDS].filter((name) => !ADMIN_SLASH_COMMAND_NAMES.has(name)),
      'setkey',
      'removekey',
      'keystatus',
      'ai-usage',
      'websearch',
      'summarize',
    ]);

    if (!isGuildInteraction && guildOnlyCommands.has(interaction.commandName)) {
      await replyInteraction(interaction, {
        content: 'this command can only be used in a server',
      }).catch(() => {});
      return;
    }

    if (interaction.commandName === 'ai' && aiSlashCommand) {
      await aiSlashCommand.handleSlash(interaction);
      return;
    }

    if (interaction.commandName === 'search' && searchCommand) {
      await searchCommand.handleSlash(interaction);
      return;
    }

    if (interaction.commandName === 'setkey') {
      const { handleSetKeySlash } = require('../commands/byokCommands');
      await handleSetKeySlash(interaction);
      return;
    }

    if (interaction.commandName === 'removekey') {
      const { handleRemoveKeySlash } = require('../commands/byokCommands');
      await handleRemoveKeySlash(interaction);
      return;
    }

    if (interaction.commandName === 'keystatus') {
      const { handleKeyStatusSlash } = require('../commands/byokCommands');
      await handleKeyStatusSlash(interaction);
      return;
    }

    if (interaction.commandName === 'ping') {
      const sent = await replyInteraction(interaction, { content: 'pinging', ephemeral: false, fetchReply: true });
      const apiLatency = sent.createdTimestamp - interaction.createdTimestamp;
      const wsLatency = Math.round(client.ws.ping);
      await interaction.editReply(`pong\napi ${apiLatency}ms\nws ${wsLatency}ms`);
      return;
    }

    if (interaction.commandName === 'presence') {
      const { handlePresenceSlash } = require('../commands/presenceCommand');
      await handlePresenceSlash(interaction, config, { replyInteraction });
      return;
    }

    if (interaction.commandName === 'creator') {
      if (!hasCreatorWhitelistAccess(config, interaction.user?.id)) {
        await replyInteraction(interaction, {
          content: 'Only creators and whitelisted users can see that list.',
          ephemeral: true,
        }).catch(() => {});
        return;
      }

      try {
        await dmHelp(interaction.user, prefix, { includeAll: true });
        await replyInteraction(interaction, { content: 'I sent you a DM with the full command list.', ephemeral: true });
      } catch {
        await replyInteraction(interaction, {
          content: 'I could not DM you. Please enable DMs from server members.',
          ephemeral: true,
        }).catch(() => {});
      }

      return;
    }

    if (interaction.commandName === 'help') {
      if (!interaction.guildId) {
        await replyInteraction(interaction, { embeds: buildHelpEmbeds(prefix) }).catch(() => {});
        return;
      }

      try {
        await dmHelp(interaction.user, prefix);
        await replyInteraction(interaction, { content: 'I sent you a DM with the commands list.', ephemeral: true });
      } catch {
        await replyInteraction(interaction, {
          content: 'I could not DM you. Please enable DMs from server members.',
          ephemeral: true,
        });
      }
      return;
    }

    if (interaction.commandName === 'guide') {
      const payload = buildGuidePagePayload({
        guildCfg: getGuildConfig(config, interaction.guildId),
        config,
        guildId: interaction.guildId,
        ownerId: interaction.user.id,
        page: 1,
      });
      const embedOnly = { embeds: [payload.embed] };
      try {
        await replyInteraction(interaction, {
          ...embedOnly,
          components: [{ type: 1, components: payload.buttons }],
        });
      } catch (err) {
        console.error(
          `[guide] button reply failed: ${err?.message || err} ${JSON.stringify(err?.rawError || {})}`,
        );
        try {
          await replyInteraction(interaction, embedOnly);
        } catch (fallbackErr) {
          console.error(
            `[guide] embed reply failed: ${fallbackErr?.message || fallbackErr} ${JSON.stringify(fallbackErr?.rawError || {})}`,
          );
          await interaction
            .followUp('I could not send the guide here. Check that I can send messages and embeds in this channel.')
            .catch(() => null);
        }
      }
      return;
    }

    if (interaction.commandName === 'version') {
      const content = buildVersionReply(interaction.user?.id);
      if (!content) {
        await replyInteraction(interaction, { content: 'slow down, try again in a few seconds', ephemeral: true });
        return;
      }
      await replyInteraction(interaction, { content, ephemeral: false });
      return;
    }

    const moderationSlashHandled = await handleModerationSlashCommand({
      interaction,
      resolvedGuild,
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
        allowedMentionsCommandReply: allowedMentionsSafe,
      },
    });
    if (moderationSlashHandled) return;

    if (interaction.commandName === 'websearch') {
      const creatorBypass = isCreatorBypassUser(interaction.user?.id, CREATOR_USER_ID);
      const isAdministrator = creatorBypass || !!interaction.memberPermissions?.has?.('Administrator');
      if (!isAdministrator) {
        await replyInteraction(interaction, {
          content: 'You need **Administrator** permission to change web search for this server.',
          ephemeral: true,
        });
        return;
      }

      const action = interaction.options.getString('action', true);
      if (action === 'status') {
        await replyInteraction(interaction, {
          content: `Automatic web search is currently **${guildCfg.webSearchEnabled !== false ? 'enabled' : 'disabled'}** for this server.`,
          ephemeral: true,
        });
        return;
      }

      guildCfg.webSearchEnabled = action === 'enable';
      saveConfig(config);
      await replyInteraction(interaction, {
        content: `Automatic web search is now **${guildCfg.webSearchEnabled ? 'enabled' : 'disabled'}** for this server.`,
        ephemeral: true,
      });
      return;
    }

    if (interaction.commandName === 'ai-limit' || interaction.commandName === 'ai-unlimited' || interaction.commandName === 'ai-usage') {
      const { handleAiLimitCommand, handleAiUnlimitedCommand, handleAiUsageCommand } = require('../commands/aiServerLimitCommands');
      const replies = {
        denied: () => replyInteraction(interaction, { content: pickRoast(), ephemeral: true }),
        invalid: (msg) => replyInteraction(interaction, { content: msg, ephemeral: true }),
        ok: (msg) => replyInteraction(interaction, { content: msg, ephemeral: true }),
      };
      const common = {
        interaction,
        aiLimits,
        hasCreatorWhitelistAccess,
        hasModPermission,
        replies,
      };
      if (interaction.commandName === 'ai-limit') {
        await handleAiLimitCommand(common);
      } else if (interaction.commandName === 'ai-unlimited') {
        await handleAiUnlimitedCommand(common);
      } else {
        await handleAiUsageCommand(common);
      }
      return;
    }

    if (interaction.commandName === 'blacklist') {
      if (!hasCreatorWhitelistAccess(config, interaction.user.id)) {
        await replyInteraction(interaction, {
          content: pickRoast(),
          ephemeral: true,
        });
        return;
      }

      const action = String(interaction.options.getString('action', true) || '').toLowerCase();
      const user = interaction.options.getUser('user', false);
      const userIdRaw = String(interaction.options.getString('userid', false) || '').trim();
      const targetId = user?.id || parseUserIdToken(userIdRaw) || '';
      const durationRaw = interaction.options.getString('duration', false);
      const reasonRaw = String(interaction.options.getString('reason', false) || '').trim();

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
        const expiry = (config.aiBlacklistExpiry && typeof config.aiBlacklistExpiry === 'object') ? config.aiBlacklistExpiry : {};
        const reasons = (config.aiBlacklistReasons && typeof config.aiBlacklistReasons === 'object') ? config.aiBlacklistReasons : {};
        const now = Date.now();
        const lines = list.length
          ? list.map((id, i) => {
              const expiryTs = Number(expiry[id] || 0);
              const expiryPart = expiryTs > 0
                ? (expiryTs > now ? `expires <t:${Math.floor(expiryTs / 1000)}:R>` : 'expired')
                : 'permanent';
              const reasonPart = reasons[id] ? ` | ${String(reasons[id]).slice(0, 80)}` : '';
              return `${i + 1}. <@${id}> (\`${id}\`) - ${expiryPart}${reasonPart}`;
            })
          : ['(empty)'];
        const chunks = chunkLines(lines, 3800);
        const maxPages = 10;
        const pages = chunks.slice(0, maxPages).map((chunk, i) => ({
          title: chunks.length > 1 ? `Bot blacklist (global) [${i + 1}/${chunks.length}]` : 'Bot blacklist (global)',
          description: chunk || '(empty)',
          color: 0x5865f2,
          footer: { text: `${list.length} user(s)${chunks.length > maxPages ? ` | showing first ${maxPages} pages` : ''}` },
        }));
        await replyInteraction(interaction, {
          embeds: [pages[0]],
          ephemeral: true,
          allowedMentions: allowedMentionsAiSafe(),
        });
        for (let i = 1; i < pages.length; i++) {
          await interaction.followUp({
            embeds: [pages[i]],
            ephemeral: true,
            allowedMentions: allowedMentionsAiSafe(),
          }).catch(() => {});
        }
        return;
      }

      if (action !== 'add' && action !== 'remove') {
        await replyInteraction(interaction, {
          content: 'invalid action use add/remove/list',
          ephemeral: true,
        });
        return;
      }

      if (!targetId) {
        await replyInteraction(interaction, {
          content: 'pick a target with the user option or a valid userid',
          ephemeral: true,
        });
        return;
      }

      const countTotal = () =>
        (Array.isArray(config.aiBlacklistUserIds) ? config.aiBlacklistUserIds.length : 0) +
        (Array.isArray(config.aiBlacklistedUsers) ? config.aiBlacklistedUsers.length : 0);

      const before = countTotal();
      for (const key of ['aiBlacklistExpiry', 'aiBlacklistReasons']) {
        if (!config[key] || typeof config[key] !== 'object' || Array.isArray(config[key])) {
          config[key] = {};
        }
      }
      const reason = reasonRaw || (action === 'add' ? 'no reason given' : 'removed from bot global blacklist');
      let durationLabel = 'permanent';
      let expiryMs = 0;

      if (action === 'add') {
        if (durationRaw) {
          const durationMs = typeof parseDurationToMs === 'function' ? parseDurationToMs(durationRaw) : null;
          if (!durationMs || durationMs <= 0) {
            await replyInteraction(interaction, {
              content: `invalid duration \`${durationRaw}\`, use e.g. \`30m\`, \`7d\`, \`1mo\`, \`1y\``,
              ephemeral: true,
            });
            return;
          }
          expiryMs = Date.now() + durationMs;
          durationLabel = typeof formatDuration === 'function' ? formatDuration(durationMs) : durationRaw;
        }

        const list = Array.isArray(config.aiBlacklistUserIds) ? config.aiBlacklistUserIds : [];
        if (!list.includes(targetId)) list.push(targetId);
        config.aiBlacklistUserIds = list;
        config.aiBlacklistReasons[targetId] = reason;
        if (expiryMs > 0) {
          config.aiBlacklistExpiry[targetId] = expiryMs;
        } else {
          delete config.aiBlacklistExpiry[targetId];
        }
        saveConfig(config);
        const targetUser = user || await client.users?.fetch?.(targetId).catch(() => null);
        await targetUser?.send?.(`You have been blacklisted from using this bot.\nReason: ${reason}`).catch(() => null);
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
      }

      const after = countTotal();
      const resultFields = [
        { name: 'User', value: `<@${targetId}> (\`${targetId}\`)`, inline: false },
        ...(action === 'add'
          ? [
              { name: 'Duration', value: durationLabel, inline: true },
              ...(expiryMs > 0 ? [{ name: 'Expires', value: `<t:${Math.floor(expiryMs / 1000)}:R>`, inline: true }] : []),
            ]
          : []),
        { name: 'Reason', value: toEmbedFieldValue(reason, { maxLength: 1024, fallback: '(none)' }), inline: false },
        { name: 'Blacklist size', value: `${before} -> ${after}`, inline: true },
      ];
      await replyInteraction(interaction, {
        embeds: [{
          title: action === 'add' ? 'User blacklisted' : 'User unblacklisted',
          description: action === 'add'
            ? 'This user can no longer use the bot anywhere.'
            : 'This user can use the bot again.',
          color: action === 'add' ? 0xed4245 : 0x57f287,
          fields: resultFields,
          timestamp: new Date().toISOString(),
        }],
        ephemeral: false,
        allowedMentions: allowedMentionsAiSafe(),

      });

      if (resolvedGuild || interaction.guild) {
        const embed = buildModLogEmbed({
          title: 'Bot blacklist updated',
          moderator: interaction.user,
          target: { id: targetId, tag: `id ${targetId}` },
          reason,
          extraFields: [
            { name: 'Before', value: String(before), inline: true },
            { name: 'After', value: String(after), inline: true },
          ],
          color: action === 'add' ? 0xed4245 : 0x57f287,
        });
        await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
      }
      return;
    }

    if (interaction.commandName === 'creatorwhitelist' || interaction.commandName === 'whitelist') {
      if (!hasCreatorWhitelistAccess(config, interaction.user.id)) {
        await replyInteraction(interaction, {
          content: pickRoast(),
          ephemeral: true,
        });
        return;
      }

      const action = String(interaction.options.getString('action', true) || '').toLowerCase();
      const user = interaction.options.getUser('user', false);
      const userIdRaw = String(interaction.options.getString('userid', false) || '').trim();
      const targetId = user?.id || parseUserIdToken(userIdRaw);
      const list = Array.isArray(config.creatorWhitelistUserIds) ? config.creatorWhitelistUserIds : [];

      if (action === 'list') {
        const lines = list.length
          ? list.map((id, i) => `${i + 1}. <@${id}> (\`${id}\`)`)
          : ['(empty)'];
        const chunks = chunkLines(lines, 1800);
        const firstHeader = chunks.length > 1
          ? `creator whitelist [1/${chunks.length}]:\n`
          : 'creator whitelist:\n';
        await replyInteraction(interaction, {
          content: neutralizeMentions(`${firstHeader}${chunks[0] || '(empty)'}`),
          ephemeral: true,
          allowedMentions: allowedMentionsAiSafe(),
        });
        const maxFollowUps = 10;
        for (let i = 1; i < Math.min(chunks.length, maxFollowUps); i++) {
          const header = `creator whitelist [${i + 1}/${chunks.length}]:\n`;
          await interaction.followUp({
            content: neutralizeMentions(`${header}${chunks[i]}`),
            ephemeral: true,
            allowedMentions: allowedMentionsAiSafe(),
          }).catch(() => {});
        }
        if (chunks.length > maxFollowUps) {
          await interaction.followUp({
            content: `(showing first ${maxFollowUps} of ${chunks.length} pages, truncated)`,
            ephemeral: true,
            allowedMentions: allowedMentionsAiSafe(),
          }).catch(() => {});
        }
        return;
      }

      if (action !== 'add' && action !== 'remove') {
        await replyInteraction(interaction, {
          content: 'invalid action use add/remove/list',
          ephemeral: true,
        });
        return;
      }

      if (!targetId) {
        await replyInteraction(interaction, {
          content: 'provide a user or userid',
          ephemeral: true,
        });
        return;
      }

      if (targetId === CREATOR_USER_ID) {
        await replyInteraction(interaction, {
          content: 'creator already has access',
          ephemeral: true,
        });
        return;
      }

      const before = list.length;
      if (action === 'add') {
        if (!list.includes(targetId)) list.push(targetId);
        config.creatorWhitelistUserIds = list;
        saveConfig(config);
        await replyInteraction(interaction, {
          content: `creator-whitelisted user id ${targetId}`,
          ephemeral: false,
          allowedMentions: allowedMentionsAiSafe(),
        });
      } else {
        config.creatorWhitelistUserIds = list.filter((id) => id !== targetId);
        saveConfig(config);
        await replyInteraction(interaction, {
          content: `removed user id ${targetId} from creator whitelist`,
          ephemeral: false,
          allowedMentions: allowedMentionsAiSafe(),
        });
      }

      const after = Array.isArray(config.creatorWhitelistUserIds) ? config.creatorWhitelistUserIds.length : before;
      const embed = buildModLogEmbed({
        title: 'Creator whitelist updated',
        moderator: interaction.user,
        target: { id: targetId, tag: `id ${targetId}` },
        reason: `${action} creator whitelist`,
        extraFields: [
          { name: 'Before', value: String(before), inline: true },
          { name: 'After', value: String(after), inline: true },
        ],
        color: action === 'add' ? 0x57f287 : 0xed4245,
      });
      await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
      return;
    }

    if (interaction.commandName === 'graph') {
      if (!hasCreatorWhitelistAccess(config, interaction.user.id)) {
        await replyInteraction(interaction, {
          content: pickRoast(),
          ephemeral: true,
        });
        return;
      }

      const { handleGraphSlash } = require('../commands/graphCommand');
      await handleGraphSlash({ interaction });
      return;
    }

    if (interaction.commandName === 'ocrtemperature') {
      if (!hasCreatorWhitelistAccess(config, interaction.user.id)) {
        await replyInteraction(interaction, {
          content: pickRoast(),
          ephemeral: true,
        });
        return;
      }

      const action = String(interaction.options.getString('action', true) || '').toLowerCase();
      const current = clampOcrTemperature(config?.ocrTemperature);

      if (action === 'show') {
        await replyInteraction(interaction, {
          content: `global ocr temperature is \`${current.toFixed(2)}\``,
          ephemeral: true,
        });
        return;
      }

      if (action !== 'set' && action !== 'reset') {
        await replyInteraction(interaction, {
          content: 'invalid action use set/show/reset',
          ephemeral: true,
        });
        return;
      }

      let next = current;
      if (action === 'reset') {
        next = 0.1;
      } else {
        const rawValue = interaction.options.getNumber('value', false);
        if (!Number.isFinite(rawValue)) {
          await replyInteraction(interaction, {
            content: 'provide a numeric value between 0.00 and 2.00',
            ephemeral: true,
          });
          return;
        }
        next = clampOcrTemperature(rawValue);
      }

      config.ocrTemperature = next;
      saveConfig(config);

      await replyInteraction(interaction, {
        content: `global ocr temperature set to \`${next.toFixed(2)}\`${action === 'reset' ? ' (default)' : ''}`,
        ephemeral: false,
      });

      const embed = buildModLogEmbed({
        title: 'Global OCR temperature updated',
        moderator: interaction.user,
        target: null,
        reason: `${action} ocr temperature`,
        extraFields: [
          { name: 'Before', value: current.toFixed(2), inline: true },
          { name: 'After', value: next.toFixed(2), inline: true },
          { name: 'Scope', value: 'Global', inline: true },
        ],
        color: 0x5865f2,
      });
      await sendLogEmbed({ guild: resolvedGuild || interaction.guild, config, getGuildConfig, client }, embed);
      return;
    }

    if (interaction.commandName === 'say') {
      const creatorBypass = isCreatorBypassUser(interaction.user?.id, CREATOR_USER_ID);
      if (!creatorBypass && !hasModPermission(interaction.memberPermissions || interaction.member)) {
        await replyInteraction(interaction, {
          content: 'You need **Manage Messages** (or similar moderator permissions) to use this command.',
          ephemeral: true,
        });
        return;
      }

      if (!hasUserAgreedTerms(config, interaction.user?.id)) {
        const termsPayload = buildTermsAgreementPayload(interaction.user?.id);
        await replyInteraction(interaction, {
          ...termsPayload,
          ephemeral: true,
        });
        return;
      }

      const text = interaction.options.getString('text', true);
      const replyTo = interaction.options.getString('reply_to', false);

      await interaction.deferReply({ ephemeral: true });

      const channel = interaction.channel;
      if (!channel || !channel.isTextBased()) {
        await interaction.editReply('This command can only be used in a text channel.').catch(() => {});
        return;
      }

      try {
        const res = await sendWithMentionReview({
          guild: resolvedGuild,
          requestedBy: interaction.user,
          channel,
          replyToMessageId: replyTo || null,
          content: text,
          source: 'say',
          allowedMentions: allowedMentionsSafe(),
        });

        if (res.reviewed && !res.sent) {
          if (res.error) {
            await interaction.editReply(`Blocked: ${res.error}`).catch(() => {});
          } else {
            await interaction.editReply('Sent for review in the log channel.').catch(() => {});
          }
        } else {
          await interaction.editReply('Sent.').catch(() => {});
        }

        const embed = buildModLogEmbed({
          title: 'Say command used',
          moderator: interaction.user,
          target: null,
          reason: 'N/A',
          extraFields: [
            { name: 'Channel', value: `<#${interaction.channelId}> (\`${interaction.channelId}\`)`, inline: false },
            ...(replyTo ? [{ name: 'Reply to', value: `\`${replyTo}\``, inline: false }] : []),
            { name: 'Reviewed', value: String(!!res.reviewed), inline: true },
          ],
          color: 0x57f287,
        });
        await sendLogEmbed({
          guild: resolvedGuild || interaction.guild,
          config,
          getGuildConfig,
          client,
          globalComponents: buildUserIdRevealComponents(interaction.user?.id),
        }, embed);
      } catch (err) {
        console.error('Failed to run /say');
        await interaction.editReply('Failed to send the message. Check bot permissions.').catch(() => {});
      }

      return;
    }

    // Slash command: /translate
    if (interaction.commandName === 'translate') {
      const text = interaction.options.getString('text') || '';
      const targetLanguage = interaction.options.getString('target_language') || 'English';
      const includeNotes = typeof interaction.options.getBoolean === 'function'
        ? interaction.options.getBoolean('notes') === true
        : false;

      await interaction.deferReply().catch(() => {});

      const replyAdapter = async (_fakeMsg, payload) => {
        return replyInteraction(interaction, payload, allowedMentionsSafe);
      };

      const fakeMessage = {
        reference: null,
        referencedMessage: null,
        channel: interaction.channel,
        author: interaction.user,
        guild: resolvedGuild || interaction.guild,
        guildId: interaction.guildId || null,
      };

      await handleTranslateCommand({
        message: fakeMessage,
        args: [targetLanguage, text],
        prefix: 's.',
        config,
        includeNotes,
        callAiInference,
        replyCommand: replyAdapter,
      });
      return;
    }

    if (interaction.commandName === 'summarize') {
      const limit = interaction.options.getInteger('limit') || 200;

      await interaction.deferReply({ ephemeral: true });

      const res = await executeSummarize({
        user: interaction.user,
        channel: interaction.channel,
        config,
        hasCreatorWhitelistAccess,
        limit,
        callAiInference,
      });

      if (!res.ok) {
        if (res.onCooldown) {
          const remainingHours = (res.remainingMs / (1000 * 60 * 60)).toFixed(1);
          await interaction.editReply(`Summarize is on cooldown for you. Please wait ${remainingHours} hour(s) before using it again.`);
        } else {
          await interaction.editReply(res.error || 'Failed to summarize channel.');
        }
        return;
      }

      if (res.sentToDm) {
        await interaction.editReply('I sent you a DM with the channel summary.');
      } else {
        await interaction.editReply('I could not DM you. Please enable DMs from server members to receive the summary.');
      }
      return;
    }

    if (interaction.commandName === 'stats') {
      const mem = process.memoryUsage();
      const cpu = process.cpuUsage();
      const uptimeSec = Math.floor(process.uptime());
      const cpuStats = getCpuUsagePercent(cpu, uptimeSec);
      const wsLatency = Math.round(client.ws.ping);
      const guildCount = client.guilds.cache.size;

      const fmtMb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
      const fmtUptime = (s) => {
        const d = Math.floor(s / 86400);
        const h = Math.floor((s % 86400) / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = s % 60;
        const parts = [];
        if (d) parts.push(`${d}d`);
        if (h) parts.push(`${h}h`);
        if (m) parts.push(`${m}m`);
        parts.push(`${sec}s`);
        return parts.join(' ');
      };

      const lines = [
        `**Bot Stats**`,
        `**RAM (heap):** ${fmtMb(mem.heapUsed)} / ${fmtMb(mem.heapTotal)}`,
        `**RAM (rss):** ${fmtMb(mem.rss)}`,
        `**CPU (user):** ${cpuStats.userPercent}`,
        `**CPU (sys):** ${cpuStats.systemPercent}`,
        `**WS Latency:** ${wsLatency >= 0 ? `${wsLatency}ms` : 'N/A'}`,
        `**Uptime:** ${fmtUptime(uptimeSec)}`,
        `**Servers:** ${guildCount}`,
      ];

      await replyInteraction(interaction, {
        content: lines.join('\n'),
        ephemeral: false,
      }).catch(() => {});
      return;
    }

    if (!interaction.replied && !interaction.deferred) {
      console.error(`[slash command unhandled] /${interaction.commandName} has no handler`);
      await replyInteraction(interaction, {
        content: `I do not know how to handle \`/${interaction.commandName}\` yet.`,
        ephemeral: true,
      }).catch(() => {});
    }
    } catch (err) {
      console.error('[slash command] execution failed');
      if (typeof logCommandErrorToGlobalLog === 'function') {
        await logCommandErrorToGlobalLog({
          client,
          config,
          command: `/${interaction.commandName}`,
          error: err,
        });
      }
      if (!interaction.replied && !interaction.deferred) {
        await replyInteraction(interaction, {
          content: 'An error occurred while running this command.',
          ephemeral: true,
        }).catch(() => {});
      } else {
        await interaction.editReply('An error occurred while running this command.').catch(() => {});
      }
    }
  };
}

module.exports = {
  createInteractionCreateHandler,
};
