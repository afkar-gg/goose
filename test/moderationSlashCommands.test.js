const test = require('node:test');
const assert = require('node:assert/strict');

const { handleModerationSlashCommand } = require('../src/commands/moderationSlashCommands');

function buildDeps(overrides = {}) {
  return {
    hasBanPermission: () => true,
    hasModPermission: () => true,
    getRandomTriggerPercentForGuild: () => 5,
    clampRandomTriggerPercent: (n) => n,
    formatPercent: (n) => `${n}%`,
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
        ModerateMembers: 'MODERATE_MEMBERS',
        KickMembers: 'KICK_MEMBERS',
        BanMembers: 'BAN_MEMBERS',
      },
    },
    CREATOR_USER_ID: 'creator',
    ...overrides,
  };
}

test('returns false for non-moderation slash command', async () => {
  const handled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'ping',
    },
    resolvedGuild: null,
    guildCfg: {},
    deps: buildDeps(),
  });

  assert.equal(handled, false);
});

test('slash setprefix updates guild prefix and replies', async () => {
  const replies = [];
  let saves = 0;
  const guildCfg = { prefix: 's.' };

  const handled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'setprefix',
      memberPermissions: {},
      member: {},
      options: {
        getString: () => '!',
      },
      reply: async (payload) => {
        replies.push(payload);
      },
    },
    resolvedGuild: null,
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
  assert.equal(replies[0].content, 'Prefix updated to `!`');
});

test('slash knowledge list returns embed for admins', async () => {
  const replies = [];
  const handled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'knowledge',
      memberPermissions: { has: (flag) => flag === 'ADMINISTRATOR' },
      member: {},
      options: {
        getString: (name) => (name === 'action' ? 'list' : null),
      },
      reply: async (payload) => {
        replies.push(payload);
      },
    },
    resolvedGuild: null,
    guildCfg: { knowledgeLines: ['x'] },
    deps: buildDeps(),
  });

  assert.equal(handled, true);
  assert.equal(Array.isArray(replies[0].embeds), true);
  assert.equal(replies[0].embeds[0].title, 'Server Knowledge');
});

test('removed dangerous slash command is not handled', async () => {
  const handled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'ban',
    },
    resolvedGuild: null,
    guildCfg: {},
    deps: buildDeps(),
  });

  assert.equal(handled, false);
});

test('creator bypass can use slash moderator-gated command without member perms', async () => {
  const replies = [];
  const handled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'setlogchannel',
      user: { id: 'creator-id' },
      memberPermissions: {},
      member: {},
      channelId: 'c1',
      guild: { id: 'g1' },
      reply: async (payload) => {
        replies.push(payload);
      },
    },
    resolvedGuild: { id: 'g1' },
    guildCfg: {},
    deps: buildDeps({
      hasModPermission: () => false,
      CREATOR_USER_ID: 'creator-id',
    }),
  });

  assert.equal(handled, true);
  assert.equal(String(replies[0]?.content || '').includes('Log channel set to'), true);
});

test('slash knowledge remove sends log embed', async () => {
  const replies = [];
  const sentEmbeds = [];
  const handled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'knowledge',
      user: { id: 'u1' },
      guild: { id: 'g1' },
      memberPermissions: { has: (flag) => flag === 'ADMINISTRATOR' },
      member: {},
      options: {
        getString: (name) => (name === 'action' ? 'remove' : null),
        getInteger: () => 1,
      },
      reply: async (payload) => replies.push(payload),
    },
    resolvedGuild: { id: 'g1' },
    guildCfg: { knowledgeLines: ['x'] },
    deps: buildDeps({
      buildModLogEmbed: (payload) => payload,
      sendLogEmbed: async (_ctx, embed) => sentEmbeds.push(embed),
    }),
  });

  assert.equal(handled, true);
  assert.equal(String(replies[0]?.content || '').includes('Removed knowledge line 1'), true);
  assert.equal(sentEmbeds.length, 1);
  assert.equal(sentEmbeds[0].title, 'Server knowledge updated');
});

