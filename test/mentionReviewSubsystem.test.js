const test = require('node:test');
const assert = require('node:assert/strict');

const { createMentionReviewSubsystem } = require('../src/discord/mentionReviewSubsystem');

function buildDeps(overrides = {}) {
  return {
    client: {
      guilds: {
        fetch: async () => ({ id: 'g1', name: 'Guild 1' }),
      },
      channels: {
        fetch: async () => null,
      },
    },
    config: {},
    getGuildConfig: () => ({ logChannelId: null }),
    retry: async (fn) => fn(),
    detectDangerousMentions: () => ({ dangerous: false, hasEveryone: false, hasHere: false, roleIds: [] }),
    allowedMentionsSafe: () => ({}),
    allowedMentionsAiReplyPing: () => ({}),
    allowedMentionsApproved: () => ({}),
    hasModPermission: () => false,
    CREATOR_USER_ID: 'creator',
    buildMentionReviewRow: () => ({}),
    buildMentionReviewEmbedForScope: () => ({}),
    ...overrides,
  };
}

test('non-mod non-creator cannot approve/reject mention review', async () => {
  const subsystem = createMentionReviewSubsystem(buildDeps({
    hasModPermission: () => false,
  }));

  subsystem.pendingMentionReviews.set('r1', {
    id: 'r1',
    guildId: 'g1',
    targetChannelId: 'c1',
    replyToMessageId: null,
    requestedById: 'u2',
    requestedByTag: 'u2#0001',
    source: 'say',
    content: 'hello',
    mentionUserIds: [],
    expiresAt: Date.now() + 60_000,
  });

  let replyPayload = null;
  const handled = await subsystem.handleButtonInteraction({
    customId: 'mentionReview:reject:r1',
    user: { id: 'u1', tag: 'u1#0001' },
    memberPermissions: {},
    member: {},
    reply: async (payload) => {
      replyPayload = payload;
    },
  });

  assert.equal(handled, true);
  assert.equal(String(replyPayload?.content || ''), 'You are not allowed to approve/reject.');
});

test('creator can approve/reject mention review without mod permission', async () => {
  const subsystem = createMentionReviewSubsystem(buildDeps({
    hasModPermission: () => false,
    CREATOR_USER_ID: 'creator-id',
  }));

  subsystem.pendingMentionReviews.set('r2', {
    id: 'r2',
    guildId: 'g1',
    targetChannelId: 'c1',
    replyToMessageId: null,
    requestedById: 'u2',
    requestedByTag: 'u2#0001',
    source: 'say',
    content: 'hello',
    mentionUserIds: [],
    expiresAt: Date.now() + 60_000,
  });

  let replyPayload = null;
  const handled = await subsystem.handleButtonInteraction({
    customId: 'mentionReview:reject:r2',
    user: { id: 'creator-id', tag: 'creator#0001' },
    memberPermissions: {},
    member: {},
    reply: async (payload) => {
      replyPayload = payload;
    },
  });

  assert.equal(handled, true);
  assert.equal(String(replyPayload?.content || ''), 'Rejected.');
});

test('ai no-mentions approval path sends dangerous mention text directly with safe allowed mentions', async () => {
  let sentPayload = null;
  let reviewRequested = false;
  const subsystem = createMentionReviewSubsystem(buildDeps({
    getGuildConfig: () => ({
      logChannelId: 'log1',
    }),
    detectDangerousMentions: () => ({
      dangerous: true,
      hasEveryone: true,
      hasHere: false,
      roleIds: ['123456'],
    }),
    buildMentionReviewRow: () => {
      reviewRequested = true;
      return {};
    },
  }));

  const result = await subsystem.sendWithMentionReview({
    guild: {
      id: 'g1',
      channels: {
        fetch: async () => ({
          id: 'log1',
          isTextBased: () => true,
          send: async () => {
            reviewRequested = true;
            return { id: 'review1' };
          },
        }),
      },
    },
    requestedBy: { id: 'u1', tag: 'u1#0001' },
    channel: {
      id: 'c1',
      send: async (payload) => {
        sentPayload = payload;
        return { id: 'sent1' };
      },
    },
    replyToMessageId: 'm1',
    content: '@everyone <@&123456> hello',
    source: 'ai',
    noMentionsOnApprove: true,
    allowedMentions: {
      parse: [],
      roles: [],
      users: [],
      repliedUser: true,
    },
  });

  assert.deepEqual(result, {
    sent: true,
    reviewed: false,
    messageId: 'sent1',
  });
  assert.equal(reviewRequested, false);
  assert.equal(sentPayload.content, '@everyone <@&123456> hello');
  assert.deepEqual(sentPayload.allowedMentions, {
    parse: [],
    roles: [],
    users: [],
    repliedUser: true,
  });
  assert.deepEqual(sentPayload.reply, { messageReference: 'm1', failIfNotExists: false });
});

test('detectDangerousMentions detects @everyone, @here, and role mentions accurately', () => {
  const { detectDangerousMentions } = require('../src/discord/mentionReviewSubsystem');
  assert.equal(typeof detectDangerousMentions, 'function');

  const res1 = detectDangerousMentions('hello world');
  assert.equal(res1.dangerous, false);
  assert.equal(res1.hasEveryone, false);
  assert.equal(res1.hasHere, false);
  assert.deepEqual(res1.roleIds, []);

  const res2 = detectDangerousMentions('hey @everyone look at this');
  assert.equal(res2.dangerous, true);
  assert.equal(res2.hasEveryone, true);

  const res3 = detectDangerousMentions('hey @here check <@&987654321>');
  assert.equal(res3.dangerous, true);
  assert.equal(res3.hasHere, true);
  assert.deepEqual(res3.roleIds, ['987654321']);
});

test('createMentionReviewSubsystem uses safe defaults and sends message when dangerous is false', async () => {
  let sentPayload = null;
  const subsystem = createMentionReviewSubsystem({
    client: {
      guilds: { fetch: async () => null },
      channels: { fetch: async () => null },
    },
  });

  const res = await subsystem.sendWithMentionReview({
    guild: { id: 'g1' },
    channel: {
      id: 'c1',
      send: async (p) => {
        sentPayload = p;
        return { id: 'sent-safe' };
      },
    },
    content: 'safe hello',
    source: 'ai',
  });

  assert.equal(res.sent, true);
  assert.equal(res.reviewed, false);
  assert.equal(sentPayload.content, 'safe hello');
});

test('approval delivers the original text and clears the review copy', async () => {
  let delivered;
  let edited;
  const target = { isTextBased: () => true, send: async payload => { delivered = payload; } };
  const review = {
    isTextBased: () => true,
    messages: { fetch: async () => ({ edit: async payload => { edited = payload; } }) },
  };
  const subsystem = createMentionReviewSubsystem(buildDeps({
    client: {
      guilds: { fetch: async () => ({ channels: { fetch: async () => target } }) },
      channels: { fetch: async () => review },
    },
    hasModPermission: () => true,
    buildMentionReviewEmbedForScope: ({ content }) => ({ content }),
  }));
  subsystem.pendingMentionReviews.set('r', {
    guildId: 'g', targetChannelId: 'c', content: 'original text',
    reviewMessage: { channelId: 'log', messageId: 'm' },
  });
  await subsystem.handleButtonInteraction({
    customId: 'mentionReview:approve:r', user: { id: 'mod' }, reply: async () => {},
  });
  assert.equal(delivered.content, 'original text');
  assert.equal(edited.embeds[0].content, '(cleared)');
  assert.equal(subsystem.pendingMentionReviews.size, 0);
});
