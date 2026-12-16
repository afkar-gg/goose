const test = require('node:test');
const assert = require('node:assert/strict');
const { _private } = require('../src/bot');
const { createInferenceProviderSubsystem } = require('../src/services/inferenceProviderSubsystem');

const { notifyCreatorLowCredits, dmCreatorAlert, notifyAiRateLimitHalfway } = _private;

test('notifyCreatorLowCredits sends direct message to creator for depleted key', async () => {
  const dmSent = [];
  const mockClient = {
    users: {
      fetch: async (userId) => {
        if (userId === '100000000000000099') {
          return {
            id: userId,
            send: async (content) => {
              dmSent.push({ userId, content: content.content });
              return { id: 'msg-1' };
            },
          };
        }
        return null;
      },
    },
  };

  const result = await notifyCreatorLowCredits(mockClient, { creatorUserId: '100000000000000099' }, {
    keyMasked: 'gsk_****',
    keyRaw: 'gsk_secret_1234567890',
    guild: { name: 'Test Guild' },
    reason: 'depleted',
  });

  assert.strictEqual(result, true);
  assert.strictEqual(dmSent.length, 1);
  assert.strictEqual(dmSent[0].userId, '100000000000000099');
  assert.ok(dmSent[0].content.includes('key ran out of credits'));
  assert.ok(!dmSent[0].content.includes('gsk_secret_1234567890'));
  assert.ok(dmSent[0].content.includes('Server: Test Guild'));
});

test('notifyCreatorLowCredits sends direct message to creator for rate-limited key', async () => {
  const dmSent = [];
  const mockClient = {
    users: {
      fetch: async (userId) => {
        if (userId === 'custom_creator') {
          return {
            id: userId,
            send: async (content) => {
              dmSent.push({ userId, content: content.content });
              return { id: 'msg-2' };
            },
          };
        }
        return null;
      },
    },
  };

  const config = { creatorUserId: 'custom_creator' };
  const result = await notifyCreatorLowCredits(mockClient, config, {
    keyMasked: 'hf_****',
    keyRaw: 'hf_secret_key_123',
    guild: { name: 'Dev Server' },
    reason: 'rate_limited',
  });

  assert.strictEqual(result, true);
  assert.strictEqual(dmSent.length, 1);
  assert.strictEqual(dmSent[0].userId, 'custom_creator');
  assert.ok(dmSent[0].content.includes('key is rate limited'));
  assert.ok(!dmSent[0].content.includes('hf_secret_key_123'));
  assert.ok(dmSent[0].content.includes('Server: Dev Server'));
});

test('notifyCreatorLowCredits never posts or pings in a channel', async () => {
  const channelSent = [];
  const dmSent = [];
  const mockClient = {
    channels: {
      fetch: async () => ({
        isTextBased: () => true,
        send: async (payload) => {
          channelSent.push(payload);
          return { id: 'alert-msg' };
        },
      }),
    },
    users: {
      fetch: async (userId) => ({
        id: userId,
        send: async (payload) => {
          dmSent.push(payload);
          return { id: 'dm-msg' };
        },
      }),
    },
  };

  const result = await notifyCreatorLowCredits(mockClient, { creatorUserId: '100000000000000099' }, {
    keyMasked: 'gsk_****',
    provider: 'groq',
    guild: { id: '42', name: 'Main Guild' },
  });

  assert.strictEqual(result, true);
  assert.strictEqual(channelSent.length, 0);
  assert.strictEqual(dmSent.length, 1);
  assert.doesNotMatch(dmSent[0].content, /<@/);
  assert.deepStrictEqual(dmSent[0].allowedMentions, { parse: [] });
  assert.ok(dmSent[0].content.includes('groq key ran out of credits'));
  assert.ok(dmSent[0].content.includes('Server: Main Guild (42)'));
});

