const test = require('node:test');
const assert = require('node:assert/strict');

const { version: packageVersion } = require('../package.json');
const { createMessageCreateHandler } = require('../src/discord/messageCreateHandler');
const { _private: botPrivate } = require('../src/bot');

function buildDeps(overrides = {}) {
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
    allowedMentionsSafe: () => ({}),
    handleAiMessageTriggers: async () => ({ stopProcessing: false }),
    runAiChat: async () => {},
    replyTargetTracker: {},
    fetchReferenceMessage: async () => null,
    detectDangerousMentions: () => ({ dangerous: false }),
    hasMediaAttachment: () => false,
    getRandomTriggerProbabilityForGuild: () => 0,
    isLikelyModerationCommandText: () => false,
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
    allowedMentionsAiSafe: () => ({}),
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
    readGroqUsageStats: () => ({ lastUsedAt: 0 }),
    formatUsageTimestamp: () => 'never',
    formatGroqKeyAvailability: () => 'ready',
    pendingApiListPanels: new Map(),
    buildApiListPagePayload: () => ({}),
    fetchAvailableGroqModels: async () => ({ models: [], source: 'none', stale: true }),
    isGroqRateLimitError: () => false,
    formatRetryAfterHuman: () => '1s',
    resolveGroqRetryAfterMs: () => 1000,
    buildModelListPagePayload: () => ({}),
    resolveGroqChatModels: () => ['m1'],
    fetchAvailableGroqOcrModels: async () => ({ models: [], source: 'none', stale: true }),
    resolveGroqOcrModels: () => ['ocr1'],
    applyGroqOcrProviders: () => ({ models: ['ocr1'] }),
    applyGroqProviders: () => ({ models: ['m1'] }),
    normalizeGroqModelId: (v) => v,
    ensureHfUsageRecord: () => {},
    dropHfManagedKey: () => ({ remaining: 0 }),
    clearHfKeyRateLimitIfExpired: () => {},
    readHfUsageStats: () => ({ lastUsedAt: 0 }),
    formatHfKeyAvailability: () => 'ready',
    resolveHfChatModels: () => ['h1'],
    fetchAvailableHfModels: async () => ({ models: [], source: 'none', stale: true }),
    resolveHfOcrModels: () => ['hfocr1'],
    fetchAvailableHfOcrModels: async () => ({ models: [], source: 'none', stale: true }),
    normalizeHfModelId: (v) => v,
    applyHfProviders: () => ({ models: ['h1'] }),
    applyHfOcrProviders: () => ({ models: ['hfocr1'] }),
    deliverServerInventory: async () => ({ ok: true, via: 'dm' }),
    getGuildInviteUrl: async () => 'https://discord.gg/test',
    sendWithMentionReview: async () => ({ sent: true, reviewed: false }),
    sayDraftSubsystem: {
      createDraft: () => ({ ok: true, id: 'draft1', payload: { content: 'draft' } }),
      attachDraftMessage: () => {},
    },
    handleModerationPrefixCommand: async () => false,
    hasBanPermission: () => false,
    parseDurationToMs: () => null,
    parseDurationToSeconds: () => null,
    normalizeBanDeleteSeconds: () => null,
    formatDuration: () => '1h',
    getRandomTriggerPercentForGuild: () => 5,
    clampRandomTriggerPercent: (n) => n,
    formatPercent: (n) => String(n),
    DEFAULT_AI_RANDOM_TRIGGER_PERCENT: 5,
    PermissionsBitField: { Flags: {} },
    parseChannelId: () => '',
    notifyProviderOutageRecovered: async () => 0,
    ...overrides,
  };
}

function channelWithSend(id = 'c1', canSend = true) {
  return {
    id,
    permissionsFor: () => ({
      has: (flag) => {
        if (flag === 'ViewChannel') return true;
        if (flag === 'SendMessages') return canSend;
        if (flag === 'SendMessagesInThreads') return canSend;
        return false;
      },
    }),
  };
}

test('tracks self-authored bot messages and exits early', async () => {
  let tracked = 0;
  let aiCalls = 0;
  const handler = createMessageCreateHandler(buildDeps({
    trackBotMessage: () => {
      tracked += 1;
    },
    handleAiMessageTriggers: async () => {
      aiCalls += 1;
      return { stopProcessing: false };
    },
  }));

  await handler({
    author: { bot: true, id: 'bot1' },
  });

  assert.equal(tracked, 1);
  assert.equal(aiCalls, 0);
});

test('ignores other bot messages unless botreply is enabled for channel', async () => {
  let aiCalls = 0;
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({ prefix: 's.', botReplyChannelIds: [] }),
    handleAiMessageTriggers: async () => {
      aiCalls += 1;
      return { stopProcessing: true };
    },
  }));

  await handler({
    author: { bot: true, id: 'otherbot' },
    guild: { id: 'g1' },
    channel: channelWithSend('123456789012345678'),
    content: 'reply text',
    reference: { messageId: 'm1' },
  });

  assert.equal(aiCalls, 0);
});

test('botreply enabled channel lets other bot replies enter ai trigger handler', async () => {
  let aiCalls = 0;
  let capturedAllowBot = false;
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({ prefix: 's.', botReplyChannelIds: ['123456789012345678'] }),
    handleAiMessageTriggers: async (payload) => {
      aiCalls += 1;
      capturedAllowBot = !!payload.allowBotAuthorReplyToBot;
      return { stopProcessing: true };
    },
  }));

  await handler({
    author: { bot: true, id: 'otherbot' },
    guild: { id: 'g1' },
    channel: channelWithSend('123456789012345678'),
    content: 'reply text',
    reference: { messageId: 'm1' },
  });

  assert.equal(aiCalls, 1);
  assert.equal(capturedAllowBot, true);
});

test('message reply payloads force repliedUser ping while preserving mention policy', () => {
  const payload = botPrivate.normalizeReplyPayload({
    content: 'hello',
    allowedMentions: {
      parse: ['users'],
      roles: [],
      repliedUser: false,
    },
  });

  assert.deepEqual(payload.allowedMentions, {
    parse: ['users'],
    roles: [],
    repliedUser: true,
  });
});

test('stops processing when ai trigger handler requests stop', async () => {
  let aiCalls = 0;
  const handler = createMessageCreateHandler(buildDeps({
    handleAiMessageTriggers: async () => {
      aiCalls += 1;
      return { stopProcessing: true };
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.ls demo print(1)',
  });

  assert.equal(aiCalls, 1);
});

test('botreply command enables and disables a channel for creator whitelist users', async () => {
  const replies = [];
  let saves = 0;
  const guildCfg = { prefix: 's.', botReplyChannelIds: [] };
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => guildCfg,
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {
      saves += 1;
    },
    safeReply: async (_message, payload) => {
      replies.push(payload);
      return { id: 'reply1' };
    },
    parseChannelId: (token) => {
      const m = String(token || '').match(/^<#(\d+)>$/);
      return m ? m[1] : '';
    },
    client: {
      user: { id: 'bot1' },
      ws: { ping: 10 },
      channels: {
        fetch: async (id) => ({
          id,
          guildId: 'g1',
          isTextBased: () => true,
        }),
      },
      guilds: { cache: new Map(), fetch: async () => null },
    },
  }));

  const baseMessage = {
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
  };

  await handler({
    ...baseMessage,
    content: 's.botreply true <#123456789012345678>',
  });

  await handler({
    ...baseMessage,
    content: 's.botreply false 123456789012345678',
  });

  assert.equal(saves, 2);
  assert.deepEqual(guildCfg.botReplyChannelIds, []);
  assert.equal(replies[0].content, 'bot reply AI enabled in <#123456789012345678>');
  assert.equal(replies[1].content, 'bot reply AI disabled in <#123456789012345678>');
});

