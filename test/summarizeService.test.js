const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SUMMARIZE_COOLDOWN_MS,
  summarizeCooldownStore,
  checkSummarizeCooldown,
  markSummarizeCooldown,
  clearSummarizeCooldown,
  pruneSummarizeCooldownStore,
  buildSummarizePrompt,
  formatMessagesForSummary,
  executeSummarize,
} = require('../src/services/summarizeService');

test('checkSummarizeCooldown enforces 60m cooldown for regular users', () => {
  const userId = 'user_12345';
  clearSummarizeCooldown(userId);

  let check = checkSummarizeCooldown(userId, false);
  assert.equal(check.allowed, true);

  markSummarizeCooldown(userId);

  check = checkSummarizeCooldown(userId, false);
  assert.equal(check.allowed, false);
  assert.ok(check.remainingMs > 0 && check.remainingMs <= SUMMARIZE_COOLDOWN_MS);

  clearSummarizeCooldown(userId);
});

test('checkSummarizeCooldown bypasses 60m cooldown for creator whitelist users', () => {
  const creatorId = 'creator_999';
  markSummarizeCooldown(creatorId);

  const check = checkSummarizeCooldown(creatorId, true);
  assert.equal(check.allowed, true);

  clearSummarizeCooldown(creatorId);
});

test('formatMessagesForSummary formats array of messages cleanly', () => {
  const mockMessages = [
    { author: { displayName: 'Alice' }, content: 'Hello team!' },
    { author: { username: 'Bob' }, content: 'Hey Alice', attachments: { size: 1 } },
  ];

  const formatted = formatMessagesForSummary(mockMessages);
  assert.equal(formatted.length, 2);
  assert.equal(formatted[0], 'Alice: Hello team!');
  assert.equal(formatted[1], 'Bob: Hey Alice [1 attachment(s)]');
});

test('buildSummarizePrompt creates system and user prompts without emojis except goose', () => {
  const lines = ['User1: hi', 'User2: hello'];
  const { systemPrompt, userPrompt } = buildSummarizePrompt(lines);
  assert.match(systemPrompt, /Do NOT include any emojis/);
  assert.match(systemPrompt, /goose emoji 🪿/);
  assert.match(userPrompt, /User1: hi/);
});

test('executeSummarize executes full flow and sends to DM with preserved newlines and goose header', async () => {
  const mockUser = {
    id: 'user_test_dm',
    receivedDm: null,
    async send(text) {
      this.receivedDm = text;
      return true;
    },
  };

  const mockChannel = {
    name: 'general',
    guild: { name: 'Test Guild' },
    messages: {
      async fetch() {
        return new Map([
          ['1', { author: { displayName: 'User1' }, content: 'Discussion topic 1' }],
          ['2', { author: { displayName: 'User2' }, content: 'Discussion response 1' }],
        ]);
      },
    },
  };

  const mockAiCall = async () => '### Key Points\n- Point 1: Main discussion 📌\n- Point 2: Goose point 🪿\n\n### Conclusion\nSummary done.';

  clearSummarizeCooldown(mockUser.id);

  const res = await executeSummarize({
    user: mockUser,
    channel: mockChannel,
    config: {},
    hasCreatorWhitelistAccess: () => false,
    limit: 50,
    callAiInference: mockAiCall,
  });

  assert.equal(res.ok, true);
  assert.equal(res.sentToDm, true);
  assert.match(mockUser.receivedDm, /🪿 \*\*Conversation Summary for #general\*\* in \*\*Test Guild\*\*/);
  assert.match(mockUser.receivedDm, /### Key Points\n- Point 1: Main discussion\n- Point 2: Goose point 🪿\n\n### Conclusion\nSummary done\./);

  clearSummarizeCooldown(mockUser.id);
});

test('executeSummarize chunks long DM summaries exceeding length threshold', async () => {
  const sentChunks = [];
  const mockUser = {
    id: 'user_test_long_dm',
    async send(text) {
      sentChunks.push(text);
      return true;
    },
  };

  const mockChannel = {
    name: 'long-chat',
    messages: {
      async fetch() {
        return new Map([
          ['1', { author: { displayName: 'User1' }, content: 'Hello' }],
        ]);
      },
    },
  };

  // Generate long text > 2000 chars
  const longSummary = Array.from({ length: 50 }, (_, i) => `- Item ${i + 1}: ${'A'.repeat(50)}`).join('\n');
  const mockAiCall = async () => longSummary;

  clearSummarizeCooldown(mockUser.id);

  const res = await executeSummarize({
    user: mockUser,
    channel: mockChannel,
    config: {},
    hasCreatorWhitelistAccess: () => false,
    limit: 50,
    callAiInference: mockAiCall,
  });

  assert.equal(res.ok, true);
  assert.equal(res.sentToDm, true);
  assert.ok(sentChunks.length > 1);
  for (const chunk of sentChunks) {
    assert.ok(chunk.length <= 1900);
  }

  clearSummarizeCooldown(mockUser.id);
});

test('checkSummarizeCooldown deletes expired entry from memory store', () => {
  const userId = 'user_expired_1';
  // Insert timestamp 25 hours ago
  summarizeCooldownStore.set(userId, Date.now() - (SUMMARIZE_COOLDOWN_MS + 3600_000));
  assert.equal(summarizeCooldownStore.has(userId), true);

  const check = checkSummarizeCooldown(userId, false);
  assert.equal(check.allowed, true);
  // Entry should be deleted from memory
  assert.equal(summarizeCooldownStore.has(userId), false);
});

test('pruneSummarizeCooldownStore purges all expired entries from memory store', () => {
  const user1 = 'user_prune_active';
  const user2 = 'user_prune_expired';
  const now = Date.now();

  summarizeCooldownStore.set(user1, now);
  summarizeCooldownStore.set(user2, now - (SUMMARIZE_COOLDOWN_MS + 1000));

  const pruned = pruneSummarizeCooldownStore(now);
  assert.ok(pruned >= 1);
  assert.equal(summarizeCooldownStore.has(user1), true);
  assert.equal(summarizeCooldownStore.has(user2), false);

  clearSummarizeCooldown(user1);
});
