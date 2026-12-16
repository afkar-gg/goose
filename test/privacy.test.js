const test = require('node:test');
const assert = require('node:assert/strict');
const { stripMemorySaveInstruction } = require('../src/ai/skills/memorySkill');
const { createPresenceDashboard } = require('../src/services/presenceDashboard');
const { recordServerAiDebug, getServerAiDebug, clearServerAiDebug, formatServerDebugOutput } = require('../src/services/aiDebugStateService');

test('legacy memory directives are discarded', () => {
  assert.equal(stripMemorySaveInstruction('hello MEMORY_SAVE: {"type":"word","value":"private"}'), 'hello');
});

test('diagnostics discard user content, respect disablement and expire', t => {
  let clock = 1;
  t.mock.method(Date, 'now', () => clock);
  const input = {
    provider: 'groq', model: 'model', durationMs: 1, userMessage: 'secret', rawOutput: 'secret',
    skillsUsed: [{ name: 'search', args: 'secret', outputSummary: 'secret' }],
  };
  recordServerAiDebug('guild', input);
  assert.doesNotMatch(JSON.stringify(getServerAiDebug('guild')), /secret/);
  assert.doesNotMatch(formatServerDebugOutput('guild', {}), /groq/);
  clock += 120_000;
  assert.equal(getServerAiDebug('guild'), null);
  recordServerAiDebug('guild', input);
  clearServerAiDebug('guild');
  assert.equal(getServerAiDebug('guild'), null);
});

test('presence counts exclude opted-out users, other guilds and expired updates', t => {
  let clock = 1000;
  t.mock.method(Date, 'now', () => clock);
  const config = { presenceOptOutUserIds: ['hidden'] };
  const dashboard = createPresenceDashboard(config);
  for (const userId of ['included', 'hidden']) {
    dashboard.update({ userId, guild: { id: 'g' }, status: 'online', activities: [{ type: 0, name: 'private' }] });
  }
  assert.match(dashboard.render('g'), /Online 1/);
  assert.doesNotMatch(dashboard.render('g'), /private|included|hidden/);
  assert.match(dashboard.render('other'), /Online 0/);
  dashboard.forgetUser('included');
  assert.match(dashboard.render('g'), /Online 0/);
  dashboard.update({ userId: 'included', guild: { id: 'g' }, status: 'idle' });
  clock += 120_000;
  assert.match(dashboard.render('g'), /Idle 0/);
});

test('inference without confirmation never reaches a network provider', t => {
  const { inferenceRequest } = require('../src/services/inferenceRequest');
  const fetch = t.mock.method(globalThis, 'fetch', () => {});
  assert.throws(() => inferenceRequest('unapproved', 'https://example.org', {}), /disabled/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('guild removal drops only the departing server settings and usage', () => {
  const { removeGuildData } = require('../src/services/configService');
  const config = {
    guilds: { left: { byok: { apiKey: 'test' } }, kept: {} },
    responseLeaderboardStats: { left: {}, kept: {} },
    responseLeaderboards: [{ guildId: 'left' }, { guildId: 'kept' }],
    aiServerLimits: { usage: { left: {}, kept: {} }, unlimitedGuildIds: ['left', 'kept'] },
  };
  removeGuildData(config, 'left');
  assert.deepEqual(config.guilds, { kept: {} });
  assert.deepEqual(config.responseLeaderboardStats, { kept: {} });
  assert.deepEqual(config.responseLeaderboards, [{ guildId: 'kept' }]);
  assert.deepEqual(config.aiServerLimits, { usage: { kept: {} }, unlimitedGuildIds: ['kept'] });
});

test('keys cannot be saved when the operator has no encryption secret', t => {
  const runtime = require('../src/services/runtimeConfig');
  const { setGuildByokKey } = require('../src/services/configService');
  const previous = runtime.BYOK_ENCRYPTION_KEY;
  t.after(() => { runtime.BYOK_ENCRYPTION_KEY = previous; });
  runtime.BYOK_ENCRYPTION_KEY = '';
  const config = { guilds: {} };
  assert.equal(setGuildByokKey('guild', 'groq', 'fake', config), false);
  assert.deepEqual(config.guilds, {});
});