test('botreply command denies non-whitelisted users', async () => {
  const replies = [];
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => false,
    safeReply: async (_message, payload) => {
      replies.push(payload);
      return { id: 'reply1' };
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.botreply true 123456789012345678',
  });

  assert.equal(replies[0].content, 'no');
});

test('dm help command replies with embeds', async () => {
  let payload = null;
  const handler = createMessageCreateHandler(buildDeps({
    safeReply: async (_msg, p) => {
      payload = p;
      return p;
    },
    handleAiMessageTriggers: async () => ({ stopProcessing: false }),
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: null,
    channel: { id: 'dm1' },
    content: 's.help',
  });

  assert.equal(Array.isArray(payload?.embeds), true);
  assert.equal(payload.embeds.length > 0, true);
});

test('version command replies with the current bot version', async () => {
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.version',
  });

  assert.equal(replyPayload?.content, `i am currently at v${packageVersion} bestie`);
});

test('version command silently ignores repeat requests during the 15 second cooldown', async () => {
  const originalNow = Date.now;
  let currentNow = 1_000;
  Date.now = () => currentNow;

  try {
    const responses = [];
    const handler = createMessageCreateHandler(buildDeps({
      safeReply: async (_msg, payload) => {
        responses.push(payload);
        return payload;
      },
    }));

    await handler({
      author: { bot: false, id: 'u-cooldown' },
      guild: { id: 'g1' },
      channel: { id: 'c1' },
      content: 's.version',
    });

    currentNow += 10_000;
    await handler({
      author: { bot: false, id: 'u-cooldown' },
      guild: { id: 'g1' },
      channel: { id: 'c1' },
      content: 's.version',
    });

    assert.equal(responses.length, 1);
    assert.equal(responses[0]?.content, `i am currently at v${packageVersion} bestie`);
  } finally {
    Date.now = originalNow;
  }
});

test('disabled prefix commands are blocked before dispatch', async () => {
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({ prefix: 's.', disabledCommands: ['ping'] }),
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.ping',
  });

  assert.match(String(replyPayload?.content || ''), /disabled/i);
});

test('creator bypass can run disabled prefix commands', async () => {
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({ prefix: 's.', disabledCommands: ['ping'] }),
    CREATOR_USER_ID: 'creator-id',
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return {
        createdTimestamp: 20,
        edit: async (content) => {
          replyPayload = { content };
        },
      };
    },
    client: {
      user: { id: 'bot1' },
      ws: { ping: 10 },
      channels: { fetch: async () => null },
      guilds: { cache: new Map(), fetch: async () => null },
    },
  }));

  await handler({
    author: { bot: false, id: 'creator-id' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    createdTimestamp: 10,
    content: 's.ping',
  });

  assert.match(String(replyPayload?.content || ''), /pong/);
});

test('guild autorespond match triggers AI for non-creator users before AI trigger flow', async () => {
  let aiChatCalls = 0;
  let aiTriggerCalls = 0;
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({
      prefix: 's.',
      autoRespondEnabled: true,
      autoRespondMessage: 'hello there',
      autoRespondIgnoredUserIds: [],
    }),
    runAiChat: async (_msg, context) => {
      aiChatCalls += 1;
      assert.equal(context?.triggerReason, 'server-autorespond-includes-match');
      assert.equal(context?.autoRespondMatchedTrigger, 'hello there');
    },
    handleAiMessageTriggers: async () => {
      aiTriggerCalls += 1;
      return { stopProcessing: false };
    },
    CREATOR_USER_ID: 'creator',
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: channelWithSend('c1'),
    content: 'hello there',
  });

  assert.equal(aiChatCalls, 1);
  assert.equal(aiTriggerCalls, 0);
});

test('guild autorespond skips AI when bot cannot send in channel', async () => {
  let aiChatCalls = 0;
  let aiTriggerCalls = 0;
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({
      prefix: 's.',
      autoRespondEnabled: true,
      autoRespondMessage: 'hello there',
      autoRespondIgnoredUserIds: [],
    }),
    runAiChat: async () => {
      aiChatCalls += 1;
    },
    handleAiMessageTriggers: async () => {
      aiTriggerCalls += 1;
      return { stopProcessing: false };
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: channelWithSend('c1', false),
    content: 'hello there',
  });

  assert.equal(aiChatCalls, 0);
  assert.equal(aiTriggerCalls, 0);
});

test('guild autorespond matches any configured trigger and passes matched text to AI context', async () => {
  let capturedContext = null;
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({
      prefix: 's.',
      autoRespondEnabled: true,
      autoRespondMessages: ['alpha phrase', 'beta phrase'],
      autoRespondIgnoredUserIds: [],
      autoRespondIgnoredRoleIds: [],
    }),
    runAiChat: async (_msg, context) => {
      capturedContext = context;
    },
    handleAiMessageTriggers: async () => {
      throw new Error('AI trigger flow should not run after autorespond match');
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: channelWithSend('c1'),
    content: 'this has BETA PHRASE inside',
  });

  assert.equal(capturedContext?.triggerReason, 'server-autorespond-includes-match');
  assert.equal(capturedContext?.autoRespondMatchedTrigger, 'beta phrase');
  assert.equal(capturedContext?.matchedTriggerText, 'beta phrase');
});

test('guild autorespond includes-match is case-insensitive', async () => {
  let aiChatCalls = 0;
  let aiTriggerCalls = 0;
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({
      prefix: 's.',
      autoRespondEnabled: true,
      autoRespondMessage: 'HeLLo ThErE',
      autoRespondIgnoredUserIds: [],
    }),
    runAiChat: async (_msg, context) => {
      aiChatCalls += 1;
      assert.equal(context?.triggerReason, 'server-autorespond-includes-match');
    },
    handleAiMessageTriggers: async () => {
      aiTriggerCalls += 1;
      return { stopProcessing: false };
    },
    CREATOR_USER_ID: 'creator',
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: channelWithSend('c1'),
    content: 'well, hello there everyone',
  });

  assert.equal(aiChatCalls, 1);
  assert.equal(aiTriggerCalls, 0);
});

