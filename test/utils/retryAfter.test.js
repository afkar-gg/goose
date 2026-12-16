const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseRetryAfterMsFromHeaders,
  parseRetryAfterMsFromBody,
  extractRetryAfterMs,
} = require('../../src/utils/retryAfter');

test('parseRetryAfterMsFromHeaders returns 0 for missing header', () => {
  const headers = new Map();
  assert.equal(parseRetryAfterMsFromHeaders(headers), 0);
});

test('parseRetryAfterMsFromHeaders parses numeric seconds', () => {
  const headers = new Map([['retry-after', '30']]);
  assert.equal(parseRetryAfterMsFromHeaders(headers), 30000);
});

test('parseRetryAfterMsFromHeaders parses date string', () => {
  const futureDate = new Date(Date.now() + 5000);
  const headers = new Map([['retry-after', futureDate.toISOString()]]);
  const result = parseRetryAfterMsFromHeaders(headers);
  assert.ok(result > 0 && result <= 6000);
});

test('parseRetryAfterMsFromBody parses retry_after field', () => {
  const body = '{"retry_after": 5}';
  assert.equal(parseRetryAfterMsFromBody(body), 5000);
});

test('parseRetryAfterMsFromBody parses try again message', () => {
  const body = 'Rate limited. Try again in 10 seconds';
  assert.equal(parseRetryAfterMsFromBody(body), 10000);
});

test('parseRetryAfterMsFromBody parses milliseconds', () => {
  const body = 'Try again in 500ms';
  assert.equal(parseRetryAfterMsFromBody(body), 500);
});

test('parseRetryAfterMsFromBody parses minutes', () => {
  const body = 'Try again in 2 minutes';
  assert.equal(parseRetryAfterMsFromBody(body), 120000);
});

test('extractRetryAfterMs prefers headers over body', () => {
  const headers = new Map([['retry-after', '10']]);
  const body = '{"retry_after": 5}';
  assert.equal(extractRetryAfterMs({ headers, body }), 10000);
});

test('extractRetryAfterMs falls back to body', () => {
  const body = '{"retry_after": 5}';
  assert.equal(extractRetryAfterMs({ body }), 5000);
});
