const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSlashCommands } = require('../src/discord/slashRegistry');
const { createInteractionCreateHandler } = require('../src/discord/interactionCreateHandler');

// Discord rejects the entire bulk registration when a single name is invalid,
// which silently removes every newly added command from the server.
const DISCORD_NAME_RE = /^[-_\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;

test('Translate-Message context menu is registered as a message command (type 3)', () => {
  const json = buildSlashCommands().map((c) => c.toJSON());
  const menu = json.find((c) => c.name === 'Translate-Message');
  assert.ok(menu, 'context menu command missing');
  assert.equal(menu.type, 3);
});

test('every registered command name is valid for the Discord API', () => {
  const invalid = buildSlashCommands()
    .map((c) => c.toJSON().name)
    .filter((name) => !DISCORD_NAME_RE.test(name));
  assert.deepEqual(invalid, [], `Discord would reject these command names: ${invalid.join(', ')}`);
});

test('Translate-Message context menu translates the right-clicked message', async () => {
  const calls = [];
  const handler = createInteractionCreateHandler({
    TOKEN: 'token',
    client: { guilds: { fetch: async () => null } },
    config: {},
    getGuildConfig: () => ({ prefix: 's.' }),
    DEFAULT_PREFIX: 's.',
    isUserAiBlacklisted: () => false,
    callAiInference: async (args) => {
      calls.push(args);
      return { ok: true, text: 'halo dunia' };
    },
    sendWithMentionReview: async () => ({ reviewed: false, sent: true }),
    allowedMentionsSafe: () => ({}),
    pickRoast: () => 'no',
    neutralizeMentions: (v) => v,
    hasCreatorWhitelistAccess: () => false,
    CREATOR_USER_ID: 'creator',
    pendingApiListPanels: new Map(),
    pendingServerInventoryPanels: new Map(),
  });

  const deferred = [];
  const replies = [];
  await handler({
    isButton: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => false,
    isMessageContextMenuCommand: () => true,
    commandName: 'Translate-Message',
    guildId: 'g1',
    guild: { id: 'g1' },
    channel: { id: 'c1', isTextBased: () => true, send: async () => ({ id: 'm1' }) },
    user: { id: 'u1', tag: 'user#0001' },
    locale: 'id-ID',
    targetMessage: { content: 'what is up', embeds: [] },
    deferReply: async (opts) => { deferred.push(opts); },
    reply: async (p) => { replies.push(p); },
    editReply: async () => {},
    followUp: async () => ({}),
  });

  assert.deepEqual(deferred, [{ ephemeral: true }], 'translation must be ephemeral');
  assert.equal(calls.length, 1, 'AI inference should run once');

  const prompt = JSON.stringify(calls[0].messages);
  assert.match(prompt, /what is up/, 'source text should reach the AI');
  assert.match(prompt, /Indonesian/i, 'should target the clicker Discord language');
  assert.equal(replies.length, 1, 'should reply exactly once');
  assert.match(JSON.stringify(replies[0]), /what is up/);
});

test('Translate-Message context menu ignores textless messages', async () => {
  let aiCalls = 0;
  let replyPayload = null;
  const handler = createInteractionCreateHandler({
    TOKEN: 'token',
    client: { guilds: { fetch: async () => null } },
    config: {},
    getGuildConfig: () => ({ prefix: 's.' }),
    DEFAULT_PREFIX: 's.',
    isUserAiBlacklisted: () => false,
    callAiInference: async () => { aiCalls += 1; return { ok: true, text: 'x' }; },
    sendWithMentionReview: async () => ({ reviewed: false, sent: true }),
    allowedMentionsSafe: () => ({}),
    pickRoast: () => 'no',
    neutralizeMentions: (v) => v,
    hasCreatorWhitelistAccess: () => false,
    CREATOR_USER_ID: 'creator',
    pendingApiListPanels: new Map(),
    pendingServerInventoryPanels: new Map(),
  });

  await handler({
    isButton: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => false,
    isMessageContextMenuCommand: () => true,
    commandName: 'Translate-Message',
    guildId: 'g1',
    guild: { id: 'g1' },
    channel: { id: 'c1', isTextBased: () => true, send: async () => ({ id: 'm1' }) },
    user: { id: 'u1', tag: 'user#0001' },
    locale: 'en-US',
    targetMessage: { content: '   ', embeds: [] },
    deferReply: async () => { throw new Error('should not defer'); },
    reply: async (p) => { replyPayload = p; },
    editReply: async () => {},
    followUp: async () => ({}),
  });

  assert.equal(aiCalls, 0, 'should not call the AI for an empty message');
  assert.match(String(replyPayload?.content || ''), /no text to translate/i);
});