test('guild autorespond also triggers for creator messages when match is found', async () => {
  let aiChatCalls = 0;
  let aiCalls = 0;
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({
      prefix: 's.',
      autoRespondEnabled: true,
      autoRespondMessage: 'hello there',
      autoRespondIgnoredUserIds: [],
    }),
    runAiChat: async (_msg, context) => {
      aiChatCalls += 1;
      assert.equal(context?.triggerReason, 'server-autorespond-includes-match');
    },
    handleAiMessageTriggers: async () => {
      aiCalls += 1;
      return { stopProcessing: true };
    },
    CREATOR_USER_ID: 'creator-id',
  }));

  await handler({
    author: { bot: false, id: 'creator-id' },
    guild: { id: 'g1' },
    channel: channelWithSend('c1'),
    content: 'hello there',
  });

  assert.equal(aiChatCalls, 1);
  assert.equal(aiCalls, 0);
});

test('guild autorespond does not trigger AI when message does not include trigger text', async () => {
  let aiChatCalls = 0;
  let aiTriggerCalls = 0;
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({
      prefix: 's.',
      autoRespondEnabled: true,
      autoRespondMessage: 'hello there',
      autoRespondIgnoredUserIds: [],
    }),
    runAiChat: async () => {
      aiChatCalls += 1;
    },
    handleAiMessageTriggers: async () => {
      aiTriggerCalls += 1;
      return { stopProcessing: false };
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 'good morning everyone',
  });

  assert.equal(aiChatCalls, 0);
  assert.equal(aiTriggerCalls, 1);
});

test('guild autorespond ignored users do not trigger AI autorespond', async () => {
  let aiChatCalls = 0;
  let aiTriggerCalls = 0;
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({
      prefix: 's.',
      autoRespondEnabled: true,
      autoRespondMessage: 'hello there',
      autoRespondIgnoredUserIds: ['u1'],
    }),
    runAiChat: async () => {
      aiChatCalls += 1;
    },
    handleAiMessageTriggers: async () => {
      aiTriggerCalls += 1;
      return { stopProcessing: false };
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 'hello there',
  });

  assert.equal(aiChatCalls, 0);
  assert.equal(aiTriggerCalls, 1);
});

test('guild autorespond ignored roles do not trigger AI autorespond', async () => {
  let aiChatCalls = 0;
  let aiTriggerCalls = 0;
  const roleId = '234567890123456789';
  const handler = createMessageCreateHandler(buildDeps({
    getGuildConfig: () => ({
      prefix: 's.',
      autoRespondEnabled: true,
      autoRespondMessage: 'hello there',
      autoRespondIgnoredUserIds: [],
      autoRespondIgnoredRoleIds: [roleId],
    }),
    runAiChat: async () => {
      aiChatCalls += 1;
    },
    handleAiMessageTriggers: async () => {
      aiTriggerCalls += 1;
      return { stopProcessing: false };
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    member: { roles: { cache: new Map([[roleId, { id: roleId }]]) } },
    channel: { id: 'c1' },
    content: 'hello there',
  });

  assert.equal(aiChatCalls, 0);
  assert.equal(aiTriggerCalls, 1);
});

test('airouting command sends panel and setprime is removed', async () => {
  let replyPayload = null;

  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
    getGuildConfig: () => ({ prefix: 's.' }),
  }));

  let messageReplyPayload = null;
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.airouting',
    reply: async (payload) => {
      messageReplyPayload = payload;
      return payload;
    },
  });

  assert.ok(replyPayload);
  assert.ok(replyPayload.components);

  // setprime should not trigger any response
  messageReplyPayload = null;
  replyPayload = null;
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.setprime huggingface',
    reply: async (payload) => {
      messageReplyPayload = payload;
      return payload;
    },
  });

  assert.equal(messageReplyPayload, null);
  assert.equal(replyPayload, null);
});

test('add provider key commands notify outage recovery only for newly added keys', async () => {
  const notified = [];
  const config = {
    groqApiKeys: [],
    hfApiKeys: [],
  };
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    safeReply: async (_msg, payload) => payload,
    maskApiKey: (key) => key,
    notifyProviderOutageRecovered: async ({ provider }) => {
      notified.push(provider);
      return 1;
    },
  }));
  const baseMessage = {
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
  };

  await handler({ ...baseMessage, content: 's.addgq gsk_abcdefghijklmnop' });
  await handler({ ...baseMessage, content: 's.addhf hf_abcdefghijklmnop' });
  await handler({ ...baseMessage, content: 's.addgm AQ.abcdefghijklmnopqrstuvwx' });
  await handler({ ...baseMessage, content: 's.addgq gsk_abcdefghijklmnop' });

  assert.deepEqual(notified, ['groq', 'huggingface', 'gemini']);
});

test('addapi auto-detects provider keys and notifies outage recovery', async () => {
  const notified = [];
  const config = {
    groqApiKeys: [],
    hfApiKeys: [],
    geminiApiKeys: [],
  };
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    safeReply: async (_msg, payload) => payload,
    maskApiKey: (key) => key,
    notifyProviderOutageRecovered: async ({ provider }) => {
      notified.push(provider);
      return 1;
    },
  }));
  const baseMessage = {
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
  };

  await handler({ ...baseMessage, content: 's.addapi gsk_abcdefghijklmnop' });
  await handler({ ...baseMessage, content: 's.addapi hf_abcdefghijklmnop' });
  await handler({ ...baseMessage, content: 's.addapi AQ.abcdefghijklmnopqrstuvwx' });

  assert.equal(config.groqApiKeys.length, 1);
  assert.equal(config.hfApiKeys.length, 1);
  assert.equal(config.geminiApiKeys.length, 1);
  assert.deepEqual(notified, ['groq', 'huggingface', 'gemini']);
});

test('addapi detects google gemini keys and stores them in geminiApiKeys', async () => {
  const config = {
    groqApiKeys: [],
    hfApiKeys: [],
    geminiApiKeys: [],
  };
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    safeReply: async (_msg, payload) => payload,
    maskApiKey: (key) => key,
  }));
  const baseMessage = {
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
  };

  await handler({ ...baseMessage, content: 's.addapi AQ.syntheticGeminiExample00001' });
  await handler({ ...baseMessage, content: 's.addgm AQ.syntheticGeminiExample00001' });
  await handler({ ...baseMessage, content: 's.addapi AI' + 'za' + 'x'.repeat(30) });

  assert.equal(config.geminiApiKeys.length, 2);
  assert.equal(config.geminiApiKeys[0], 'AQ.syntheticGeminiExample00001');
});

test('lsapi stores provider selector state and hides ready availability details', async () => {
  const pendingApiListPanels = new Map();
  let payload = null;
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    pendingApiListPanels,
    config: {
      groqApiKeys: ['gsk_ready_key'],
      hfApiKeys: ['hf_ready_key'],
        geminiApiKeys: ['AQ.readyGeminiKey0000000000'],
    },
    readGroqUsageStats: () => ({ total: 2, success: 2, failed: 0, chat: 2, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: 0 }),
    readHfUsageStats: () => ({ total: 1, success: 1, failed: 0, chat: 1, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: 0 }),
    readGeminiUsageStats: () => ({ total: 1, success: 1, failed: 0, chat: 1, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: 0 }),
    maskApiKey: (key) => key,
    buildApiListPagePayload: (input) => {
      payload = input;
      return { content: 'panel' };
    },
    safeReply: async () => ({ id: 'reply-1' }),
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.lsapi',
  });

  assert.equal(payload.selectedProvider, 'groq');
  assert.equal(payload.selectedStatus, 'ready');
  assert.equal(payload.providerOptions.length, 6);
  assert.equal([...pendingApiListPanels.values()][0]?.providerStates.huggingface.ready.length, 1);
  const geminiReadyOption = payload.providerOptions.find((o) => o.provider === 'gemini' && o.status === 'ready');
  assert.ok(geminiReadyOption?.description.includes('1 ready key'));
});

