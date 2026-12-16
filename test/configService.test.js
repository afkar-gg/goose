const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  CONFIG_PATH,
  DEFAULT_AI_RANDOM_TRIGGER_PERCENT,
  MAX_AI_RANDOM_TRIGGER_PERCENT,
  getGuildConfig,
  loadConfig,
} = require('../src/services/configService');

test('getGuildConfig migrates legacy autoRespondMessage into autoRespondMessages', () => {
  const hadConfig = fs.existsSync(CONFIG_PATH);
  const previousConfig = hadConfig ? fs.readFileSync(CONFIG_PATH, 'utf8') : '';

  try {
    const config = {
      guilds: {
        g1: {
          prefix: 's.',
          autoRespondEnabled: true,
          autoRespondMessage: ' hello ',
        },
      },
    };

    const guildCfg = getGuildConfig(config, 'g1');

    assert.equal(guildCfg.autoRespondEnabled, true);
    assert.equal(guildCfg.autoRespondMessage, 'hello');
    assert.deepEqual(guildCfg.autoRespondMessages, ['hello']);
  } finally {
    if (hadConfig) fs.writeFileSync(CONFIG_PATH, previousConfig);
    else if (fs.existsSync(CONFIG_PATH)) fs.unlinkSync(CONFIG_PATH);
  }
});

test('getGuildConfig enables automatic web search by default', () => {
  const config = { guilds: {} };
  const guildCfg = getGuildConfig(config, 'g1');

  assert.equal(guildCfg.webSearchEnabled, true);
});

test('getGuildConfig migrates missing web search setting to enabled', () => {
  const config = { guilds: { g1: { prefix: 's.' } } };
  const guildCfg = getGuildConfig(config, 'g1');

  assert.equal(guildCfg.webSearchEnabled, true);
});

test('getGuildConfig migrates over-cap random trigger percent to default', () => {
  const hadConfig = fs.existsSync(CONFIG_PATH);
  const previousConfig = hadConfig ? fs.readFileSync(CONFIG_PATH, 'utf8') : '';

  try {
    const config = {
      guilds: {
        g1: {
          prefix: 's.',
          aiRandomTriggerPercent: 50,
        },
      },
    };

    const guildCfg = getGuildConfig(config, 'g1');

    assert.equal(MAX_AI_RANDOM_TRIGGER_PERCENT, 10);
    assert.equal(guildCfg.aiRandomTriggerPercent, DEFAULT_AI_RANDOM_TRIGGER_PERCENT);
  } finally {
    if (hadConfig) fs.writeFileSync(CONFIG_PATH, previousConfig);
    else if (fs.existsSync(CONFIG_PATH)) fs.unlinkSync(CONFIG_PATH);
  }
});

test('loadConfig refuses to overwrite corrupted config json', () => {
  const hadConfig = fs.existsSync(CONFIG_PATH);
  const previousConfig = hadConfig ? fs.readFileSync(CONFIG_PATH, 'utf8') : '';
  const corrupted = '{"guilds":';

  try {
    fs.writeFileSync(CONFIG_PATH, corrupted);
    assert.throws(() => loadConfig(), /refusing to overwrite existing bot state/i);
    assert.equal(fs.readFileSync(CONFIG_PATH, 'utf8'), corrupted);
  } finally {
    if (hadConfig) fs.writeFileSync(CONFIG_PATH, previousConfig);
    else if (fs.existsSync(CONFIG_PATH)) fs.unlinkSync(CONFIG_PATH);
  }
});

test('loadConfig migrates legacy responseLeaderboard into responseLeaderboards', () => {
  const hadConfig = fs.existsSync(CONFIG_PATH);
  const previousConfig = hadConfig ? fs.readFileSync(CONFIG_PATH, 'utf8') : '';
  const fixture = {
    guilds: {},
    responseLeaderboard: {
      guildId: '1000001',
      channelId: '2000001',
      messageId: '3000001',
    },
    responseLeaderboardStats: {
      1000001: {
        allTime: 3,
        dayKey: '2026-01-02',
        daily: 2,
      },
    },
  };

  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(fixture, null, 2));
    const config = loadConfig();

    assert.equal(config.responseLeaderboard, null);
    assert.deepEqual(config.responseLeaderboards, [{
      guildId: '1000001',
      channelId: '2000001',
      messageId: '3000001',
    }]);
    assert.deepEqual(config.responseLeaderboardStats['1000001'], {
      allTime: 3,
      dayKey: '2026-01-02',
      daily: 2,
    });
  } finally {
    if (hadConfig) fs.writeFileSync(CONFIG_PATH, previousConfig);
    else if (fs.existsSync(CONFIG_PATH)) fs.unlinkSync(CONFIG_PATH);
  }
});

test('atomicWriteJsonSync atomically writes JSON without leaving temporary files', () => {
  const { atomicWriteJsonSync } = require('../src/services/configService');
  const path = require('node:path');
  const testFile = path.join(path.dirname(CONFIG_PATH), 'test_atomic_config.json');

  try {
    const data = { testKey: 'atomicValue', num: 42 };
    atomicWriteJsonSync(testFile, data);

    assert.ok(fs.existsSync(testFile));
    const parsed = JSON.parse(fs.readFileSync(testFile, 'utf8'));
    assert.deepEqual(parsed, data);

    // Verify no stray .tmp files exist
    const dir = path.dirname(testFile);
    const files = fs.readdirSync(dir);
    const tmpFiles = files.filter((f) => f.startsWith('test_atomic_config.json.tmp'));
    assert.equal(tmpFiles.length, 0);
  } finally {
    if (fs.existsSync(testFile)) fs.unlinkSync(testFile);
  }
});

test('loadConfig normalizes termsAgreedUserIds and configService helpers work', () => {
  const {
    hasUserAgreedTerms,
    recordUserTermsAgreement,
  } = require('../src/services/configService');

  const config = {
    termsAgreedUserIds: ['111222'],
  };

  assert.equal(hasUserAgreedTerms(config, '111222'), true);
  assert.equal(hasUserAgreedTerms(config, '333444'), false);
  assert.equal(hasUserAgreedTerms(config, ''), false);
  assert.equal(hasUserAgreedTerms(null, '111222'), false);

  const res = recordUserTermsAgreement(config, '333444');
  assert.equal(res, true);
  assert.equal(hasUserAgreedTerms(config, '333444'), true);
  assert.equal(recordUserTermsAgreement(config, '333444'), false);
});
