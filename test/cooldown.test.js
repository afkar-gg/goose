const test = require('node:test');
const assert = require('node:assert/strict');

const { createCooldownTracker } = require('../src/utils/cooldown');

test('cooldown tracker blocks repeats inside the window and prunes old entries', () => {
  const tracker = createCooldownTracker({ cooldownMs: 1000 });
  assert.equal(tracker.hit('a', 0), true);
  assert.equal(tracker.hit('a', 500), false);
  assert.equal(tracker.hit('a', 1000), true);
  tracker.prune(5000);
  assert.equal(tracker.size(), 0);
});

test('cooldown tracker never grows past its cap', () => {
  const tracker = createCooldownTracker({ cooldownMs: 60_000, maxEntries: 3 });
  for (let i = 0; i < 10; i++) tracker.hit(`user${i}`, i);
  assert.equal(tracker.size(), 3);
});
