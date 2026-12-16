const test = require('node:test');
const assert = require('node:assert/strict');

const {
  resolveGlobalLogChannelId,
  logCommandErrorToGlobalLog,
} = require('../src/services/logService');
const { createMessageCreateHandler } = require('../src/discord/messageCreateHandler');
const { createInteractionCreateHandler } = require('../src/discord/interactionCreateHandler');

function buildMessageDeps(overrides = {}) {
  return {
    client: {
      user: { id: 'bot1' },
      ws: { ping: 10 },
      channels: { fetch: async () => null },
      guilds: { cache: new Map(), fetch: async () => null },
    },
    trackBotMessage: () => {},
    getGuildConfig: () => ({ prefix: 's.' }),
    config: {},
    DEFAULT_PREFIX: 's.',
    EXEMPT_USER_ID: 'x',
    buildModLogEmbed: () => ({}),
    toEmbedFieldValue: (v) => String(v || ''),
    sendLogEmbed: async () => {},
    getExactQuickReply: () => '',
    safeReplyTracked: async () => null,
    allowedMentionsSafe: () => ({ parse: [] }),
    handleAiMessageTriggers: async () => ({ stopProcessing: false }),
    runAiChat: async () => {},
    replyTargetTracker: {},
    fetchReferenceMessage: async () => null,
    detectDangerousMentions: () => ({ dangerous: false }),
    hasMediaAttachment: () => false,
    getRandomTriggerProbabilityForGuild: () => 0,
    isLikelyModerationCommandText: () => false,
    handleModerationPrefixCommand: async () => false,
    isUserAiBlacklisted: () => false,
    aiRateLimitBuckets: new Map(),
    addToUserBucket: () => ({ ok: true }),
    hasModPermission: () => false,
    AI_RATE_LIMIT_PER_MINUTE: 20,
    AI_RATE_LIMIT_PING_ONLY_PER_MINUTE: 5,
    handleGroqQueueDebugCommand: async () => {},
    hasCreatorWhitelistAccess: () => false,
    pickRoast: () => 'no',
    safeReply: async () => null,
    parseUserIdToken: () => '',
    allowedMentionsAiSafe: () => ({ parse: [] }),
    neutralizeMentions: (v) => v,
    saveConfig: () => {},
    dmHelp: async () => {},
    buildHelpText: () => 'help',
    buildHelpEmbeds: () => [{ title: 'help' }],
    CREATOR_USER_ID: 'creator',
    resolveInferenceProviders: () => ['groq', 'huggingface'],
    applyPrimeProviders: () => ({ providers: ['groq', 'huggingface'] }),
    maskApiKey: () => '***',
    ensureGroqUsageRecord: () => {},
    groqRestrictedCreatorNotified: new Set(),
    parseListIndex: () => 0,
    dropGroqManagedKey: () => ({ remaining: 0 }),
    chunkLines: () => ['a'],
    clearGroqKeyRateLimitIfExpired: () => {},
    ...overrides,
  };
}