test('lshf hides currently rate-limited HF keys from the default API list', async () => {
  let listed = [];
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    config: {
      hfApiKeys: ['hf_ready_key', 'hf_rate_limited_key'],
    },
    readHfUsageStats: (key) => (
      key === 'hf_rate_limited_key'
        ? { total: 1, success: 0, failed: 1, chat: 1, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: Date.now() + 60_000 }
        : { total: 2, success: 2, failed: 0, chat: 2, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: 0 }
    ),
    formatUsageTimestamp: () => 'never',
    formatHfKeyAvailability: () => 'ready',
    maskApiKey: (key) => key,
    buildApiListPagePayload: ({ entries }) => {
      listed = entries.map((entry) => entry.masked);
      return { content: 'panel' };
    },
    safeReply: async () => ({ id: 'reply-1' }),
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.lshf',
  });

  assert.deepEqual(listed, ['hf_ready_key']);
});

test('debug command toggles and reports per-guild ai debug mode', async () => {
  const replies = [];
  const guildCfg = { prefix: 's.', aiDebugEnabled: false };
  let saveCalls = 0;

  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    getGuildConfig: () => guildCfg,
    saveConfig: () => {
      saveCalls += 1;
    },
    safeReply: async (_msg, payload) => {
      replies.push(payload);
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    member: { permissions: { has: permission => permission === 'Administrator' } },
    content: 's.debug',
  });

  assert.equal(guildCfg.aiDebugEnabled, true);
  assert.equal(saveCalls, 1);
  assert.match(String(replies[0]?.content || ''), /enabled/i);

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.debug status',
  });

  assert.match(String(replies[1]?.content || ''), /on/i);
});

test('lshf rl shows only currently rate-limited HF keys', async () => {
  let listed = [];
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    config: {
      hfApiKeys: ['hf_ready_key', 'hf_rate_limited_key'],
    },
    readHfUsageStats: (key) => (
      key === 'hf_rate_limited_key'
        ? { total: 1, success: 0, failed: 1, chat: 1, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: Date.now() + 60_000 }
        : { total: 2, success: 2, failed: 0, chat: 2, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: 0 }
    ),
    formatUsageTimestamp: () => 'never',
    formatHfKeyAvailability: () => 'rate-limited',
    maskApiKey: (key) => key,
    buildApiListPagePayload: ({ entries }) => {
      listed = entries.map((entry) => entry.masked);
      return { content: 'panel' };
    },
    safeReply: async () => ({ id: 'reply-1' }),
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.lshf rl',
  });

  assert.deepEqual(listed, ['hf_rate_limited_key']);
});

test('lsgq hides currently rate-limited Groq keys from the default API list', async () => {
  let listed = [];
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    config: {
      groqApiKeys: ['gsk_ready_key', 'gsk_rate_limited_key'],
    },
    readGroqUsageStats: (key) => (
      key === 'gsk_rate_limited_key'
        ? { total: 1, success: 0, failed: 1, chat: 1, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: Date.now() + 60_000 }
        : { total: 2, success: 2, failed: 0, chat: 2, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: 0 }
    ),
    formatUsageTimestamp: () => 'never',
    formatGroqKeyAvailability: () => 'ready',
    maskApiKey: (key) => key,
    buildApiListPagePayload: ({ entries }) => {
      listed = entries.map((entry) => entry.masked);
      return { content: 'panel' };
    },
    safeReply: async () => ({ id: 'reply-1' }),
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.lsgq',
  });

  assert.deepEqual(listed, ['gsk_ready_key']);
});

test('lsgq rl shows only currently rate-limited Groq keys', async () => {
  let listed = [];
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    config: {
      groqApiKeys: ['gsk_ready_key', 'gsk_rate_limited_key'],
    },
    readGroqUsageStats: (key) => (
      key === 'gsk_rate_limited_key'
        ? { total: 1, success: 0, failed: 1, chat: 1, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: Date.now() + 60_000 }
        : { total: 2, success: 2, failed: 0, chat: 2, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: 0 }
    ),
    formatUsageTimestamp: () => 'never',
    formatGroqKeyAvailability: () => 'rate-limited',
    maskApiKey: (key) => key,
    buildApiListPagePayload: ({ entries }) => {
      listed = entries.map((entry) => entry.masked);
      return { content: 'panel' };
    },
    safeReply: async () => ({ id: 'reply-1' }),
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.lsgq rl',
  });

  assert.deepEqual(listed, ['gsk_rate_limited_key']);
});

test('lsgq rl un DMs unmasked rate-limited Groq keys only', async () => {
  const dms = [];
  let reply = null;
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    config: {
      groqApiKeys: ['gsk_ready_key', 'gsk_rate_limited_key'],
    },
    readGroqUsageStats: (key) => (
      key === 'gsk_rate_limited_key'
        ? { total: 1, success: 0, failed: 1, chat: 1, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: Date.now() + 60_000 }
        : { total: 2, success: 2, failed: 0, chat: 2, imageCaption: 0, imageOcr: 0, lastUsedAt: 0, blockedUntilAt: 0 }
    ),
    chunkLines: (lines) => [lines.join('\n')],
    safeReply: async (_msg, payload) => {
      reply = payload;
      return payload;
    },
  }));

  await handler({
    author: {
      bot: false,
      id: 'creator',
      send: async (payload) => {
        dms.push(payload.content);
      },
    },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.lsgq rl un',
  });

  assert.equal(dms.length, 1);
  assert.match(dms[0], /gsk_rate_limited_key/);
  assert.doesNotMatch(dms[0], /gsk_ready_key/);
  assert.match(String(reply?.content || ''), /sent unmasked keys/i);
});

test('sethf accepts exact custom Hugging Face repo IDs when model list is present', async () => {
  let appliedModels = null;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    fetchAvailableHfModels: async () => ({ models: ['meta-llama/Listed-Model'], source: 'hf', stale: false }),
    applyHfProviders: (models) => {
      appliedModels = models;
      return { models };
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.sethf deepseek-ai/DeepSeek-V4-Pro',
  });

  assert.deepEqual(appliedModels, ['deepseek-ai/DeepSeek-V4-Pro']);
  assert.match(String(replyPayload?.content || ''), /deepseek-ai\/DeepSeek-V4-Pro/);
});

