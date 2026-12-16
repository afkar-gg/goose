const test = require('node:test');
const assert = require('node:assert/strict');

const { handleModerationPrefixCommand } = require('../src/commands/moderationMessageCommands');

function replyText(payload) {
  return typeof payload === 'string' ? payload : String(payload?.content || '');
}

function buildDeps(overrides = {}) {
  return {
    hasBanPermission: () => true,
    hasModPermission: () => true,
    getRandomTriggerPercentForGuild: () => 5,
    clampRandomTriggerPercent: (n) => n,
    formatPercent: (n) => `${n}%`,
    DEFAULT_AI_RANDOM_TRIGGER_PERCENT: 5,
    EXEMPT_USER_ID: '100000000000000077',
    saveConfig: () => {},
    buildModLogEmbed: () => ({}),
    sendLogEmbed: async () => {},
    config: {},
    getGuildConfig: () => ({}),
    client: {},
    PermissionsBitField: {
      Flags: {
        Administrator: 'ADMINISTRATOR',
        BanMembers: 'BAN_MEMBERS',
        ManageGuild: 'MANAGE_GUILD',
      },
    },
    CREATOR_USER_ID: 'creator',
    ...overrides,
  };
}

test('returns false for non-moderation command', async () => {
  const handled = await handleModerationPrefixCommand({
    cmd: 'unknown',
    args: [],
    prefix: 's.',
    message: { guild: { id: 'g1' } },
    guildCfg: {},
    deps: buildDeps(),
  });

  assert.equal(handled, false);
});

test('setprefix updates guild prefix and replies', async () => {
  const replies = [];
  let saves = 0;
  const guildCfg = { prefix: 's.' };

  const handled = await handleModerationPrefixCommand({
    cmd: 'setprefix',
    args: ['!'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: {},
      reply: async (text) => {
        replies.push(text);
      },
    },
    guildCfg,
    deps: buildDeps({
      saveConfig: () => {
        saves += 1;
      },
    }),
  });

  assert.equal(handled, true);
  assert.equal(guildCfg.prefix, '!');
  assert.equal(saves, 1);
  assert.equal(replyText(replies[0]), 'Prefix updated to `!`');
  assert.deepEqual(replies[0].allowedMentions, {
    parse: [],
    roles: [],
    users: [],
    repliedUser: true,
  });
});

test('disable toggles canonical command names for manage-guild users', async () => {
  const replies = [];
  let saves = 0;
  const guildCfg = { disabledCommands: [] };

  const base = {
    cmd: 'disable',
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: { permissions: { has: (flag) => flag === 'MANAGE_GUILD' } },
      author: { id: 'mod1' },
      reply: async (payload) => replies.push(payload),
    },
    guildCfg,
    deps: buildDeps({
      saveConfig: () => {
        saves += 1;
      },
    }),
  };

  const disabledHandled = await handleModerationPrefixCommand({
    ...base,
    args: ['setbanch'],
  });
  const enabledHandled = await handleModerationPrefixCommand({
    ...base,
    args: ['honeypot'],
  });

  assert.equal(disabledHandled, true);
  assert.equal(enabledHandled, true);
  assert.deepEqual(guildCfg.disabledCommands, []);
  assert.equal(saves, 2);
  assert.match(replyText(replies[0]), /`honeypot` disabled/);
  assert.match(replyText(replies[1]), /`honeypot` enabled/);
});

test('disable denies users without manage server permission', async () => {
  const replies = [];
  let saves = 0;
  const handled = await handleModerationPrefixCommand({
    cmd: 'disable',
    args: ['ping'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: { permissions: { has: () => false } },
      author: { id: 'u1' },
      reply: async (payload) => replies.push(payload),
    },
    guildCfg: { disabledCommands: [] },
    deps: buildDeps({
      saveConfig: () => {
        saves += 1;
      },
    }),
  });

  assert.equal(handled, true);
  assert.equal(saves, 0);
  assert.match(replyText(replies[0]), /Manage Server/);
});

test('knowledge list returns embed for admins', async () => {
  const replies = [];
  const handled = await handleModerationPrefixCommand({
    cmd: 'knowledge',
    args: ['list'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: { permissions: { has: (flag) => flag === 'ADMINISTRATOR' } },
      reply: async (payload) => {
        replies.push(payload);
      },
    },
    guildCfg: { knowledgeLines: ['foo', 'bar'] },
    deps: buildDeps(),
  });

  assert.equal(handled, true);
  assert.equal(Array.isArray(replies[0].embeds), true);
  assert.equal(replies[0].embeds[0].title, 'Server Knowledge');
});

