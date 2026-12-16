const test = require('node:test');
const assert = require('node:assert/strict');
const { _private: { isUserAiBlacklisted } } = require('../src/bot');
const configService = require('../src/services/configService');
const { createMessageCreateHandler } = require('../src/discord/messageCreateHandler');
const { createInteractionCreateHandler } = require('../src/discord/interactionCreateHandler');

function buildMessageDeps(overrides = {}) {
  return {
    client: {
      user: { id: 'bot1' },
      users: { fetch: async () => null },
      ws: { ping: 10 },
      channels: { fetch: async () => null },
      guilds: { cache: new Map(), fetch: async () => null },
    },
    trackBotMessage: () => {},
    getGuildConfig: () => ({ prefix: 's.' }),
    config: {},
    DEFAULT_PREFIX: 's.',
    EXEMPT_USER_ID: 'exempt_user',
    buildModLogEmbed: () => ({}),
    toEmbedFieldValue: (v) => String(v || ''),
    sendLogEmbed: async () => {},
    getExactQuickReply: () => '',
    safeReplyTracked: async () => null,
    allowedMentionsSafe: () => ({}),
    handleAiMessageTriggers: async () => ({ stopProcessing: false }),
    runAiChat: async () => {},
    replyTargetTracker: {},
    fetchReferenceMessage: async () => null,
    detectDangerousMentions: () => ({ dangerous: false }),
    hasMediaAttachment: () => false,
    getRandomTriggerProbabilityForGuild: () => 0,
    isLikelyModerationCommandText: () => false,
    isUserAiBlacklisted,
    aiRateLimitBuckets: new Map(),
    addToUserBucket: () => ({ ok: true }),
    hasModPermission: () => true,
    AI_RATE_LIMIT_PER_MINUTE: 20,
    AI_RATE_LIMIT_PING_ONLY_PER_MINUTE: 5,
    handleGroqQueueDebugCommand: async () => {},
    hasCreatorWhitelistAccess: () => true,
    pickRoast: () => 'no',
    safeReply: async () => null,
    allowedMentionsAiSafe: () => ({}),
    neutralizeMentions: (v) => v,
    saveConfig: () => {},
    dmHelp: async () => {},
    buildHelpText: () => 'help',
    buildHelpEmbeds: () => [{ title: 'help' }],
    parseUserIdToken: (token) => {
      const match = String(token || '').match(/^<@!?(\d+)>$/);
      if (match) return match[1];
      if (/^\d+$/.test(token)) return token;
      return null;
    },
    chunkLines: (lines) => [lines.join('\n')],
    formatDuration: () => 'permanent',
    parseDurationToMs: () => null,
    ...overrides,
  };
}

function buildInteractionDeps(overrides = {}) {
  return {
    pendingApiListPanels: new Map(),
    API_LIST_PANEL_TTL_MS: 30_000,
    buildModelListPagePayload: () => ({}),
    buildApiListPagePayload: () => ({}),
    mentionReviewSubsystem: { handleButtonInteraction: async () => false },
    sayDraftSubsystem: { handleButtonInteraction: async () => false, handleModalSubmit: async () => false },
    getGuildConfig: () => ({ prefix: 's.' }),
    config: {},
    DEFAULT_PREFIX: 's.',
    MODERATION_SLASH_COMMANDS: [],
    client: { guilds: { fetch: async () => null }, ws: { ping: 10 } },
    buildHelpText: () => 'help',
    buildHelpEmbeds: () => [{ title: 'help' }],
    dmHelp: async () => {},
    handleModerationSlashCommand: async () => false,
    hasBanPermission: () => true,
    hasModPermission: () => true,
    parseDurationToMs: () => null,
    parseDurationToSeconds: () => null,
    normalizeBanDeleteSeconds: () => null,
    formatDuration: () => 'permanent',
    getRandomTriggerPercentForGuild: () => 5,
    clampRandomTriggerPercent: (n) => n,
    formatPercent: (n) => String(n),
    EXEMPT_USER_ID: 'exempt_user',
    saveConfig: () => {},
    buildModLogEmbed: () => ({}),
    sendLogEmbed: async () => {},
    PermissionsBitField: { Flags: {} },
    hasCreatorWhitelistAccess: () => true,
    pickRoast: () => 'no',
    neutralizeMentions: (v) => v,
    allowedMentionsAiSafe: () => ({}),
    parseUserIdToken: (token) => {
      const match = String(token || '').match(/^<@!?(\d+)>$/);
      if (match) return match[1];
      if (/^\d+$/.test(token)) return token;
      return null;
    },
    CREATOR_USER_ID: 'creator',
    sendWithMentionReview: async () => ({ reviewed: false, sent: true }),
    allowedMentionsSafe: () => ({}),
    toEmbedFieldValue: (v) => String(v || ''),
    isUserAiBlacklisted,
    chunkLines: (lines) => [lines.join('\n')],
    ...overrides,
  };
}