test('sethf accepts Hugging Face repo IDs with inference provider suffix', async () => {
  let appliedModels = null;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    fetchAvailableHfModels: async () => ({ models: ['moonshotai/Kimi-K2.6'], source: 'hf', stale: false }),
    normalizeHfModelId: (value) => String(value || '').trim().replace(/:DeepInfra$/, ':deepinfra'),
    applyHfProviders: (models) => {
      appliedModels = models;
      return { models };
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.sethf moonshotai/Kimi-K2.6:DeepInfra',
  });

  assert.deepEqual(appliedModels, ['moonshotai/Kimi-K2.6:deepinfra']);
  assert.match(String(replyPayload?.content || ''), /moonshotai\/Kimi-K2\.6:deepinfra/);
});

test('sethf rejects numeric model selections', async () => {
  let applied = false;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    fetchAvailableHfModels: async () => ({ models: ['meta-llama/Listed-Model'], source: 'hf', stale: false }),
    parseListIndex: (token) => (/^\d+$/.test(String(token)) ? Number(token) : 0),
    applyHfProviders: () => {
      applied = true;
      return { models: [] };
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.sethf 9',
  });

  assert.equal(applied, false);
  assert.match(String(replyPayload?.content || ''), /use exact Hugging Face repo ID/i);
  assert.doesNotMatch(String(replyPayload?.content || ''), /lshfmodel.*available models/i);
});

test('sethf usage advertises exact Hugging Face repo IDs only', async () => {
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    resolveHfChatModels: () => ['meta-llama/Listed-Model'],
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.sethf',
  });

  const content = String(replyPayload?.content || '');
  assert.match(content, /sethf <modelcompany\/modelname\[:provider\]>/);
  assert.match(content, /moonshotai\/Kimi-K2\.6:deepinfra/);
  assert.doesNotMatch(content, /number/);
  assert.doesNotMatch(content, /pick by number/i);
});

test('sethfocr accepts exact custom Hugging Face repo IDs when model list is present', async () => {
  let appliedModels = null;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    fetchAvailableHfOcrModels: async () => ({ models: ['Qwen/Listed-VL-Model'], source: 'hf', stale: false }),
    applyHfOcrProviders: (models) => {
      appliedModels = models;
      return { models };
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.sethfocr Qwen/Qwen2.5-VL-72B-Instruct',
  });

  assert.deepEqual(appliedModels, ['Qwen/Qwen2.5-VL-72B-Instruct']);
  assert.match(String(replyPayload?.content || ''), /Qwen\/Qwen2\.5-VL-72B-Instruct/);
});

test('sethfocr accepts Hugging Face OCR repo IDs with inference provider suffix', async () => {
  let appliedModels = null;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    fetchAvailableHfOcrModels: async () => ({ models: ['Qwen/Qwen2.5-VL-7B-Instruct'], source: 'hf', stale: false }),
    normalizeHfModelId: (value) => String(value || '').trim().replace(/:Nebius$/, ':nebius'),
    applyHfOcrProviders: (models) => {
      appliedModels = models;
      return { models };
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.sethfocr Qwen/Qwen2.5-VL-7B-Instruct:Nebius',
  });

  assert.deepEqual(appliedModels, ['Qwen/Qwen2.5-VL-7B-Instruct:nebius']);
  assert.match(String(replyPayload?.content || ''), /Qwen\/Qwen2\.5-VL-7B-Instruct:nebius/);
});

test('sethfocr rejects numeric model selections', async () => {
  let applied = false;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    fetchAvailableHfOcrModels: async () => ({ models: ['Qwen/Listed-VL-Model'], source: 'hf', stale: false }),
    parseListIndex: (token) => (/^\d+$/.test(String(token)) ? Number(token) : 0),
    applyHfOcrProviders: () => {
      applied = true;
      return { models: [] };
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.sethfocr 2',
  });

  assert.equal(applied, false);
  assert.match(String(replyPayload?.content || ''), /use exact Hugging Face repo ID/i);
  assert.doesNotMatch(String(replyPayload?.content || ''), new RegExp('lshf' + 'ocrmodel.*available models', 'i'));
});

test('sethfocr usage advertises exact Hugging Face repo IDs only', async () => {
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    resolveHfOcrModels: () => ['Qwen/Listed-VL-Model'],
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.sethfocr',
  });

  const content = String(replyPayload?.content || '');
  assert.match(content, /sethfocr <modelcompany\/modelname\[:provider\]>/);
  assert.match(content, /Qwen\/Qwen2\.5-VL-7B-Instruct:nebius/);
  assert.doesNotMatch(content, /number/);
  assert.doesNotMatch(content, /pick by number/i);
  assert.doesNotMatch(content, new RegExp('lshf' + 'ocrmodel'));
});

test('prefix say rejects users without creator whitelist access', async () => {
  let sendCalls = 0;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => false,
    sendWithMentionReview: async () => {
      sendCalls += 1;
      return { sent: true, reviewed: false };
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.say 222222 hello',
  });

  assert.equal(sendCalls, 0);
  assert.equal(replyPayload?.content, 'no');
});

test('blacklisted users are ignored before quick replies, ai, and prefix commands', async () => {
  let quickReplyCalls = 0;
  let aiTriggerCalls = 0;
  let replies = 0;
  const handler = createMessageCreateHandler(buildDeps({
    isUserAiBlacklisted: () => true,
    getExactQuickReply: () => {
      quickReplyCalls += 1;
      return 'yo';
    },
    handleAiMessageTriggers: async () => {
      aiTriggerCalls += 1;
      return { stopProcessing: false };
    },
    safeReply: async () => {
      replies += 1;
      return null;
    },
    safeReplyTracked: async () => {
      replies += 1;
      return null;
    },
  }));

  await handler({
    author: { bot: false, id: 'blocked' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.ping',
  });

  assert.equal(quickReplyCalls, 0);
  assert.equal(aiTriggerCalls, 0);
  assert.equal(replies, 0);
});

test('maintenance command stores custom message for creator whitelist users', async () => {
  const config = {};
  let saved = false;
  let replyPayload = null;
  let resets = 0;
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {
      saved = true;
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
    resetProviderOutageReplies: () => {
      resets += 1;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.mt fixing providers rn',
  });

  assert.equal(config.maintenanceEnabled, true);
  assert.equal(config.maintenanceMessage, 'fixing providers rn');
  assert.equal(saved, true);
  assert.equal(resets, 1);
  assert.match(String(replyPayload?.content || ''), /maintenance mode enabled/);
});

test('maintenance command preserves multiline custom message', async () => {
  const config = {};
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    safeReply: async (_msg, payload) => payload,
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.mt fixing providers rn\ntry again later',
  });

  assert.equal(config.maintenanceEnabled, true);
  assert.equal(config.maintenanceMessage, 'fixing providers rn\ntry again later');
});

test('maintenance command denies non-whitelisted users', async () => {
  const config = {};
  let saved = false;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => false,
    saveConfig: () => {
      saved = true;
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.mt no',
  });

  assert.equal(saved, false);
  assert.equal(Boolean(replyPayload?.content), true);
});