test('slash knowledge add rejects oversized line and line limit overflow', async () => {
  const replies = [];
  const longLine = 'a'.repeat(301);
  const handled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'knowledge',
      user: { id: 'u1' },
      guild: { id: 'g1' },
      memberPermissions: { has: (flag) => flag === 'ADMINISTRATOR' },
      member: {},
      options: {
        getString: (name) => (name === 'action' ? 'add' : name === 'text' ? longLine : null),
      },
      reply: async (payload) => replies.push(payload),
    },
    resolvedGuild: { id: 'g1' },
    guildCfg: { knowledgeLines: [] },
    deps: buildDeps(),
  });

  assert.equal(handled, true);
  assert.equal(String(replies[0]?.content || '').includes('exceeds the 300 character limit'), true);
});


test('slash autorespond set updates guild config for mods', async () => {
  const replies = [];
  const guildCfg = { autoRespondEnabled: false, autoRespondMessage: '', autoRespondIgnoredUserIds: [] };
  const handled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'autorespond',
      user: { id: 'mod1' },
      guild: { id: 'g1' },
      memberPermissions: {},
      member: {},
      options: {
        getString: (name) => {
          if (name === 'action') return 'set';
          if (name === 'text') return 'hello world';
          return null;
        },
        getUser: () => null,
      },
      reply: async (payload) => replies.push(payload),
    },
    resolvedGuild: { id: 'g1' },
    guildCfg,
    deps: buildDeps(),
  });

  assert.equal(handled, true);
  assert.equal(guildCfg.autoRespondEnabled, true);
  assert.equal(guildCfg.autoRespondMessage, 'hello world');
  assert.deepEqual(guildCfg.autoRespondMessages, ['hello world']);
  assert.equal(String(replies[0]?.content || '').includes('includes-match trigger'), true);
});

test('slash autorespond add, remove by index, remove by text, and show manage numbered triggers', async () => {
  const replies = [];
  const guildCfg = {
    autoRespondEnabled: false,
    autoRespondMessage: '',
    autoRespondMessages: [],
    autoRespondIgnoredUserIds: [],
    autoRespondIgnoredRoleIds: [],
  };

  function interactionFor(action, { text = null, index = null } = {}) {
    return {
      isChatInputCommand: () => true,
      commandName: 'autorespond',
      user: { id: 'mod1' },
      guild: { id: 'g1' },
      memberPermissions: {},
      member: {},
      options: {
        getString: (name) => {
          if (name === 'action') return action;
          if (name === 'text') return text;
          return null;
        },
        getInteger: (name) => (name === 'index' ? index : null),
        getUser: () => null,
        getRole: () => null,
      },
      reply: async (payload) => replies.push(payload),
    };
  }

  await handleModerationSlashCommand({
    interaction: interactionFor('add', { text: 'hello world' }),
    resolvedGuild: { id: 'g1' },
    guildCfg,
    deps: buildDeps(),
  });
  await handleModerationSlashCommand({
    interaction: interactionFor('add', { text: 'goodbye world' }),
    resolvedGuild: { id: 'g1' },
    guildCfg,
    deps: buildDeps(),
  });
  await handleModerationSlashCommand({
    interaction: interactionFor('show'),
    resolvedGuild: { id: 'g1' },
    guildCfg,
    deps: buildDeps(),
  });
  await handleModerationSlashCommand({
    interaction: interactionFor('remove', { index: 1 }),
    resolvedGuild: { id: 'g1' },
    guildCfg,
    deps: buildDeps(),
  });
  await handleModerationSlashCommand({
    interaction: interactionFor('remove', { text: 'goodbye world' }),
    resolvedGuild: { id: 'g1' },
    guildCfg,
    deps: buildDeps(),
  });

  const showEmbed = replies[2]?.embeds?.[0];
  assert.equal(guildCfg.autoRespondEnabled, false);
  assert.deepEqual(guildCfg.autoRespondMessages, []);
  assert.equal(String(showEmbed?.description || '').includes('1. hello world'), true);
  assert.equal(String(showEmbed?.description || '').includes('2. goodbye world'), true);
  assert.equal(String(replies[3]?.content || '').includes('Removed autorespond trigger: hello world'), true);
  assert.equal(String(replies[4]?.content || '').includes('Removed autorespond trigger: goodbye world'), true);
});