test('normalizeBlacklistConfig migrates legacy string array, objects, and numbers into aiBlacklistUserIds', () => {
  if (typeof configService.normalizeBlacklistConfig !== 'function') {
    assert.fail('normalizeBlacklistConfig is not implemented yet in configService');
  }

  const rawConfig = {
    aiBlacklistedUsers: [
      '100000000000000001',
      { id: '100000000000000002', reason: 'legacy rule' },
      { userId: '100000000000000003' },
      '100000000000000004',
      9007199254740990,
      '100000000000000001', // duplicate
    ],
    aiBlacklistUserIds: ['100000000000000005', '100000000000000006'],
    aiBlacklistReasons: { '100000000000000005': 'active reason' },
  };

  const normalized = configService.normalizeBlacklistConfig(rawConfig);

  assert.ok(Array.isArray(normalized.aiBlacklistUserIds));
  assert.equal(normalized.aiBlacklistedUsers, undefined);
  assert.ok(normalized.aiBlacklistUserIds.includes('100000000000000001'));
  assert.ok(normalized.aiBlacklistUserIds.includes('100000000000000002'));
  assert.ok(normalized.aiBlacklistUserIds.includes('100000000000000003'));
  assert.ok(normalized.aiBlacklistUserIds.includes('100000000000000004'));
  assert.ok(normalized.aiBlacklistUserIds.includes('100000000000000005'));
  assert.ok(normalized.aiBlacklistUserIds.includes('100000000000000006'));
  assert.ok(normalized.aiBlacklistUserIds.includes('9007199254740990'));
  assert.equal(normalized.aiBlacklistUserIds.every((id) => typeof id === 'string'), true);
  assert.equal(normalized.aiBlacklistReasons['100000000000000002'], 'legacy rule');
  assert.equal(normalized.aiBlacklistReasons['100000000000000005'], 'active reason');
});

test('normalizeBlacklistConfig handles null, empty, and malformed inputs gracefully', () => {
  if (typeof configService.normalizeBlacklistConfig !== 'function') {
    assert.fail('normalizeBlacklistConfig is not implemented yet in configService');
  }

  const cases = [null, undefined, {}, { aiBlacklistUserIds: null, aiBlacklistedUsers: null }];
  for (const c of cases) {
    const result = configService.normalizeBlacklistConfig(c);
    assert.ok(result && typeof result === 'object');
    assert.ok(Array.isArray(result.aiBlacklistUserIds));
    assert.equal(result.aiBlacklistedUsers, undefined);
  }
});

test('isUserAiBlacklisted evaluates true for legacy string, object, and numerical entries', () => {
  const targetStr = '200000000000000001';
  const targetObjId = '200000000000000002';
  const targetObjUserId = '200000000000000003';
  const targetNumStr = '9007199254740990';
  const targetNum = 9007199254740990;

  const config = {
    aiBlacklistUserIds: ['999999999999999999'],
    aiBlacklistedUsers: [
      targetStr,
      { id: targetObjId, reason: 'test' },
      { userId: targetObjUserId },
      targetNum,
    ],
  };

  assert.equal(isUserAiBlacklisted(config, {}, targetStr), true);
  assert.equal(isUserAiBlacklisted(config, {}, targetObjId), true);
  assert.equal(isUserAiBlacklisted(config, {}, targetObjUserId), true);
  assert.equal(isUserAiBlacklisted(config, {}, targetNumStr), true);
  assert.equal(isUserAiBlacklisted(config, {}, '9007199254740991'), false, 'Adjacent safe integer must not collide');
  assert.equal(isUserAiBlacklisted(config, {}, 'non_existent_id'), false);
});

test('isUserAiBlacklisted evaluates true for guild-level legacy blacklist entries', () => {
  const targetGuildId = '300000000000000001';
  const globalConfig = { aiBlacklistUserIds: [] };
  const guildConfig = {
    aiBlacklistUserIds: [],
    aiBlacklistedUsers: [targetGuildId],
  };

  assert.equal(isUserAiBlacklisted(globalConfig, guildConfig, targetGuildId), true);
  assert.equal(isUserAiBlacklisted(globalConfig, guildConfig, 'other_user'), false);
});

test('isUserAiBlacklisted respects expiry timestamp for legacy entries', () => {
  const activeTarget = '400000000000000001';
  const expiredTarget = '400000000000000002';
  const now = Date.now();

  const config = {
    aiBlacklistedUsers: [activeTarget, expiredTarget],
    aiBlacklistExpiry: {
      [activeTarget]: now + 60000,
      [expiredTarget]: now - 1000,
    },
  };

  assert.equal(isUserAiBlacklisted(config, {}, activeTarget), true);
  assert.equal(isUserAiBlacklisted(config, {}, expiredTarget), false);
});

