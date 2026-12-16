const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createResponseLeaderboardService,
} = require('../src/services/responseLeaderboardService');

function makeClient({ guilds = [], channels = {} } = {}) {
  return {
    guilds: {
      cache: new Map(guilds.map((guild) => [guild.id, guild])),
      fetch: async (id) => guilds.find((guild) => guild.id === id) || null,
    },
    channels: {
      fetch: async (id) => channels[id] || null,
    },
  };
}

test('response leaderboard records persistent all-time and daily Goose reply counts', async () => {
  const config = {};
  let saves = 0;
  const service = createResponseLeaderboardService({
    client: makeClient({
      guilds: [
        { id: '1000001', name: 'One' },
        { id: '1000002', name: 'Two' },
      ],
    }),
    config,
    saveConfig: () => {
      saves += 1;
    },
    timeZone: 'UTC',
  });

  service.recordResponse({ id: '1000001' });
  service.recordResponse({ id: '1000001' });
  service.recordResponse({ id: '1000002' });

  assert.equal(config.responseLeaderboardStats['1000001'].allTime, 2);
  assert.equal(config.responseLeaderboardStats['1000001'].daily, 2);
  assert.equal(config.responseLeaderboardStats['1000002'].allTime, 1);
  assert.equal(saves, 3);

  const [year, month, day] = service.getDayKey().split('-').map(Number);
  const rows = await service.buildRows(Date.UTC(year, month - 1, day, 12));
  assert.deepEqual(rows.allTime.map((row) => [row.guildId, row.count]), [
    ['1000001', 2],
    ['1000002', 1],
  ]);
  assert.deepEqual(rows.daily.map((row) => [row.guildId, row.count]), [
    ['1000001', 2],
    ['1000002', 1],
  ]);
});

test('response leaderboard limits all-time and daily rankings to top five', async () => {
  const dayKey = '2026-01-02';
  const config = {
    responseLeaderboardStats: {
      1000001: { allTime: 1, dayKey, daily: 9 },
      1000002: { allTime: 2, dayKey, daily: 8 },
      1000003: { allTime: 3, dayKey, daily: 7 },
      1000004: { allTime: 4, dayKey, daily: 6 },
      1000005: { allTime: 5, dayKey, daily: 5 },
      1000006: { allTime: 6, dayKey, daily: 4 },
    },
  };
  const guilds = Object.keys(config.responseLeaderboardStats)
    .map((id) => ({ id, name: `Guild ${id}` }));
  const service = createResponseLeaderboardService({
    client: makeClient({ guilds }),
    config,
    saveConfig: () => {},
    timeZone: 'UTC',
  });

  const rows = await service.buildRows(Date.UTC(2026, 0, 2, 12));

  assert.deepEqual(rows.allTime.map((row) => row.guildId), [
    '1000006',
    '1000005',
    '1000004',
    '1000003',
    '1000002',
  ]);
  assert.deepEqual(rows.daily.map((row) => row.guildId), [
    '1000001',
    '1000002',
    '1000003',
    '1000004',
    '1000005',
  ]);
});

test('response leaderboard toggles a channel on and off', async () => {
  const sentMessages = [];
  const deleted = [];
  const config = {};
  const channel = {
    id: '2000001',
    guildId: '1000001',
    isTextBased: () => true,
    send: async (payload) => {
      sentMessages.push(payload);
      return { id: '3000001' };
    },
    messages: {
      fetch: async () => ({
        id: '3000001',
        delete: async () => {
          deleted.push('3000001');
        },
      }),
    },
  };
  const service = createResponseLeaderboardService({
    client: makeClient({
      guilds: [{ id: '1000001', name: 'One' }],
      channels: { 2000001: channel },
    }),
    config,
    saveConfig: () => {},
    timeZone: 'UTC',
  });

  const enabled = await service.toggleLeaderboardMessage(channel, { id: '1000001' });
  const disabled = await service.toggleLeaderboardMessage(channel, { id: '1000001' });

  assert.equal(enabled.enabled, true);
  assert.equal(disabled.enabled, false);
  assert.equal(sentMessages.length, 1);
  assert.deepEqual(config.responseLeaderboards, []);
  assert.deepEqual(deleted, ['3000001']);
});

test('response leaderboard migrates legacy single message during render', async () => {
  const edits = [];
  const config = {
    responseLeaderboard: {
      guildId: '1000001',
      channelId: '2000001',
      messageId: '3000001',
    },
    responseLeaderboardStats: {
      1000001: { allTime: 3, dayKey: '2026-01-02', daily: 2 },
    },
  };
  const channel = {
    id: '2000001',
    isTextBased: () => true,
    messages: {
      fetch: async () => ({
        id: '3000001',
        edit: async (payload) => {
          edits.push(payload);
        },
      }),
    },
  };
  let saves = 0;
  const service = createResponseLeaderboardService({
    client: makeClient({
      guilds: [{ id: '1000001', name: 'One' }],
      channels: { 2000001: channel },
    }),
    config,
    saveConfig: () => {
      saves += 1;
    },
    timeZone: 'UTC',
  });

  const rendered = await service.render({ force: true });

  assert.equal(rendered, true);
  assert.equal(config.responseLeaderboard, null);
  assert.deepEqual(config.responseLeaderboards, [{
    guildId: '1000001',
    channelId: '2000001',
    messageId: '3000001',
  }]);
  assert.equal(edits.length, 1);
  assert.equal(saves >= 1, true);
});