function buildInteractionDeps(overrides = {}) {
  return {
    pendingApiListPanels: new Map(),
    API_LIST_PANEL_TTL_MS: 30_000,
    buildModelListPagePayload: () => ({}),
    buildApiListPagePayload: () => ({}),
    mentionReviewSubsystem: {
      handleButtonInteraction: async () => false,
    },
    sayDraftSubsystem: {
      handleButtonInteraction: async () => false,
      handleModalSubmit: async () => false,
    },
    getGuildConfig: () => ({ prefix: 's.' }),
    config: {},
    DEFAULT_PREFIX: 's.',
    MODERATION_SLASH_COMMANDS: ['setprefix'],
    client: { guilds: { fetch: async () => ({ id: 'g1' }), cache: new Map() }, ws: { ping: 10 } },
    buildHelpText: () => 'help',
    buildHelpEmbeds: () => [{ title: 'help' }],
    dmHelp: async () => {},
    handleModerationSlashCommand: async () => false,
    hasBanPermission: () => true,
    hasModPermission: () => true,
    parseDurationToMs: () => null,
    parseDurationToSeconds: () => null,
    normalizeBanDeleteSeconds: () => null,
    formatDuration: () => '1h',
    getRandomTriggerPercentForGuild: () => 5,
    clampRandomTriggerPercent: (n) => n,
    formatPercent: (n) => String(n),
    EXEMPT_USER_ID: 'x',
    saveConfig: () => {},
    buildModLogEmbed: () => ({}),
    sendLogEmbed: async () => {},
    PermissionsBitField: { Flags: {} },
    hasCreatorWhitelistAccess: () => false,
    pickRoast: () => 'no',
    neutralizeMentions: (v) => v,
    allowedMentionsAiSafe: () => ({ parse: [] }),
    parseUserIdToken: (v) => v,
    CREATOR_USER_ID: 'creator',
    sendWithMentionReview: async () => ({ reviewed: false, sent: true }),
    allowedMentionsSafe: () => ({ parse: [] }),
    toEmbedFieldValue: (v) => String(v || ''),
    isUserAiBlacklisted: () => false,
    ...overrides,
  };
}

test('resolveGlobalLogChannelId resolves error category correctly', () => {
  const config = {
    globalErrorLogChannelId: '111111111111111111',
    globalLogChannelId: '222222222222222222',
  };

  assert.equal(resolveGlobalLogChannelId(config, 'error'), '111111111111111111');
  assert.equal(resolveGlobalLogChannelId(config, 'errors'), '111111111111111111');
  assert.equal(resolveGlobalLogChannelId({ globalLogChannelId: '222222222222222222' }, 'error'), '222222222222222222');
});

test('logCommandErrorToGlobalLog sends error without any user info', async () => {
  let sentPayload = null;
  const mockChannel = {
    isTextBased: () => true,
    send: async (payload) => {
      sentPayload = payload;
      return payload;
    },
    permissionsFor: () => ({
      has: (flag) => flag === 'EmbedLinks' || flag === 'SendMessages',
    }),
  };

  const mockClient = {
    user: { id: 'bot123' },
    channels: {
      fetch: async (id) => (id === 'log_channel_id' ? mockChannel : null),
    },
  };

  const config = { globalErrorLogChannelId: 'log_channel_id' };
  const testError = new TypeError('user.send is not a function');

  await logCommandErrorToGlobalLog({
    client: mockClient,
    config,
    command: 's.servers',
    error: testError,
  });

  assert.ok(sentPayload);
  assert.ok(sentPayload.embeds && sentPayload.embeds.length > 0);
  const embed = sentPayload.embeds[0].data || sentPayload.embeds[0];

  assert.equal(embed.title, 'Command Execution Error');
  const commandField = embed.fields.find((f) => f.name === 'Command');
  const errorField = embed.fields.find((f) => f.name === 'Error');
  assert.ok(commandField);
  assert.equal(commandField.value, '`s.servers`');
  assert.ok(errorField);
  assert.match(errorField.value, /TypeError/);
  assert.doesNotMatch(errorField.value, /user\.send/);

  // Strictly verify no user information fields exist
  const fields = embed.fields || [];
  const fieldNames = fields.map((f) => f.name.toLowerCase());
  assert.equal(fieldNames.includes('user'), false);
  assert.equal(fieldNames.includes('author'), false);
  assert.equal(fieldNames.includes('moderator'), false);
  assert.equal(fieldNames.includes('target'), false);
});