test('prefix s.unblacklist removes user from current string array and clears reason/expiry', async () => {
  const targetId = '500000000000000001';
  const bystanderId = '500000000000000002';
  let repliedContent = '';

  const config = {
    aiBlacklistUserIds: [targetId, bystanderId],
    aiBlacklistReasons: { [targetId]: 'bad behavior', [bystanderId]: 'keep me' },
    aiBlacklistExpiry: { [targetId]: Date.now() + 50000, [bystanderId]: Date.now() + 60000 },
  };

  const handler = createMessageCreateHandler(buildMessageDeps({
    config,
    safeReply: async (_msg, payload) => {
      repliedContent = payload.content;
      return payload;
    },
  }));

  assert.equal(isUserAiBlacklisted(config, {}, targetId), true);

  await handler({
    author: { bot: false, id: 'creator_1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: `s.unblacklist <@${targetId}>`,
  });

  assert.match(repliedContent, /unblacklisted/i);
  assert.ok(!config.aiBlacklistUserIds.includes(targetId));
  assert.ok(config.aiBlacklistUserIds.includes(bystanderId));
  assert.equal(config.aiBlacklistReasons[targetId], undefined);
  assert.equal(config.aiBlacklistExpiry[targetId], undefined);
  assert.equal(config.aiBlacklistReasons[bystanderId], 'keep me');
  assert.equal(isUserAiBlacklisted(config, {}, targetId), false);
});

test('prefix s.unblacklist detects and removes user from legacy array aiBlacklistedUsers', async () => {
  const targetId = '600000000000000001';
  let repliedContent = '';

  const config = {
    aiBlacklistUserIds: [],
    aiBlacklistedUsers: [targetId, '600000000000000002'],
    aiBlacklistReasons: { [targetId]: 'legacy reason' },
    aiBlacklistExpiry: { [targetId]: Date.now() + 100000 },
  };

  const handler = createMessageCreateHandler(buildMessageDeps({
    config,
    safeReply: async (_msg, payload) => {
      repliedContent = payload.content;
      return payload;
    },
  }));

  assert.equal(isUserAiBlacklisted(config, {}, targetId), true);

  await handler({
    author: { bot: false, id: 'creator_1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: `s.unblacklist ${targetId}`,
  });

  assert.match(repliedContent, /unblacklisted/i);
  assert.ok(!config.aiBlacklistedUsers.includes(targetId));
  assert.equal(config.aiBlacklistReasons[targetId], undefined);
  assert.equal(config.aiBlacklistExpiry[targetId], undefined);
  assert.equal(isUserAiBlacklisted(config, {}, targetId), false);
});

test('prefix s.unblacklist detects and removes legacy object entries and numbers', async () => {
  const objTargetId = '700000000000000001';
  const numTargetStr = '9007199254740990';
  const numTarget = 9007199254740990;

  const config = {
    aiBlacklistUserIds: [numTarget],
    aiBlacklistedUsers: [{ id: objTargetId, reason: 'old ban' }],
    aiBlacklistReasons: { [objTargetId]: 'old ban' },
  };

  const handler = createMessageCreateHandler(buildMessageDeps({ config }));

  await handler({
    author: { bot: false, id: 'creator_1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: `s.unbl ${objTargetId}`,
  });

  await handler({
    author: { bot: false, id: 'creator_1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: `s.unbl ${numTargetStr}`,
  });

  assert.equal(isUserAiBlacklisted(config, {}, objTargetId), false);
  assert.equal(isUserAiBlacklisted(config, {}, numTargetStr), false);
});

test('slash /blacklist action:remove cleans up current array, legacy array, reasons, and expiries', async () => {
  const targetId = '800000000000000001';
  let repliedContent = '';

  const config = {
    aiBlacklistUserIds: [targetId],
    aiBlacklistedUsers: [targetId],
    aiBlacklistReasons: { [targetId]: 'slash ban' },
    aiBlacklistExpiry: { [targetId]: Date.now() + 100000 },
  };

  const handler = createInteractionCreateHandler(buildInteractionDeps({
    config,
  }));

  assert.equal(isUserAiBlacklisted(config, {}, targetId), true);

  await handler({
    isChatInputCommand: () => true,
    isButton: () => false,
    isStringSelectMenu: () => false,
    isModalSubmit: () => false,
    commandName: 'blacklist',
    user: { id: 'creator_1' },
    guildId: 'g1',
    options: {
      getString: (name) => (name === 'action' ? 'remove' : name === 'userid' ? targetId : null),
      getUser: () => null,
    },
    reply: async (payload) => {
      repliedContent = payload.embeds[0].title;
    },
  });

  assert.match(repliedContent, /unblacklisted/i);
  assert.ok(!config.aiBlacklistUserIds.includes(targetId));
  if (config.aiBlacklistedUsers) {
    assert.ok(!config.aiBlacklistedUsers.includes(targetId));
  }
  assert.equal(config.aiBlacklistReasons[targetId], undefined);
  assert.equal(config.aiBlacklistExpiry[targetId], undefined);
  assert.equal(isUserAiBlacklisted(config, {}, targetId), false);
});