test('removed dangerous prefix command is not handled', async () => {
  const handled = await handleModerationPrefixCommand({
    cmd: 'ban',
    args: [],
    prefix: 's.',
    message: { guild: { id: 'g1' }, member: {}, reply: async () => {} },
    guildCfg: {},
    deps: buildDeps(),
  });

  assert.equal(handled, false);
});

test('creator bypass can use moderator-gated command without member perms', async () => {
  const replies = [];
  const handled = await handleModerationPrefixCommand({
    cmd: 'setlogchannel',
    args: [],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      channel: { id: 'c1', toString: () => '<#c1>' },
      member: {},
      author: { id: 'creator-id' },
      url: 'https://discord.test/message',
      reply: async (payload) => {
        replies.push(payload);
      },
    },
    guildCfg: {},
    deps: buildDeps({
      hasModPermission: () => false,
      CREATOR_USER_ID: 'creator-id',
    }),
  });

  assert.equal(handled, true);
  assert.equal(replyText(replies[0]).includes('Log channel set to'), true);
});

test('knowledge add sends log embed', async () => {
  const replies = [];
  const sentEmbeds = [];
  const handled = await handleModerationPrefixCommand({
    cmd: 'knowledge',
    args: ['add', 'line1'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: { permissions: { has: (flag) => flag === 'ADMINISTRATOR' } },
      author: { id: 'u1', tag: 'u1#0001' },
      url: 'https://discord.test/message',
      content: 's.knowledge add line1',
      reply: async (payload) => replies.push(payload),
    },
    guildCfg: { knowledgeLines: [] },
    deps: buildDeps({
      buildModLogEmbed: (payload) => payload,
      sendLogEmbed: async (_ctx, embed) => sentEmbeds.push(embed),
    }),
  });

  assert.equal(handled, true);
  assert.equal(replyText(replies[0]).includes('Added 1 line(s)'), true);
  assert.equal(sentEmbeds.length, 1);
  assert.equal(sentEmbeds[0].title, 'Server knowledge updated');
});

test('knowledge add normalizes typed knowledge tags for cleaner fact saving', async () => {
  const replies = [];
  const guildCfg = { knowledgeLines: [] };
  const handled = await handleModerationPrefixCommand({
    cmd: 'knowledge',
    args: ['add', '[warning] do not spam the bot', 'joke: the server is a meme museum'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: { permissions: { has: (flag) => flag === 'ADMINISTRATOR' } },
      author: { id: 'u1', tag: 'u1#0001' },
      url: 'https://discord.test/message',
      content: 's.knowledge add [warning] do not spam the bot\njoke: the server is a meme museum',
      reply: async (payload) => replies.push(payload),
    },
    guildCfg,
    deps: buildDeps(),
  });

  assert.equal(handled, true);
  assert.equal(guildCfg.knowledgeLines.length, 2);
  assert.equal(guildCfg.knowledgeLines[0].startsWith('[warning]'), true);
  assert.equal(guildCfg.knowledgeLines[1].startsWith('[joke]'), true);
  assert.equal(replyText(replies[0]).includes('Added 2 line(s)'), true);
});

test('knowledge add rejects oversized single line over 300 chars', async () => {
  const replies = [];
  const longLine = 'a'.repeat(301);
  const handled = await handleModerationPrefixCommand({
    cmd: 'knowledge',
    args: ['add', longLine],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: { permissions: { has: (flag) => flag === 'ADMINISTRATOR' } },
      author: { id: 'u1' },
      url: 'https://discord.test/message',
      content: `s.knowledge add ${longLine}`,
      reply: async (payload) => replies.push(payload),
    },
    guildCfg: { knowledgeLines: [] },
    deps: buildDeps(),
  });

  assert.equal(handled, true);
  assert.equal(replyText(replies[0]).includes('exceeds the 300 character limit'), true);
});

