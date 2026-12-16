const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionsBitField } = require('discord.js');
const {
  REQUIRED_PERMISSIONS,
  checkBotGuildPermissions,
  runRealEnvironmentSuite,
  runTestBotEnvironment,
  formatEnvironmentTestReport,
  runStandaloneRealEnvironmentTest,
} = require('../src/services/realEnvironmentTestService');

test('REQUIRED_PERMISSIONS includes all core bot operation permissions', () => {
  assert.ok(REQUIRED_PERMISSIONS.includes('ViewChannel'));
  assert.ok(REQUIRED_PERMISSIONS.includes('SendMessages'));
  assert.ok(REQUIRED_PERMISSIONS.includes('ReadMessageHistory'));
  assert.ok(REQUIRED_PERMISSIONS.includes('AddReactions'));
  assert.ok(REQUIRED_PERMISSIONS.includes('EmbedLinks'));
});

test('checkBotGuildPermissions detects missing permissions correctly', () => {
  const mockGuildMissing = {
    members: {
      cache: new Map([
        [
          'bot-123',
          {
            permissions: {
              has: (flag) => flag === PermissionsBitField.Flags.SendMessages,
            },
          },
        ],
      ]),
    },
  };

  const result = checkBotGuildPermissions(mockGuildMissing, 'bot-123');
  assert.equal(result.ok, false);
  assert.ok(result.missing.includes('ViewChannel'));
  assert.ok(result.missing.includes('AddReactions'));
  assert.equal(result.details.SendMessages, true);
});

test('checkBotGuildPermissions returns ok when all permissions are present', () => {
  const mockGuildFull = {
    members: {
      cache: new Map([
        [
          'bot-123',
          {
            permissions: {
              has: () => true,
            },
          },
        ],
      ]),
    },
  };

  const result = checkBotGuildPermissions(mockGuildFull, 'bot-123');
  assert.equal(result.ok, true);
  assert.equal(result.missing.length, 0);
  assert.equal(result.details.SendMessages, true);
  assert.equal(result.details.AddReactions, true);
});

test('runRealEnvironmentSuite executes probe message, reaction, edit, and teardown cleanly', async () => {
  let reactionAdded = null;
  let reactionRemoved = false;
  let messageEdited = false;
  let messageDeleted = false;

  const mockMessage = {
    id: 'msg-probe-999',
    react: async (emoji) => {
      reactionAdded = emoji;
      return {
        emoji: { id: emoji },
        users: { remove: async () => { reactionRemoved = true; } },
      };
    },
    edit: async (payload) => {
      messageEdited = true;
      return mockMessage;
    },
    delete: async () => {
      messageDeleted = true;
      return mockMessage;
    },
    reactions: {
      cache: new Map([
        [
          '⏳',
          {
            emoji: { id: '⏳' },
            users: {
              remove: async () => { reactionRemoved = true; },
            },
          },
        ],
      ]),
    },
  };
  mockMessage.reactions.cache.first = () => mockMessage.reactions.cache.get('⏳');

  const mockChannel = {
    id: 'ch-test-1',
    name: 'bot-testing',
    isTextBased: () => true,
    send: async () => mockMessage,
    permissionsFor: () => ({
      has: () => true,
    }),
  };

  const mockGuild = {
    id: 'guild-real-123',
    name: 'Test Server',
    memberCount: 42,
    channels: {
      cache: new Map([['ch-test-1', mockChannel]]),
    },
    members: {
      cache: new Map([
        [
          'bot-user-id',
          {
            permissions: {
              has: () => true,
            },
          },
        ],
      ]),
    },
  };

  const mockClient = {
    user: { id: 'bot-user-id', tag: 'GooseBot#0001' },
    ws: { ping: 25 },
    guilds: {
      fetch: async (id) => (id === 'guild-real-123' ? mockGuild : null),
    },
    channels: {
      fetch: async (id) => (id === 'ch-test-1' ? mockChannel : null),
    },
  };

  const report = await runRealEnvironmentSuite({
    client: mockClient,
    guildId: 'guild-real-123',
    channelId: 'ch-test-1',
  });

  assert.equal(report.ok, true);
  assert.equal(report.guild.id, 'guild-real-123');
  assert.equal(report.channel.id, 'ch-test-1');
  assert.equal(report.bot.id, 'bot-user-id');
  assert.ok(reactionAdded);
  assert.equal(messageEdited, true);
  assert.equal(reactionRemoved, true);
  assert.equal(messageDeleted, true);

  const stepNames = report.steps.map((s) => s.name);
  assert.ok(stepNames.includes('client_ready'));
  assert.ok(stepNames.includes('guild_fetch'));
  assert.ok(stepNames.includes('permission_check'));
  assert.ok(stepNames.includes('channel_resolution'));
  assert.ok(stepNames.includes('message_send'));
  assert.ok(stepNames.includes('reaction_add'));
  assert.ok(stepNames.includes('message_edit'));
  assert.ok(stepNames.includes('reaction_remove'));
  assert.ok(stepNames.includes('cleanup'));
});