test('botstatus command updates custom status for creator', async () => {
  const config = { botCustomStatus: '' };
  let saved = false;
  let presenceCalled = false;
  let replyPayload = null;

  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {
      saved = true;
    },
    setNextPresence: () => {
      presenceCalled = true;
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: "s.botstatus there's only one person who coded me, the other one were fake",
  });

  assert.equal(config.botCustomStatus, "there's only one person who coded me, the other one were fake");
  assert.equal(saved, true);
  assert.equal(presenceCalled, true);
  assert.match(String(replyPayload?.content || ''), /Bot custom status updated to:/);
});

test('botstatus off clears custom status', async () => {
  const config = { botCustomStatus: 'old status' };
  let saved = false;
  let presenceCalled = false;

  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {
      saved = true;
    },
    setNextPresence: () => {
      presenceCalled = true;
    },
    safeReply: async (_msg, payload) => payload,
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.botstatus off',
  });

  assert.equal(config.botCustomStatus, '');
  assert.equal(saved, true);
  assert.equal(presenceCalled, true);
});

test('maintenance mode replies with custom message before quick replies and ai', async () => {
  let quickReplyCalls = 0;
  let aiTriggerCalls = 0;
  let trackedReplies = 0;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    config: {
      maintenanceEnabled: true,
      maintenanceMessage: 'maintenance rn',
    },
    getExactQuickReply: () => {
      quickReplyCalls += 1;
      return 'yo';
    },
    handleAiMessageTriggers: async () => {
      aiTriggerCalls += 1;
      return { stopProcessing: false };
    },
    safeReplyTracked: async () => {
      trackedReplies += 1;
      return null;
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: '<@bot1> hello',
    mentions: { has: (id) => id === 'bot1' },
  });

  assert.equal(replyPayload?.content, 'maintenance rn');
  assert.equal(quickReplyCalls, 0);
  assert.equal(aiTriggerCalls, 0);
  assert.equal(trackedReplies, 0);
});

test('maintenance mode ignores ordinary non-command messages', async () => {
  let quickReplyCalls = 0;
  let aiTriggerCalls = 0;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    config: {
      maintenanceEnabled: true,
      maintenanceMessage: 'maintenance rn',
    },
    getExactQuickReply: () => {
      quickReplyCalls += 1;
      return 'yo';
    },
    handleAiMessageTriggers: async () => {
      aiTriggerCalls += 1;
      return { stopProcessing: false };
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 'hello',
    mentions: { has: () => false },
  });

  assert.equal(replyPayload, null);
  assert.equal(quickReplyCalls, 0);
  assert.equal(aiTriggerCalls, 0);
});

test('maintenance mode replies to tracked bot reply targets', async () => {
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    config: {
      maintenanceEnabled: true,
      maintenanceMessage: 'maintenance rn',
    },
    replyTargetTracker: { has: (id) => id === 'tracked-reply' },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 'are you up',
    mentions: { has: () => false },
    reference: { messageId: 'tracked-reply' },
  });

  assert.equal(replyPayload?.content, 'maintenance rn');
});

test('maintenance mode replies only three targeted times per guild until reset', async () => {
  const replies = [];
  const handler = createMessageCreateHandler(buildDeps({
    config: {
      maintenanceEnabled: true,
      maintenanceMessage: 'maintenance rn',
    },
    safeReply: async (_msg, payload) => {
      replies.push(payload);
      return payload;
    },
  }));

  for (let i = 0; i < 4; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await handler({
      author: { bot: false, id: `u${i}` },
      guild: { id: 'g1' },
      channel: { id: 'c1' },
      content: `hello ${i}`,
      mentions: { has: (id) => id === 'bot1' },
    });
  }

  assert.equal(replies.length, 3);
  assert.deepEqual(replies.map((payload) => payload.content), [
    'maintenance rn',
    'maintenance rn',
    'maintenance rn',
  ]);
});

test('maintenance mode lets prefix commands through so it can be disabled', async () => {
  const config = {
    maintenanceEnabled: true,
    maintenanceMessage: 'maintenance rn',
  };
  let saved = false;
  let replyPayload = null;
  let resets = 0;
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {
      saved = true;
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
    resetProviderOutageReplies: () => {
      resets += 1;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.mt off',
  });

  assert.equal(config.maintenanceEnabled, false);
  assert.equal(config.maintenanceMessage, '');
  assert.equal(saved, true);
  assert.equal(resets, 1);
  assert.equal(replyPayload?.content, 'maintenance mode disabled');
});

test('exit command saves server id and leaves when currently joined', async () => {
  const config = {};
  const guild = {
    id: '123456789012345678',
    name: 'Target Guild',
    leaveCalls: 0,
    leave: async function leave() {
      this.leaveCalls += 1;
    },
  };
  let saved = false;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {
      saved = true;
    },
    client: {
      user: { id: 'bot1' },
      ws: { ping: 10 },
      channels: { fetch: async () => null },
      guilds: { cache: new Map([[guild.id, guild]]), fetch: async () => null },
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.exit 123456789012345678',
  });

  assert.deepEqual(config.exitGuildIds, ['123456789012345678']);
  assert.equal(guild.leaveCalls, 1);
  assert.equal(saved, true);
  assert.match(String(replyPayload?.content || ''), /left server Target Guild/);
});

test('exit command stores server id when bot is not currently joined', async () => {
  const config = {};
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    client: {
      user: { id: 'bot1' },
      ws: { ping: 10 },
      channels: { fetch: async () => null },
      guilds: { cache: new Map(), fetch: async () => null },
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.exit 123456789012345678',
  });

  assert.deepEqual(config.exitGuildIds, ['123456789012345678']);
  assert.match(String(replyPayload?.content || ''), /saved to exit list/);
});

test('exit command removes server id when already listed', async () => {
  const config = { exitGuildIds: ['123456789012345678'] };
  let saved = false;
  let leaveCalls = 0;
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {
      saved = true;
    },
    client: {
      user: { id: 'bot1' },
      ws: { ping: 10 },
      channels: { fetch: async () => null },
      guilds: {
        cache: new Map([[
          '123456789012345678',
          {
            id: '123456789012345678',
            leave: async () => {
              leaveCalls += 1;
            },
          },
        ]]),
        fetch: async () => null,
      },
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.exit 123456789012345678',
  });

  assert.deepEqual(config.exitGuildIds, []);
  assert.equal(leaveCalls, 0);
  assert.equal(saved, true);
  assert.match(String(replyPayload?.content || ''), /removed from exit list/);
});

test('exit command denies non-whitelisted users', async () => {
  const config = {};
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => false,
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.exit 123456789012345678',
  });

  assert.equal(config.exitGuildIds, undefined);
  assert.equal(replyPayload?.content, 'no');
});

