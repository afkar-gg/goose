const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createSayDraftSubsystem,
  DISCORD_MESSAGE_CONTENT_LIMIT,
} = require('../src/discord/sayDraftSubsystem');

function buildDeps(overrides = {}) {
  return {
    client: {
      channels: { fetch: async () => null },
      guilds: { cache: new Map(), fetch: async () => null },
    },
    config: {},
    getGuildConfig: () => ({ logChannelId: null }),
    sendWithMentionReview: async () => ({ sent: true, reviewed: false, messageId: 'm1' }),
    buildModLogEmbed: (input) => ({ title: input.title, input }),
    sendLogEmbed: async () => {},
    allowedMentionsSafe: () => ({ parse: ['users'], roles: [], repliedUser: false }),
    toEmbedFieldValue: (value) => String(value || ''),
    ...overrides,
  };
}

test('say draft rejects content over Discord message limit before sending', () => {
  const subsystem = createSayDraftSubsystem(buildDeps());
  const result = subsystem.createDraft({
    requestedBy: { id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1', guildId: 'g1', isTextBased: () => true },
    content: 'x'.repeat(DISCORD_MESSAGE_CONTENT_LIMIT + 1),
  });

  assert.equal(result.ok, false);
  assert.match(result.reason, /too long/);
});

test('say draft set reply opens modal for owner', async () => {
  const subsystem = createSayDraftSubsystem(buildDeps());
  const draft = subsystem.createDraft({
    requestedBy: { id: 'u1', tag: 'u1#0001' },
    guild: { id: 'g1' },
    channel: { id: 'c1', guildId: 'g1', isTextBased: () => true },
    content: 'hello',
  });
  let shownModal = null;

  const handled = await subsystem.handleButtonInteraction({
    customId: `sayDraft:setreply:${draft.id}`,
    user: { id: 'u1' },
    showModal: async (modal) => {
      shownModal = modal;
    },
    reply: async () => {},
  });

  assert.equal(handled, true);
  assert.ok(shownModal);
});

test('say draft modal stores matching reply URL and rejects mismatched channels', async () => {
  const subsystem = createSayDraftSubsystem(buildDeps());
  const draft = subsystem.createDraft({
    requestedBy: { id: 'u1', tag: 'u1#0001' },
    guild: { id: '111111' },
    channel: { id: '222222', guildId: '111111', isTextBased: () => true },
    content: 'hello',
  });
  let updatePayload = null;

  await subsystem.handleModalSubmit({
    customId: `sayReply:${draft.id}`,
    user: { id: 'u1' },
    fields: {
      getTextInputValue: () => 'https://discord.com/channels/111111/222222/333333',
    },
    update: async (payload) => {
      updatePayload = payload;
    },
    reply: async () => {},
  });

  assert.equal(subsystem.pendingSayDrafts.get(draft.id).replyRef.messageId, '333333');
  assert.ok(updatePayload);

  let replyPayload = null;
  await subsystem.handleModalSubmit({
    customId: `sayReply:${draft.id}`,
    user: { id: 'u1' },
    fields: {
      getTextInputValue: () => 'https://discord.com/channels/111111/999999/333333',
    },
    update: async () => {},
    reply: async (payload) => {
      replyPayload = payload;
    },
  });

  assert.match(String(replyPayload?.content || ''), /channel does not match/i);
});

test('say draft confirm sends through mention review and logs', async () => {
  const guild = { id: 'g1', name: 'Guild 1' };
  const channel = { id: 'c1', guildId: 'g1', isTextBased: () => true };
  let sendPayload = null;
  let logEmbed = null;
  let logContext = null;
  let updatePayload = null;
  const subsystem = createSayDraftSubsystem(buildDeps({
    sendWithMentionReview: async (payload) => {
      sendPayload = payload;
      return { sent: true, reviewed: false, messageId: 'sent1' };
    },
    buildUserIdRevealComponents: (userId) => [{ custom_id: `loguserid:${userId}` }],
    sendLogEmbed: async (ctx, embed) => {
      logContext = ctx;
      logEmbed = embed;
    },
  }));
  const draft = subsystem.createDraft({
    requestedBy: { id: 'u1', tag: 'u1#0001' },
    guild,
    channel,
    content: 'hello',
  });

  const handled = await subsystem.handleButtonInteraction({
    customId: `sayDraft:confirm:${draft.id}`,
    user: { id: 'u1' },
    update: async (payload) => {
      updatePayload = payload;
    },
    reply: async () => {},
  });

  assert.equal(handled, true);
  assert.equal(sendPayload.guild, guild);
  assert.equal(sendPayload.channel, channel);
  assert.equal(sendPayload.content, 'hello');
  assert.equal(sendPayload.source, 'say');
  assert.equal(logEmbed.title, 'Say command used');
  assert.deepEqual(logContext.globalComponents, [{ custom_id: 'loguserid:u1' }]);
  assert.match(String(updatePayload.embeds[0].footer.text), /Sent/);
  assert.equal(subsystem.pendingSayDrafts.has(draft.id), false);
  assert.equal(draft.draft.content, '');
});

test('say draft buttons reject non-owner users', async () => {
  const subsystem = createSayDraftSubsystem(buildDeps());
  const draft = subsystem.createDraft({
    requestedBy: { id: 'u1' },
    guild: { id: 'g1' },
    channel: { id: 'c1', guildId: 'g1', isTextBased: () => true },
    content: 'hello',
  });
  let replyPayload = null;

  await subsystem.handleButtonInteraction({
    customId: `sayDraft:confirm:${draft.id}`,
    user: { id: 'u2' },
    update: async () => {},
    reply: async (payload) => {
      replyPayload = payload;
    },
  });

  assert.match(String(replyPayload?.content || ''), /another user/i);
  assert.equal(replyPayload?.ephemeral, true);
});