test('knowledge add rejects adding more than 25 lines', async () => {
  const replies = [];
  const handled = await handleModerationPrefixCommand({
    cmd: 'knowledge',
    args: ['add', 'new line'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: { permissions: { has: (flag) => flag === 'ADMINISTRATOR' } },
      author: { id: 'u1' },
      url: 'https://discord.test/message',
      content: 's.knowledge add new line',
      reply: async (payload) => replies.push(payload),
    },
    guildCfg: { knowledgeLines: Array.from({ length: 25 }, (_, i) => `fact ${i + 1}`) },
    deps: buildDeps(),
  });

  assert.equal(handled, true);
  assert.equal(replyText(replies[0]).includes('exceed 25 lines limit'), true);
});


test('autorespond set updates guild config for mods', async () => {
  const replies = [];
  const guildCfg = { autoRespondEnabled: false, autoRespondMessage: '', autoRespondIgnoredUserIds: [] };
  const handled = await handleModerationPrefixCommand({
    cmd: 'autorespond',
    args: ['set', 'hello'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: {},
      author: { id: 'mod1' },
      url: 'https://discord.test/message',
      content: 's.autorespond set hello world',
      reply: async (payload) => replies.push(payload),
    },
    guildCfg,
    deps: buildDeps(),
  });

  assert.equal(handled, true);
  assert.equal(guildCfg.autoRespondEnabled, true);
  assert.equal(guildCfg.autoRespondMessage, 'hello world');
  assert.deepEqual(guildCfg.autoRespondMessages, ['hello world']);
  assert.equal(replyText(replies[0]).includes('includes-match trigger'), true);
});

test('autorespond add, remove by index, remove by text, and show manage numbered triggers', async () => {
  const replies = [];
  const guildCfg = {
    autoRespondEnabled: false,
    autoRespondMessage: '',
    autoRespondMessages: [],
    autoRespondIgnoredUserIds: [],
    autoRespondIgnoredRoleIds: [],
  };
  const baseMessage = {
    guild: { id: 'g1' },
    member: {},
    author: { id: 'mod1' },
    url: 'https://discord.test/message',
    reply: async (payload) => replies.push(payload),
  };

  await handleModerationPrefixCommand({
    cmd: 'autorespond',
    args: ['add', 'hello'],
    prefix: 's.',
    message: { ...baseMessage, content: 's.autorespond add hello world' },
    guildCfg,
    deps: buildDeps(),
  });
  await handleModerationPrefixCommand({
    cmd: 'autorespond',
    args: ['add', 'goodbye'],
    prefix: 's.',
    message: { ...baseMessage, content: 's.autorespond add goodbye world' },
    guildCfg,
    deps: buildDeps(),
  });
  await handleModerationPrefixCommand({
    cmd: 'autorespond',
    args: ['show'],
    prefix: 's.',
    message: { ...baseMessage, content: 's.autorespond show' },
    guildCfg,
    deps: buildDeps(),
  });
  await handleModerationPrefixCommand({
    cmd: 'autorespond',
    args: ['remove', '1'],
    prefix: 's.',
    message: { ...baseMessage, content: 's.autorespond remove 1' },
    guildCfg,
    deps: buildDeps(),
  });
  await handleModerationPrefixCommand({
    cmd: 'autorespond',
    args: ['remove', 'goodbye', 'world'],
    prefix: 's.',
    message: { ...baseMessage, content: 's.autorespond remove goodbye world' },
    guildCfg,
    deps: buildDeps(),
  });

  const showEmbed = replies[2]?.embeds?.[0];
  assert.equal(guildCfg.autoRespondEnabled, false);
  assert.deepEqual(guildCfg.autoRespondMessages, []);
  assert.equal(String(showEmbed?.description || '').includes('1. hello world'), true);
  assert.equal(String(showEmbed?.description || '').includes('2. goodbye world'), true);
  assert.equal(replyText(replies[3]).includes('Removed autorespond trigger: hello world'), true);
  assert.equal(replyText(replies[4]).includes('Removed autorespond trigger: goodbye world'), true);
});