test('inferenceProviderSubsystem sends debounced creator DMs on rate limits for Groq, HuggingFace, and Gemini', async () => {
  const alerts = [];
  const config = {
    groqApiKeys: ['gsk_key_1'],
    groqKeyUsage: {},
    geminiApiKeys: ['gem_key_1'],
    geminiKeyUsage: {},
    hfApiKeys: ['hf_key_1'],
    hfKeyUsage: {},
  };

  const subsystem = createInferenceProviderSubsystem({
    config,
    client: { id: 'client-1' },
    maskApiKey: (k) => `${k.slice(0, 3)}_***`,
    saveConfig: () => {},
    resolveGroqRetryAfterMs: () => 10_000,
    notifyCreatorLowCredits: async (_client, payload) => {
      alerts.push(payload);
      return true;
    },
  });

  // Groq rate limit
  subsystem.markGroqKeyRateLimited('gsk_key_1', { retryAfterMs: 10_000 }, { guild: { name: 'G Guild' } });
  subsystem.markGroqKeyRateLimited('gsk_key_1', { retryAfterMs: 10_000 }, { guild: { name: 'G Guild' } });
  await new Promise((r) => setImmediate(r));

  assert.strictEqual(alerts.filter((a) => a.provider === 'groq').length, 1);
  assert.strictEqual(alerts[0].reason, 'rate_limited');

  // HuggingFace rate limit
  subsystem.markHfKeyRateLimited('hf_key_1', { retryAfterMs: 10_000 }, { guild: { name: 'C Guild' } });
  subsystem.markHfKeyRateLimited('hf_key_1', { retryAfterMs: 10_000 }, { guild: { name: 'C Guild' } });
  await new Promise((r) => setImmediate(r));

  assert.strictEqual(alerts.filter((a) => a.provider === 'huggingface').length, 1);

  // Gemini rate limit
  subsystem.markGeminiKeyRateLimited('gem_key_1', { retryAfterMs: 10_000 }, { guild: { name: 'Gem Guild' } });
  subsystem.markGeminiKeyRateLimited('gem_key_1', { retryAfterMs: 10_000 }, { guild: { name: 'Gem Guild' } });
  await new Promise((r) => setImmediate(r));

  assert.strictEqual(alerts.filter((a) => a.provider === 'gemini').length, 1);

  // Gemini daily quota exhaustion applies a long cooldown, not the short retryAfter
  const { readGeminiUsageStats } = subsystem;
  assert.ok(readGeminiUsageStats('gem_key_1').blockedUntilAt <= Date.now() + 45_000);
  subsystem.markGeminiKeyRateLimited('gem_key_1', {
    status: 429,
    body: '{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED"}}',
  }, { guild: { name: 'Gem Guild' } });
  const quotaRecord = readGeminiUsageStats('gem_key_1');
  assert.ok(quotaRecord.blockedUntilAt > Date.now() + 5 * 60 * 1000);

  // HuggingFace rate limit
  subsystem.markHfKeyRateLimited('hf_key_1', { retryAfterMs: 10_000 }, { guild: { name: 'HF Guild' } });
  subsystem.markHfKeyRateLimited('hf_key_1', { retryAfterMs: 10_000 }, { guild: { name: 'HF Guild' } });
  await new Promise((r) => setImmediate(r));

  assert.strictEqual(alerts.filter((a) => a.provider === 'huggingface').length, 1);

  // Clear Groq rate limit and trigger again
  config.groqKeyUsage.gsk_key_1.blockedUntilAt = Date.now() - 1;
  subsystem.clearGroqKeyRateLimitIfExpired('gsk_key_1');
  subsystem.markGroqKeyRateLimited('gsk_key_1', { retryAfterMs: 10_000 }, { guild: { name: 'G Guild 2' } });
  await new Promise((r) => setImmediate(r));

  assert.strictEqual(alerts.filter((a) => a.provider === 'groq').length, 2);
});

test('dmCreatorAlert and notifyAiRateLimitHalfway send details by DM without pinging', async () => {
  const channelSent = [];
  const dmSent = [];
  const mockClient = {
    channels: {
      fetch: async () => ({
        isTextBased: () => true,
        send: async (msg) => {
          channelSent.push(msg);
          return { id: 'sent-1' };
        },
      }),
    },
    users: {
      fetch: async () => ({
        send: async (msg) => {
          dmSent.push(msg);
          return { id: 'dm-1' };
        },
      }),
    },
  };

  const config = { creatorUserId: 'owner', globalLogChannelId: 'global_log_channel' };
  const alertRes = await dmCreatorAlert(mockClient, config, {
    guild: { name: 'Test Guild' },
    text: 'all groq keys exhausted',
  });
  assert.strictEqual(alertRes, true);
  assert.ok(dmSent[0].content.includes('all groq keys exhausted'));
  assert.ok(dmSent[0].content.includes('Server: Test Guild'));

  const halfwayRes = await notifyAiRateLimitHalfway(mockClient, config, {
    message: { guild: { name: 'Test Guild' }, author: { id: 'user_123', tag: 'user#1' }, channel: { id: 'chan_99' } },
    count: 15,
    limit: 30,
  });
  assert.strictEqual(halfwayRes, true);
  assert.strictEqual(channelSent.length, 0);
  assert.strictEqual(dmSent.length, 2);
  assert.ok(dmSent[1].content.includes('AI rate limit halfway: user#1 (user_123)'));
  assert.ok(dmSent.every((msg) => !/<@/.test(msg.content)));
});
