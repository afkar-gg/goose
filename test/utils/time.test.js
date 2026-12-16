const test = require('node:test');
const assert = require('node:assert/strict');

const { parseDurationToMs, sleep } = require('../../src/utils/time');

test('parseDurationToMs supports fixed 28-day months and 365-day years', () => {
  assert.equal(parseDurationToMs('1mo'), 28 * 24 * 60 * 60 * 1000);
  assert.equal(parseDurationToMs('1y'), 365 * 24 * 60 * 60 * 1000);
  assert.equal(parseDurationToMs('1y 2mo'), 421 * 24 * 60 * 60 * 1000);
});

test('sleep resolves after specified time', async () => {
  const start = Date.now();
  await sleep(50);
  const elapsed = Date.now() - start;
  assert.ok(elapsed >= 40);
});

test('sleep resolves immediately for 0 ms', async () => {
  const start = Date.now();
  await sleep(0);
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 50);
});

test('sleep resolves immediately for negative values', async () => {
  const start = Date.now();
  await sleep(-100);
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 50);
});

test('sleep resolves immediately for non-numeric values', async () => {
  const start = Date.now();
  await sleep('invalid');
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 50);
});