test('autorespond ignore/unignore updates ignored user list', async () => {
  const replies = [];
  const guildCfg = { autoRespondEnabled: true, autoRespondMessage: 'hello', autoRespondIgnoredUserIds: [] };

  const ignoredHandled = await handleModerationPrefixCommand({
    cmd: 'autorespond',
    args: ['ignore', '<@123456789012345678>'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: {},
      author: { id: 'mod1' },
      url: 'https://discord.test/message1',
      content: 's.autorespond ignore <@123456789012345678>',
      reply: async (payload) => replies.push(payload),
    },
    guildCfg,
    deps: buildDeps(),
  });

  const unignoredHandled = await handleModerationPrefixCommand({
    cmd: 'autorespond',
    args: ['unignore', '123456789012345678'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: {},
      author: { id: 'mod1' },
      url: 'https://discord.test/message2',
      content: 's.autorespond unignore 123456789012345678',
      reply: async (payload) => replies.push(payload),
    },
    guildCfg,
    deps: buildDeps(),
  });

  assert.equal(ignoredHandled, true);
  assert.equal(unignoredHandled, true);
  assert.deepEqual(guildCfg.autoRespondIgnoredUserIds, []);
  assert.equal(replyText(replies[0]).includes('Ignored <@123456789012345678>'), true);
  assert.equal(replyText(replies[1]).includes('Removed <@123456789012345678>'), true);
});

test('autorespond ignore/unignore updates ignored role list', async () => {
  const replies = [];
  const guildCfg = {
    autoRespondEnabled: true,
    autoRespondMessage: 'hello',
    autoRespondIgnoredUserIds: [],
    autoRespondIgnoredRoleIds: [],
  };

  const ignoredHandled = await handleModerationPrefixCommand({
    cmd: 'autorespond',
    args: ['ignore', '<@&234567890123456789>'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: {},
      author: { id: 'mod1' },
      url: 'https://discord.test/message1',
      content: 's.autorespond ignore <@&234567890123456789>',
      reply: async (payload) => replies.push(payload),
    },
    guildCfg,
    deps: buildDeps(),
  });

  const unignoredHandled = await handleModerationPrefixCommand({
    cmd: 'autorespond',
    args: ['unignore', 'role', '234567890123456789'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: {},
      author: { id: 'mod1' },
      url: 'https://discord.test/message2',
      content: 's.autorespond unignore role 234567890123456789',
      reply: async (payload) => replies.push(payload),
    },
    guildCfg,
    deps: buildDeps(),
  });

  assert.equal(ignoredHandled, true);
  assert.equal(unignoredHandled, true);
  assert.deepEqual(guildCfg.autoRespondIgnoredRoleIds, []);
  assert.equal(replyText(replies[0]).includes('Ignored <@&234567890123456789> role'), true);
  assert.equal(replyText(replies[1]).includes('Removed <@&234567890123456789> role'), true);
});

test('setrandomtrigger rejects values above max percent', async () => {
  const replies = [];
  const guildCfg = { aiRandomTriggerPercent: 5 };

  const handled = await handleModerationPrefixCommand({
    cmd: 'setrandomtrigger',
    args: ['26'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: {},
      author: { id: 'mod1' },
      url: 'https://discord.test/message1',
      content: 's.setrandomtrigger 26',
      reply: async (payload) => replies.push(payload),
    },
    guildCfg,
    deps: buildDeps({ MAX_AI_RANDOM_TRIGGER_PERCENT: 10 }),
  });

  assert.equal(handled, true);
  assert.equal(guildCfg.aiRandomTriggerPercent, 5);
  assert.equal(replyText(replies[0]).includes('s.setrandomtrigger <0-10|off|status>'), true);
});

test('setlownoise updates the busy-channel random reply threshold', async () => {
  const replies = [];
  const guildCfg = { aiBusyChannelThreshold: 5 };

  const handled = await handleModerationPrefixCommand({
    cmd: 'setlownoise',
    args: ['8'],
    prefix: 's.',
    message: {
      guild: { id: 'g1' },
      member: {},
      author: { id: 'mod1' },
      url: 'https://discord.test/message3',
      content: 's.setlownoise 8',
      reply: async (payload) => replies.push(payload),
    },
    guildCfg,
    deps: buildDeps({
      saveConfig: () => {},
      getLowNoiseThresholdForGuild: () => 5,
      clampLowNoiseThreshold: (n) => n,
      DEFAULT_AI_LOW_NOISE_THRESHOLD: 5,
      MAX_AI_LOW_NOISE_THRESHOLD: 25,
    }),
  });

  assert.equal(handled, true);
  assert.equal(guildCfg.aiBusyChannelThreshold, 8);
  assert.equal(replyText(replies[0]).includes('Low-noise auto-reply threshold set to **8**'), true);
});
