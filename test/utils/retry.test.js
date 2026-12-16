const test = require('node:test');
const assert = require('node:assert/strict');

const { computeRetryDelayMs } = require('../../src/utils/retry');

test('computeRetryDelayMs uses base delay for first attempt', () => {
  const config = { baseDelayMs: 250, maxDelayMs: 750 };
  const result = computeRetryDelayMs({}, 1, config);
  assert.equal(result, 250);
});

test('computeRetryDelayMs doubles delay for subsequent attempts', () => {
  const config = { baseDelayMs: 250, maxDelayMs: 750 };
  const result = computeRetryDelayMs({}, 2, config);
  assert.equal(result, 500);
});

test('computeRetryDelayMs caps at maxDelayMs', () => {
  const config = { baseDelayMs: 250, maxDelayMs: 750 };
  const result = computeRetryDelayMs({}, 5, config);
  assert.equal(result, 750);
});

test('computeRetryDelayMs uses retryAfterMs hint when available', () => {
  const config = { baseDelayMs: 250, maxDelayMs: 750 };
  const err = { retryAfterMs: 100 };
  const result = computeRetryDelayMs(err, 1, config);
  assert.equal(result, 100);
});

test('computeRetryDelayMs caps retryAfterMs hint at maxDelayMs', () => {
  const config = { baseDelayMs: 250, maxDelayMs: 750 };
  const err = { retryAfterMs: 1000 };
  const result = computeRetryDelayMs(err, 1, config);
  assert.equal(result, 750);
});

test('computeRetryDelayMs uses default config when not provided', () => {
  const result = computeRetryDelayMs({}, 1);
  assert.equal(result, 250);
});