test('setglog error configures global error log channel', async () => {
  const config = {
    globalErrorLogChannelId: null,
    creatorWhitelistUserIds: ['creator1'],
  };
  let replyContent = '';

  const handler = createMessageCreateHandler(buildMessageDeps({
    config,
    client: {
      channels: {
        fetch: async (id) => ({ id, isTextBased: () => true, guildId: 'g1' }),
      },
    },
    hasCreatorWhitelistAccess: () => true,
    safeReply: async (_msg, payload) => {
      replyContent = payload.content;
      return payload;
    },
    CREATOR_USER_ID: 'creator1',
  }));

  const message = {
    author: { id: 'creator1' },
    content: 's.setglog error 123456789012345678',
    channel: { id: 'c1' },
    guild: { id: 'g1' },
  };

  await handler(message);

  assert.match(replyContent, /global error log set to <#123456789012345678>/);
  assert.equal(config.globalErrorLogChannelId, '123456789012345678');
});

test('messageCreateHandler catches command error and logs to global log', async () => {
  let loggedError = null;
  let replyContent = '';

  let callCount = 0;
  const handler = createMessageCreateHandler(buildMessageDeps({
    config: { creatorWhitelistUserIds: ['user1'] },
    hasCreatorWhitelistAccess: () => true,
    safeReply: async (_msg, payload) => {
      callCount++;
      if (callCount === 1) {
        throw new Error('Test command failure');
      }
      replyContent = payload.content;
      return payload;
    },
    CREATOR_USER_ID: 'user1',
    logCommandErrorToGlobalLog: async (args) => {
      loggedError = args;
    },
  }));

  const message = {
    author: { id: 'user1' },
    content: 's.servers',
    channel: { id: 'c1' },
    guild: { id: 'g1' },
  };

  await handler(message);

  assert.match(replyContent, /an error occurred while running this command/i);
  assert.ok(loggedError);
  assert.equal(loggedError.command, 's.servers');
  assert.match(loggedError.error.message, /Test command failure/);
});

test('interactionCreateHandler catches slash command error and logs to global log', async () => {
  let loggedError = null;
  let replyContent = '';

  const handler = createInteractionCreateHandler(buildInteractionDeps({
    config: { creatorWhitelistUserIds: ['user1'] },
    client: {
      ws: { ping: 20 },
      guilds: {
        fetch: async () => ({ id: 'g1' }),
        cache: {
          get size() {
            throw new Error('Stats computation error');
          },
        },
      },
    },
    hasCreatorWhitelistAccess: () => true,
    CREATOR_USER_ID: 'user1',
    logCommandErrorToGlobalLog: async (args) => {
      loggedError = args;
    },
  }));

  const interaction = {
    isChatInputCommand: () => true,
    isButton: () => false,
    isStringSelectMenu: () => false,
    isModalSubmit: () => false,
    commandName: 'stats',
    user: { id: 'user1' },
    guildId: 'g1',
    guild: { id: 'g1' },
    reply: async (payload) => {
      replyContent = payload.content;
      return payload;
    },
  };

  await handler(interaction);

  assert.match(replyContent, /An error occurred while running this command/i);
  assert.ok(loggedError);
  assert.equal(loggedError.command, '/stats');
  assert.match(loggedError.error.message, /Stats computation error/);
});

test('isUserAiBlacklisted supports multiple calling signatures and checks expiration', () => {
  const { _private } = require('../src/bot');
  const isUserAiBlacklisted = _private.isUserAiBlacklisted;

  const now = Date.now();
  const config = {
    aiBlacklistUserIds: ['user_active', 'user_expired'],
    aiBlacklistExpiry: {
      user_active: now + 60000,
      user_expired: now - 1000,
    },
  };
  const guildCfg = {
    aiBlacklistUserIds: ['guild_banned_user'],
  };

  // Calling signature: (config, guildCfg, userId)
  assert.equal(isUserAiBlacklisted(config, guildCfg, 'user_active'), true);
  assert.equal(isUserAiBlacklisted(config, guildCfg, 'user_expired'), false);
  assert.equal(isUserAiBlacklisted(config, guildCfg, 'guild_banned_user'), true);
  assert.equal(isUserAiBlacklisted(config, guildCfg, 'random_user'), false);

  // Calling signature: (userId, config)
  assert.equal(isUserAiBlacklisted('user_active', config), true);
  assert.equal(isUserAiBlacklisted('user_expired', config), false);
  assert.equal(isUserAiBlacklisted('random_user', config), false);
});
