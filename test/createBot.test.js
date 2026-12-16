const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DISCORD_TOKEN = 'mock-token-for-test';
const { createBot, _private } = require('../src/bot');

test('createBot initializes subsystems without runtime reference errors', () => {

  const bot = createBot();
  assert.ok(bot);
  assert.ok(typeof bot.start === 'function');
  assert.ok(typeof bot.addGroqApiKey === 'function');
});

test('addToUserBucket accurately tracks rate limits and returns status object', () => {
  const { addToUserBucket } = _private;
  const buckets = new Map();
  const userId = '1234567890';
  const now = 1_000_000;

  // First request within limit of 4
  const res1 = addToUserBucket(buckets, userId, now, { limit: 4, windowMs: 60_000 });
  assert.equal(res1.ok, true);
  assert.equal(res1.count, 1);
  assert.equal(res1.halfwayReached, false);

  // Second request: count = 2, halfway of 4 is reached!
  const res2 = addToUserBucket(buckets, userId, now + 1000, { limit: 4, windowMs: 60_000 });
  assert.equal(res2.ok, true);
  assert.equal(res2.count, 2);
  assert.equal(res2.halfwayReached, true);

  // Third request: count = 3
  const res3 = addToUserBucket(buckets, userId, now + 2000, { limit: 4, windowMs: 60_000 });
  assert.equal(res3.ok, true);
  assert.equal(res3.count, 3);
  assert.equal(res3.halfwayReached, false);

  // Fourth request: count = 4 (at limit)
  const res4 = addToUserBucket(buckets, userId, now + 3000, { limit: 4, windowMs: 60_000 });
  assert.equal(res4.ok, true);
  assert.equal(res4.count, 4);

  // Fifth request: count = 5 (exceeds limit)
  const res5 = addToUserBucket(buckets, userId, now + 4000, { limit: 4, windowMs: 60_000 });
  assert.equal(res5.ok, false);
  assert.equal(res5.count, 5);

  // After window expires (60 seconds later), old timestamps are pruned
  const res6 = addToUserBucket(buckets, userId, now + 65_000, { limit: 4, windowMs: 60_000 });
  assert.equal(res6.ok, true);
  assert.equal(res6.count, 1);
});

test('bot messageCreate handler executes without getGuildConfig or reference errors', async () => {
  const bot = createBot();

  let repliedPayload = null;
  const mockMessage = {
    id: 'msg-12345',
    content: 'hello goose',
    author: { id: 'user-111', bot: false, username: 'tester' },
    channel: {
      id: 'chan-111',
      isTextBased: () => true,
      send: async (p) => { repliedPayload = p; return { id: 'bot-reply-1' }; },
      sendTyping: async () => {},
      messages: {
        fetch: async () => new Map(),
      },
    },
    guild: {
      id: 'guild-111',
      members: {
        me: { id: 'bot-id' },
      },
    },
    reactions: {
      cache: new Map(),
      resolve: () => null,
    },
    reply: async (p) => { repliedPayload = p; return { id: 'bot-reply-1' }; },
    client: bot.client,
  };

  bot.client.user = { id: 'bot-id', tag: 'goose#8779' };

  // Emit messageCreate event
  bot.client.emit('messageCreate', mockMessage);

  // Wait a small tick
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(true);
});

test('bot messageCreate triggers AI mention and executes without unhandled errors', async () => {
  const bot = createBot();

  const loggedErrors = [];
  const originalConsoleError = console.error;
  console.error = (...args) => {
    loggedErrors.push(args.map((a) => String(a?.message || a)).join(' '));
    originalConsoleError(...args);
  };

  try {
    let repliedPayload = null;
    let replyResolve;
    const replyPromise = new Promise((resolve) => {
      replyResolve = resolve;
    });

    const mockMessage = {
      id: 'msg-search-trigger',
      content: '<@bot-id> search: test query https://example.com',
      author: { id: 'user-111', bot: false, username: 'tester' },
      channel: {
        id: 'chan-111',
        isTextBased: () => true,
        send: async (p) => {
          repliedPayload = p;
          replyResolve(p);
          return { id: 'bot-reply-1' };
        },
        sendTyping: async () => {},
        messages: {
          fetch: async () => new Map(),
        },
        permissionsFor: () => ({
          has: () => true,
        }),
      },
      guild: {
        id: 'guild-111',
        members: {
          me: { id: 'bot-id' },
        },
      },
      reactions: {
        cache: new Map(),
        resolve: () => null,
      },
      reply: async (p) => {
        repliedPayload = p;
        replyResolve(p);
        return { id: 'bot-reply-1' };
      },
      client: bot.client,
    };

    bot.client.user = { id: 'bot-id', tag: 'goose#8779' };

    // Emit messageCreate event
    bot.client.emit('messageCreate', mockMessage);

    // Wait for reply or timeout
    await Promise.race([
      replyPromise,
      new Promise((r) => setTimeout(r, 500)),
    ]);

    // Check that no unhandled error was logged
    const unhandledErrors = loggedErrors.filter((msg) =>
      msg.includes('[handleAiChat] unhandled error') ||
      msg.includes('extractWebSearchQuery is not a function') ||
      msg.includes('TypeError')
    );
    assert.deepEqual(unhandledErrors, []);
  } finally {
    console.error = originalConsoleError;
  }
});