test('blacklist direct command stores reason and DMs target with mention token', async () => {
  const dms = [];
  const config = { aiBlacklistUserIds: [], aiBlacklistReasons: {} };
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    client: {
      user: { id: 'bot1' },
      ws: { ping: 10 },
      users: { fetch: async () => ({ send: async (text) => dms.push(text) }) },
      channels: { fetch: async () => null },
      guilds: { cache: new Map(), fetch: async () => null },
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.bl <@123456> spamming ai',
  });

  assert.deepEqual(config.aiBlacklistUserIds, ['123456']);
  assert.equal(config.aiBlacklistReasons['123456'], 'spamming ai');
  assert.match(dms[0], /spamming ai/);
  assert.match(String(replyPayload?.content || ''), /blacklisted/);

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.unblacklist <@123456>',
  });

  assert.deepEqual(config.aiBlacklistUserIds, []);
  assert.match(String(replyPayload?.content || ''), /unblacklisted/);
});

test('setlog data scope is no longer accepted', async () => {
  const config = {};
  const replies = [];
  const targetSends = [];
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    parseChannelId: (token) => token === '999999' ? token : '',
    client: {
      user: { id: 'bot1' },
      ws: { ping: 10 },
      channels: {
        fetch: async (id) => ({
          id,
          guildId: 'g1',
          isTextBased: () => true,
          send: async (payload) => {
            targetSends.push(payload);
            return payload;
          },
        }),
      },
      guilds: { cache: new Map(), fetch: async () => null },
    },
    safeReply: async (_msg, payload) => {
      replies.push(payload);
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.setlog data 999999',
  });

  assert.equal(config.globalDataLogChannelId, undefined);
  assert.equal(targetSends.length, 0);
  assert.match(String(replies[0]?.content || ''), /setglog <ai\|modactions\|error>/);
});

test('lb toggles leaderboard through service and deletes command message for creators', async () => {
  const calls = [];
  let deleted = false;
  const channel = { id: 'c1', isTextBased: () => true };
  const guild = { id: 'g1', name: 'Guild One' };
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    responseLeaderboard: {
      toggleLeaderboardMessage: async (targetChannel, targetGuild) => {
        calls.push({ targetChannel, targetGuild });
        return { enabled: true, message: { id: 'lb1' } };
      },
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild,
    channel,
    content: 's.lb',
    delete: async () => {
      deleted = true;
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].targetChannel, channel);
  assert.equal(calls[0].targetGuild, guild);
  assert.equal(deleted, true);
});

test('prefix say creates confirmation draft instead of sending immediately', async () => {
  const guild = { id: '111111', name: 'Target Guild' };
  const targetChannel = {
    id: '222222',
    guildId: '111111',
    guild,
    isTextBased: () => true,
  };
  let draftInput = null;
  let attachedDraft = null;
  let sendCalls = 0;
  const replies = [];

  const handler = createMessageCreateHandler(buildDeps({
    client: {
      user: { id: 'bot1' },
      ws: { ping: 10 },
      channels: {
        fetch: async (id) => (id === '222222' ? targetChannel : null),
      },
      guilds: { cache: new Map([[guild.id, guild]]), fetch: async () => guild },
    },
    hasCreatorWhitelistAccess: () => true,
    sendWithMentionReview: async () => {
      sendCalls += 1;
      return { sent: true, reviewed: false, messageId: 'sent1' };
    },
    sayDraftSubsystem: {
      createDraft: (input) => {
        draftInput = input;
        return { ok: true, id: 'draft1', payload: { content: 'confirm panel' } };
      },
      attachDraftMessage: (id, msg) => {
        attachedDraft = { id, msg };
      },
    },
    safeReply: async (_msg, payload) => {
      replies.push(payload);
      return { id: 'panel1', channelId: '999998', payload };
    },
  }));

  await handler({
    author: { bot: false, id: 'creator', tag: 'creator#0001' },
    guild: { id: '999999' },
    channel: { id: '999998' },
    content: 's.say 111111,222222 hello world',
  });

  assert.equal(sendCalls, 0);
  assert.equal(draftInput?.guild, guild);
  assert.equal(draftInput?.channel, targetChannel);
  assert.equal(draftInput?.content, 'hello world');
  assert.equal(replies.some((payload) => payload.content === 'confirm panel'), true);
  assert.equal(attachedDraft?.id, 'draft1');
});

test('prefix say treats trailing reply URL as content now that replies use the panel', async () => {
  const targetChannel = {
    id: '222222',
    guildId: '111111',
    guild: { id: '111111' },
    isTextBased: () => true,
  };
  let draftInput = null;

  const handler = createMessageCreateHandler(buildDeps({
    client: {
      user: { id: 'bot1' },
      ws: { ping: 10 },
      channels: { fetch: async () => targetChannel },
      guilds: { cache: new Map(), fetch: async () => targetChannel.guild },
    },
    hasCreatorWhitelistAccess: () => true,
    sayDraftSubsystem: {
      createDraft: (input) => {
        draftInput = input;
        return { ok: true, id: 'draft1', payload: { content: 'confirm panel' } };
      },
      attachDraftMessage: () => {},
    },
    safeReply: async (_msg, payload) => {
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: '999999' },
    channel: { id: '999998' },
    content: 's.say 111111,222222 hello https://discord.com/channels/111111/999997/333333',
  });

  assert.match(String(draftInput?.content || ''), /https:\/\/discord\.com\/channels\/111111\/999997\/333333/);
});

test('prefix getinvite rejects users without creator whitelist access', async () => {
  const replies = [];
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => false,
    pickRoast: () => 'you are not authorized',
    safeReply: async (_msg, payload) => {
      replies.push(payload);
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'random_user' },
    guild: { id: '999999' },
    channel: { id: '999998' },
    content: 's.getinvite 123456789012345678',
  });

  assert.equal(replies.length, 1);
  assert.equal(replies[0].content, 'you are not authorized');
});

test('prefix getinvite validates serverId argument', async () => {
  const replies = [];
  const handler = createMessageCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    safeReply: async (_msg, payload) => {
      replies.push(payload);
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: '999999' },
    channel: { id: '999998' },
    content: 's.getinvite abc',
  });

  assert.equal(replies.length, 1);
  assert.match(replies[0].content, /usage: `s\.getinvite <serverId>`/);
});

test('prefix getinvite handles server not found', async () => {
  const replies = [];
  const handler = createMessageCreateHandler(buildDeps({
    client: {
      guilds: {
        fetch: async () => null,
      },
    },
    hasCreatorWhitelistAccess: () => true,
    safeReply: async (_msg, payload) => {
      replies.push(payload);
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: '999999' },
    channel: { id: '999998' },
    content: 's.getinvite 123456789012345678',
  });

  assert.equal(replies.length, 1);
  assert.equal(replies[0].content, 'server not found or bot is not in it');
});

test('prefix getinvite fetches and returns guild invite URL', async () => {
  const replies = [];
  const mockGuild = { id: '123456789012345678', name: 'Test Guild' };
  let passedGuild = null;

  const handler = createMessageCreateHandler(buildDeps({
    client: {
      guilds: {
        fetch: async (id) => (id === '123456789012345678' ? mockGuild : null),
      },
    },
    getGuildInviteUrl: async (guild) => {
      passedGuild = guild;
      return 'https://discord.gg/custom-invite';
    },
    hasCreatorWhitelistAccess: () => true,
    safeReply: async (_msg, payload) => {
      replies.push(payload);
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: '999999' },
    channel: { id: '999998' },
    content: 's.getinvite 123456789012345678',
  });

  assert.equal(passedGuild, mockGuild);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].content, 'https://discord.gg/custom-invite');
});