test('runRealEnvironmentSuite handles missing guild gracefully', async () => {
  const mockClient = {
    user: { id: 'bot-user-id', tag: 'GooseBot#0001' },
    ws: { ping: 10 },
    guilds: {
      fetch: async () => null,
    },
  };

  const report = await runRealEnvironmentSuite({
    client: mockClient,
    guildId: 'non-existent-guild',
  });

  assert.equal(report.ok, false);
  assert.match(report.error, /Guild non-existent-guild not found/);
});

test('runStandaloneRealEnvironmentTest skips when environment credentials are not set', async () => {
  const prevToken = process.env.DISCORD_TOKEN;
  const prevGuild = process.env.TEST_GUILD_ID;
  delete process.env.DISCORD_TOKEN;
  delete process.env.TEST_GUILD_ID;

  try {
    const res = await runStandaloneRealEnvironmentTest();
    assert.equal(res.skipped, true);
    assert.match(res.reason, /Missing DISCORD_TOKEN or TEST_GUILD_ID/);
  } finally {
    if (prevToken) process.env.DISCORD_TOKEN = prevToken;
    if (prevGuild) process.env.TEST_GUILD_ID = prevGuild;
  }
});

test('runTestBotEnvironment requires token and target guildId', async () => {
  const resNoToken = await runTestBotEnvironment({});
  assert.equal(resNoToken.ok, false);
  assert.match(resNoToken.error, /Bot token is required/);

  const resNoGuild = await runTestBotEnvironment({ token: 'test-token' });
  assert.equal(resNoGuild.ok, false);
  assert.match(resNoGuild.error, /Target server \(guildId\) is required/);
});

test('formatEnvironmentTestReport formats success report with steps and ping without emojis', () => {
  const report = {
    ok: true,
    bot: { tag: 'GooseDev#1234', id: '111222333', ping: 22 },
    guild: { name: 'Test Guild', id: '444555666' },
    channel: { name: 'general', id: '777888999' },
    totalDurationMs: 450,
    steps: [
      { name: 'client_ready', ok: true },
      { name: 'guild_fetch', ok: true, durationMs: 40 },
      { name: 'message_send', ok: true, durationMs: 25 },
    ],
  };

  const output = formatEnvironmentTestReport(report);
  assert.match(output, /\*\*Real Environment Test Report\*\*/);
  assert.match(output, /\*\*Bot:\*\* `GooseDev#1234` \(`111222333`\)/);
  assert.match(output, /\*\*Server:\*\* `Test Guild` \(`444555666`\)/);
  assert.match(output, /\*\*Channel:\*\* #general \(`777888999`\)/);
  assert.match(output, /\*\*WS Ping:\*\* 22ms/);
  assert.match(output, /\*\*Status:\*\* ALL CHECKS PASSED/);
  assert.match(output, /• `client_ready`: Pass/);
  assert.match(output, /• `guild_fetch`: Pass \(40ms\)/);
  // Ensure no emojis are in the output
  assert.ok(!/\p{Extended_Pictographic}/u.test(output));
});

test('formatEnvironmentTestReport formats failure report with error and invite link', () => {
  const report = {
    ok: false,
    bot: { id: 'bot-999', tag: 'TestBot#0001' },
    guild: { id: 'guild-999' },
    totalDurationMs: 120,
    error: 'Guild guild-999 not found or bot is not a member',
    steps: [{ name: 'guild_fetch', ok: false }],
  };

  const output = formatEnvironmentTestReport(report);
  assert.match(output, /\*\*Status:\*\* FAILED/);
  assert.match(output, /\*\*Error:\*\* Guild guild-999 not found or bot is not a member/);
  assert.match(output, /Invite test bot: <https:\/\/discord\.com\/oauth2\/authorize\?client_id=bot-999&scope=bot&permissions=8>/);
});
