const test = require('node:test');
const assert = require('node:assert/strict');

const { handleAiMessageTriggers } = require('../src/ai/aiMessageHandler');

function buildBaseDeps(overrides = {}) {
  return {
    runAiChat: async () => {},
    replyTargetTracker: { has: () => false },
    fetchReferenceMessage: async () => null,
    detectDangerousMentions: () => ({ dangerous: false }),
    hasMediaAttachment: () => false,
    getRandomTriggerProbabilityForGuild: () => 0,
    isLikelyModerationCommandText: () => false,
    isUserAiBlacklisted: () => false,
    aiRateLimitBuckets: new Map(),
    addToUserBucket: () => ({ ok: true }),
    safeReply: async () => null,
    allowedMentionsSafe: () => ({}),
    hasModPermission: () => false,
    AI_RATE_LIMIT_PER_MINUTE: 20,
    AI_RATE_LIMIT_PING_ONLY_PER_MINUTE: 5,
    ...overrides,
  };
}

function channelWithSend(canSend = true) {
  return {
    type: 0,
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

test('dm trigger runs orchestrator and stops further processing', async () => {
  let calls = 0;
  const message = {
    guild: null,
    content: 'hello',
    author: { id: 'u1', bot: false },
    channel: { type: 1 },
  };

  const res = await handleAiMessageTriggers({
    message,
    prefix: 's.',
    isGuildMessage: false,
    guildCfg: null,
    config: {},
    client: { user: { id: 'bot1' } },
    ...buildBaseDeps({
      runAiChat: async () => {
        calls += 1;
      },
    }),
  });

  assert.equal(calls, 1);
  assert.equal(res.stopProcessing, true);
});

test('guild trigger respects blacklist and skips orchestration', async () => {
  let calls = 0;
  const message = {
    guild: { id: 'g1' },
    content: '<@bot1>',
    author: { id: 'u1', bot: false },
    mentions: { has: (id) => id === 'bot1' },
    reference: null,
    channel: channelWithSend(),
  };

  const res = await handleAiMessageTriggers({
    message,
    prefix: 's.',
    isGuildMessage: true,
    guildCfg: {},
    config: {},
    client: { user: { id: 'bot1' } },
    ...buildBaseDeps({
      runAiChat: async () => {
        calls += 1;
      },
      isUserAiBlacklisted: () => true,
    }),
  });

  assert.equal(calls, 0);
  assert.equal(res.stopProcessing, true);
});

test('bot author trigger only runs when explicitly allowed and replying to bot', async () => {
  let calls = 0;
  const message = {
    guild: { id: 'g1' },
    content: 'bot reply',
    author: { id: 'otherbot', bot: true },
    mentions: { has: () => false },
    reference: { messageId: 'tracked-reply' },
    channel: channelWithSend(),
  };

  const blocked = await handleAiMessageTriggers({
    message,
    prefix: 's.',
    isGuildMessage: true,
    guildCfg: {},
    config: {},
    client: { user: { id: 'bot1' } },
    ...buildBaseDeps({
      replyTargetTracker: { has: (id) => id === 'tracked-reply' },
      runAiChat: async () => {
        calls += 1;
      },
    }),
  });

  const allowed = await handleAiMessageTriggers({
    message,
    prefix: 's.',
    isGuildMessage: true,
    guildCfg: {},
    config: {},
    client: { user: { id: 'bot1' } },
    ...buildBaseDeps({
      replyTargetTracker: { has: (id) => id === 'tracked-reply' },
      runAiChat: async () => {
        calls += 1;
      },
    }),
    allowBotAuthorReplyToBot: true,
  });

  assert.equal(blocked.stopProcessing, true);
  assert.equal(allowed.stopProcessing, false);
  assert.equal(calls, 1);
});

test('guild trigger skips orchestration when bot cannot send in channel', async () => {
  let calls = 0;
  const message = {
    guild: { id: 'g1' },
    content: '<@bot1>',
    author: { id: 'u1', bot: false },
    mentions: { has: (id) => id === 'bot1' },
    reference: null,
    channel: channelWithSend(false),
  };

  const res = await handleAiMessageTriggers({
    message,
    prefix: 's.',
    isGuildMessage: true,
    guildCfg: {},
    config: {},
    client: { user: { id: 'bot1' } },
    ...buildBaseDeps({
      runAiChat: async () => {
        calls += 1;
      },
    }),
  });

  assert.equal(calls, 0);
  assert.equal(res.stopProcessing, true);
});

test('guild random trigger skips orchestration when bot cannot send in channel', async () => {
  let calls = 0;
  const message = {
    guild: { id: 'g1' },
    content: 'ambient channel message',
    author: { id: 'u1', bot: false },
    mentions: { has: () => false },
    reference: null,
    channel: channelWithSend(false),
  };

  const res = await handleAiMessageTriggers({
    message,
    prefix: 's.',
    isGuildMessage: true,
    guildCfg: {},
    config: {},
    client: { user: { id: 'bot1' } },
    ...buildBaseDeps({
      getRandomTriggerProbabilityForGuild: () => 1,
      runAiChat: async () => {
        calls += 1;
      },
    }),
  });

  assert.equal(calls, 0);
  assert.equal(res.stopProcessing, true);
});

test('guild trigger invokes notifyAiRateLimitHalfway safely even if it returns undefined', async () => {
  let notified = false;
  let chatRun = false;
  const message = {
    guild: { id: 'g1' },
    content: '<@bot1> hello',
    author: { id: 'u1', bot: false },
    mentions: { has: (id) => id === 'bot1' },
    reference: null,
    channel: channelWithSend(true),
  };

  const res = await handleAiMessageTriggers({
    message,
    prefix: 's.',
    isGuildMessage: true,
    guildCfg: {},
    config: {},
    client: { user: { id: 'bot1' } },
    ...buildBaseDeps({
      addToUserBucket: () => ({ ok: true, count: 10, halfwayReached: true }),
      notifyAiRateLimitHalfway: () => {
        notified = true;
        return undefined; // sync function returning undefined
      },
      runAiChat: async () => {
        chatRun = true;
      },
    }),
  });

  assert.equal(notified, true);
  assert.equal(chatRun, true);
  assert.equal(res.stopProcessing, false);
});

test('dm trigger with replied message sets isRandomTrigger false and triggerReason reply', async () => {
  let capturedContext = null;
  const message = {
    guild: null,
    content: 'yes please',
    author: { id: 'u1', bot: false },
    channel: { type: 1 },
    reference: { messageId: 'prev-bot-msg' },
  };

  const res = await handleAiMessageTriggers({
    message,
    prefix: 's.',
    isGuildMessage: false,
    guildCfg: null,
    config: {},
    client: { user: { id: 'bot1' } },
    ...buildBaseDeps({
      fetchReferenceMessage: async () => ({
        id: 'prev-bot-msg',
        content: 'do you want apple?',
        author: { id: 'bot1', bot: true, tag: 'Goose#9289' },
      }),
      runAiChat: async (msg, ctx) => {
        capturedContext = ctx;
      },
    }),
  });

  assert.equal(res.stopProcessing, true);
  assert.ok(capturedContext);
  assert.equal(capturedContext.isRandomTrigger, false);
  assert.equal(capturedContext.triggerReason, 'reply');
  assert.equal(capturedContext.repliedText, 'do you want apple?');
  assert.equal(capturedContext.repliedAuthorId, 'bot1');
  assert.equal(capturedContext.repliedAuthorIsBot, true);
});