test('prefix getinvite returns fallback when invite cannot be created', async () => {
  const replies = [];
  const mockGuild = { id: '123456789012345678', name: 'Test Guild' };

  const handler = createMessageCreateHandler(buildDeps({
    client: {
      guilds: {
        fetch: async () => mockGuild,
      },
    },
    getGuildInviteUrl: async () => null,
    hasCreatorWhitelistAccess: () => true,
    safeReply: async (_msg, payload) => {
      replies.push(payload);
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: '999999' },
    channel: { id: '999998' },
    content: 's.getinvite 123456789012345678',
  });

  assert.equal(replies.length, 1);
  assert.equal(replies[0].content, 'could not find or create an invite for that server');
});

test('s.stats executes and returns formatted stats with CPU percentages', async () => {
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  await handler({
    author: { bot: false, id: 'user_123' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.stats',
  });

  assert.ok(replyPayload);
  assert.match(replyPayload.content, /\*\*Bot Stats\*\*/);
  assert.match(replyPayload.content, /\*\*RAM \(heap\):\*\*/);
  assert.match(replyPayload.content, /\*\*CPU:\*\*/);
  assert.match(replyPayload.content, /\*\*WS latency:\*\*/);
  assert.match(replyPayload.content, /\*\*Uptime:\*\*/);
});

test('exit command subcommands list, add, remove, auto, and toggle work correctly', async () => {
  const config = {
    exitGuildIds: ['111111111111111111'],
    autoExitEnabled: false,
  };
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {},
    client: {
      user: { id: 'bot1' },
      ws: { ping: 10 },
      channels: { fetch: async () => null },
      guilds: {
        cache: new Map([
          ['111111111111111111', { id: '111111111111111111', name: 'Alpha Guild', leave: async () => {} }],
          ['222222222222222222', { id: '222222222222222222', name: 'Beta Guild', leave: async () => {} }],
        ]),
        fetch: async () => null,
      },
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  // list
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.exit list',
  });
  assert.match(String(replyPayload?.content || ''), /exit list/);

  // auto toggle
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.exit auto on',
  });
  assert.equal(config.autoExitEnabled, true);
  assert.match(String(replyPayload?.content || ''), /auto exit mode enabled/);

  // add
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.exit add 222222222222222222',
  });
  assert.ok(config.exitGuildIds.includes('222222222222222222'));

  // remove
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.exit remove 111111111111111111',
  });
  assert.ok(!config.exitGuildIds.includes('111111111111111111'));
});

test('developer command aliases execute their respective handlers', async () => {
  const config = {
    creatorWhitelistUserIds: ['user_wl_1'],
    guildConfigs: {
      g1: { aiDebugEnabled: true },
    },
  };
  let replyPayload = null;
  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {},
    client: {
      user: { id: 'bot1' },
      ws: { ping: 15 },
      channels: { fetch: async () => null },
      guilds: {
        cache: new Map([['g1', { id: 'g1', name: 'Current Guild' }]]),
        fetch: async () => null,
      },
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return payload;
    },
  }));

  // s.dbg show
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.dbg show',
  });
  assert.match(String(replyPayload?.content || ''), /AI Debug Information \(Current Server\)/);

  // s.wl list
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.wl list',
  });
  assert.match(String(replyPayload?.content || ''), /creator whitelist/);

  // s.whitelist list
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.whitelist list',
  });
  assert.match(String(replyPayload?.content || ''), /creator whitelist/);
});

test('s.testbot and s.tb commands validate authorization, usage, and message deletion', async () => {
  const config = {
    creatorWhitelistUserIds: ['creator'],
  };
  let replyPayload = null;
  let messageDeleted = false;

  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: (_cfg, userId) => userId === 'creator',
    pickRoast: () => 'unauthorized roast',
    client: {
      user: { id: 'bot1' },
      ws: { ping: 15 },
      channels: { fetch: async () => null },
      guilds: {
        cache: new Map([['g1', { id: 'g1', name: 'Current Guild' }]]),
        fetch: async () => null,
      },
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return {
        ...payload,
        edit: async (newPayload) => {
          replyPayload = newPayload;
          return newPayload;
        },
      };
    },
  }));

  // Unauthorized user gets roasted
  await handler({
    author: { bot: false, id: 'intruder' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.testbot some-token',
  });
  assert.equal(replyPayload?.content, 'unauthorized roast');

  // Authorized user without args gets usage help and message deletion
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.testbot',
    delete: async () => {
      messageDeleted = true;
    },
  });
  assert.equal(messageDeleted, true);
  assert.match(String(replyPayload?.content || ''), /usage: `s\.testbot <bot_token> \[guild_id\]`/);

  // s.tb alias with help keyword
  messageDeleted = false;
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.tb help',
    delete: async () => {
      messageDeleted = true;
    },
  });
  assert.equal(messageDeleted, true);
  assert.match(String(replyPayload?.content || ''), /usage: `s\.testbot <bot_token> \[guild_id\]`/);
});

test('s.testai and s.ta commands validate authorization, usage, and message deletion', async () => {
  const config = {
    creatorWhitelistUserIds: ['creator'],
  };
  let replyPayload = null;
  let messageDeleted = false;

  const handler = createMessageCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: (_cfg, userId) => userId === 'creator',
    pickRoast: () => 'unauthorized roast',
    client: {
      user: { id: 'bot1' },
      ws: { ping: 15 },
      channels: { fetch: async () => null },
      guilds: {
        cache: new Map([['g1', { id: 'g1', name: 'Current Guild' }]]),
        fetch: async () => null,
      },
    },
    safeReply: async (_msg, payload) => {
      replyPayload = payload;
      return {
        ...payload,
        edit: async (newPayload) => {
          replyPayload = newPayload;
          return newPayload;
        },
      };
    },
  }));

  // Unauthorized user gets roasted
  await handler({
    author: { bot: false, id: 'intruder' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.testai',
  });
  assert.equal(replyPayload?.content, 'unauthorized roast');

  // Authorized user with help keyword gets usage and message deletion
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.testai help',
    delete: async () => {
      messageDeleted = true;
    },
  });
  assert.equal(messageDeleted, true);
  assert.match(String(replyPayload?.content || ''), /usage: `s\.testai`/);

  // s.ta alias with help keyword
  messageDeleted = false;
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.ta help',
    delete: async () => {
      messageDeleted = true;
    },
  });
  assert.equal(messageDeleted, true);
  assert.match(String(replyPayload?.content || ''), /usage: `s\.testai`/);

  // s.testmsg alias with help keyword
  messageDeleted = false;
  await handler({
    author: { bot: false, id: 'creator' },
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    content: 's.testmsg help',
    delete: async () => {
      messageDeleted = true;
    },
  });
  assert.equal(messageDeleted, true);
  assert.match(String(replyPayload?.content || ''), /usage: `s\.testai`/);
});
