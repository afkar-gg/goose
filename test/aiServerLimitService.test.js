const test = require('node:test');
const assert = require('node:assert/strict');

const { createAiServerLimitService } = require('../src/services/aiServerLimitService');

function makeService(initial = {}) {
  const config = initial;
  const saves = [];
  const service = createAiServerLimitService({
    config,
    saveConfig: (cfg) => saves.push(cfg),
  });
  return { service, config, saves };
}

test('aiServerLimitService defaults to limit 500 and no unlimited', () => {
  const { service, config } = makeService({});
  service.ensureLimits();
  assert.equal(config.aiServerLimits.defaultLimit, 500);
  assert.equal(config.aiServerLimits.resetPeriodMs, 86400000);
  assert.deepEqual(config.aiServerLimits.unlimitedGuildIds, []);
  assert.ok(JSON.stringify(config.aiServerLimits).includes('"usage":{}') || typeof config.aiServerLimits.usage === 'object');
});

test('aiServerLimitService unlimited guild returns Infinity and no gating', () => {
  const { service } = makeService({
    aiServerLimits: { defaultLimit: 10, resetPeriodMs: 86400000, unlimitedGuildIds: ['999'], usage: {} },
  });
  service.setUnlimited('999', true);
  assert.equal(service.isUnlimited('999'), true);
  assert.equal(service.getEffectiveLimit('999'), Infinity);

  const slot = service.reserveSlot('999');
  assert.equal(slot.unlimited, true);
  assert.equal(slot.limitReached, false);
  assert.equal(slot.count, 0);
  assert.equal(slot.remaining, Infinity);
});

test('aiServerLimitService reserveSlot does not exceed configured limit', () => {
  const { service } = makeService({
    aiServerLimits: { defaultLimit: 2, resetPeriodMs: 86400000, unlimitedGuildIds: [], usage: {} },
  });

  const first = service.reserveSlot('111');
  assert.equal(first.count, 1);
  assert.equal(first.limitReached, false);
  assert.equal(first.remaining, 1);

  const second = service.reserveSlot('111');
  assert.equal(second.count, 2);
  assert.equal(second.limitReached, false);
  assert.equal(second.remaining, 0);

  const third = service.reserveSlot('111');
  assert.equal(third.count, 2);
  assert.equal(third.limitReached, true);
  assert.equal(third.remaining, 0);
});

test('aiServerLimitService usage reset after period', () => {
  const { service, config } = makeService({
    aiServerLimits: { defaultLimit: 1, resetPeriodMs: 1000, unlimitedGuildIds: [], usage: {} },
  });
  config.aiServerLimits.usage['222'] = { startedAt: Date.now() - 2000, count: 1 };

  const slot = service.reserveSlot('222');
  assert.equal(config.aiServerLimits.usage['222'].count, 1);
  assert.equal(slot.count, 1);
  assert.equal(slot.limitReached, false);
  assert.equal(slot.remaining, 0);
});

test('aiServerLimitService per-guild usage isolation', () => {
  const { service } = makeService({
    aiServerLimits: { defaultLimit: 3, resetPeriodMs: 86400000, unlimitedGuildIds: [], usage: {} },
  });
  service.reserveSlot('aaa');
  service.reserveSlot('aaa');
  const b = service.reserveSlot('bbb');
  assert.equal(b.count, 1);
  assert.equal(b.remaining, 2);
  assert.equal(service.readStatus('aaa').count, 2);
});

test('aiServerLimitService unlimited status persists via saveConfig', () => {
  const { service, config, saves } = makeService({
    aiServerLimits: { defaultLimit: 5, resetPeriodMs: 86400000, unlimitedGuildIds: [], usage: {} },
  });
  service.setUnlimited('888', true);
  assert.deepEqual(config.aiServerLimits.unlimitedGuildIds, ['888']);
  assert.ok(saves.length >= 1);

  service.setUnlimited('888', false);
  assert.deepEqual(config.aiServerLimits.unlimitedGuildIds, []);
});

test('aiServerLimitService resetUsage zeroes the count', () => {
  const { service } = makeService({
    aiServerLimits: { defaultLimit: 5, resetPeriodMs: 86400000, unlimitedGuildIds: [], usage: {} },
  });
  service.reserveSlot('123');
  service.reserveSlot('123');
  const reset = service.resetUsage('123');
  assert.equal(reset.count, 0);
  assert.equal(service.readStatus('123').count, 0);
});

test('aiServerLimitService reads human status for admin', () => {
  const { service } = makeService({
    aiServerLimits: { defaultLimit: 10, resetPeriodMs: 86400000, unlimitedGuildIds: [], usage: {} },
  });
  service.reserveSlot('777');
  const status = service.readStatus('777');
  assert.equal(status.limit, 10);
  assert.equal(status.count, 1);
  assert.equal(status.remaining, 9);
  assert.equal(status.unlimited, false);
  assert.ok(status.resetsInMs > 0 && status.resetsInMs <= 86400000);
});

test('aiServerLimitService setLimitForGuild overrides default', () => {
  const { service, config } = makeService({
    aiServerLimits: { defaultLimit: 10, resetPeriodMs: 86400000, unlimitedGuildIds: [], usage: {} },
  });
  const res = service.setLimitForGuild('555', 3);
  assert.equal(res.ok, true);
  assert.equal(service.getLimitForGuild('555'), 3);
  const invalid = service.setLimitForGuild('555', 'abc');
  assert.equal(invalid.ok, false);
  service.setLimitForGuild('555', 10);
  assert.equal(service.getLimitForGuild('555'), 10);
});

test('aiServerLimitService dumbNoticeReady only on first reached call per period', () => {
  const { service } = makeService({
    aiServerLimits: { defaultLimit: 2, resetPeriodMs: 86400000, unlimitedGuildIds: [], usage: {} },
  });
  service.reserveSlot('444');
  service.reserveSlot('444');
  const first = service.reserveSlot('444');
  assert.equal(first.limitReached, true);
  assert.equal(first.dumbNoticeReady, true);
  const second = service.reserveSlot('444');
  assert.equal(second.limitReached, true);
  assert.equal(second.dumbNoticeReady, false);
});

test('aiServerLimitService dumbNoticeReady fires again in a fresh period', () => {
  const { service, config } = makeService({
    aiServerLimits: { defaultLimit: 1, resetPeriodMs: 86400000, unlimitedGuildIds: [], usage: {} },
  });
  const periodMs = 86400000;
  const currentStart = Math.floor(Date.now() / periodMs) * periodMs;
  config.aiServerLimits.usage['666'] = {
    startedAt: currentStart,
    count: 1,
    dumbNotified: currentStart - periodMs,
  };
  const after = service.reserveSlot('666');
  assert.equal(after.limitReached, true);
  assert.equal(after.dumbNoticeReady, true);
});