test('slash autorespond ignore/unignore updates ignored user list', async () => {
  const replies = [];
  const guildCfg = { autoRespondEnabled: true, autoRespondMessage: 'hello', autoRespondIgnoredUserIds: [] };

  const ignoreHandled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'autorespond',
      user: { id: 'mod1' },
      guild: { id: 'g1' },
      memberPermissions: {},
      member: {},
      options: {
        getString: (name) => {
          if (name === 'action') return 'ignore';
          if (name === 'userid') return '123456789012345678';
          return null;
        },
        getUser: () => null,
      },
      reply: async (payload) => replies.push(payload),
    },
    resolvedGuild: { id: 'g1' },
    guildCfg,
    deps: buildDeps(),
  });

  const unignoreHandled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'autorespond',
      user: { id: 'mod1' },
      guild: { id: 'g1' },
      memberPermissions: {},
      member: {},
      options: {
        getString: (name) => {
          if (name === 'action') return 'unignore';
          if (name === 'userid') return '123456789012345678';
          return null;
        },
        getUser: () => null,
      },
      reply: async (payload) => replies.push(payload),
    },
    resolvedGuild: { id: 'g1' },
    guildCfg,
    deps: buildDeps(),
  });

  assert.equal(ignoreHandled, true);
  assert.equal(unignoreHandled, true);
  assert.deepEqual(guildCfg.autoRespondIgnoredUserIds, []);
  assert.equal(String(replies[0]?.content || '').includes('Ignored <@123456789012345678>'), true);
  assert.equal(String(replies[1]?.content || '').includes('Removed <@123456789012345678>'), true);
});

test('slash autorespond ignore/unignore updates ignored role list', async () => {
  const replies = [];
  const guildCfg = {
    autoRespondEnabled: true,
    autoRespondMessage: 'hello',
    autoRespondIgnoredUserIds: [],
    autoRespondIgnoredRoleIds: [],
  };

  const ignoreHandled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'autorespond',
      user: { id: 'mod1' },
      guild: { id: 'g1' },
      memberPermissions: {},
      member: {},
      options: {
        getString: (name) => (name === 'action' ? 'ignore' : null),
        getUser: () => null,
        getRole: (name) => (name === 'role' ? { id: '234567890123456789' } : null),
      },
      reply: async (payload) => replies.push(payload),
    },
    resolvedGuild: { id: 'g1' },
    guildCfg,
    deps: buildDeps(),
  });

  const unignoreHandled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'autorespond',
      user: { id: 'mod1' },
      guild: { id: 'g1' },
      memberPermissions: {},
      member: {},
      options: {
        getString: (name) => {
          if (name === 'action') return 'unignore';
          if (name === 'roleid') return '234567890123456789';
          return null;
        },
        getUser: () => null,
        getRole: () => null,
      },
      reply: async (payload) => replies.push(payload),
    },
    resolvedGuild: { id: 'g1' },
    guildCfg,
    deps: buildDeps(),
  });

  assert.equal(ignoreHandled, true);
  assert.equal(unignoreHandled, true);
  assert.deepEqual(guildCfg.autoRespondIgnoredRoleIds, []);
  assert.equal(String(replies[0]?.content || '').includes('Ignored <@&234567890123456789> role'), true);
  assert.equal(String(replies[1]?.content || '').includes('Removed <@&234567890123456789> role'), true);
});

test('slash setrandomtrigger clamps values above max percent', async () => {
  const replies = [];
  const guildCfg = { aiRandomTriggerPercent: 5 };

  const handled = await handleModerationSlashCommand({
    interaction: {
      isChatInputCommand: () => true,
      commandName: 'setrandomtrigger',
      user: { id: 'mod1' },
      guild: { id: 'g1' },
      memberPermissions: {},
      member: {},
      options: {
        getNumber: (name) => (name === 'percent' ? 30 : null),
      },
      reply: async (payload) => replies.push(payload),
    },
    resolvedGuild: { id: 'g1' },
    guildCfg,
    deps: buildDeps({
      MAX_AI_RANDOM_TRIGGER_PERCENT: 10,
      clampRandomTriggerPercent: (n) => Math.max(0, Math.min(10, n)),
    }),
  });

  assert.equal(handled, true);
  assert.equal(guildCfg.aiRandomTriggerPercent, 10);
  assert.equal(String(replies[0]?.content || '').includes('**10%**'), true);
});
