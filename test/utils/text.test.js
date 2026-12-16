const test = require('node:test');
const assert = require('node:assert/strict');

const { truncateForLog, escapeRegex } = require('../../src/utils/text');

test('truncateForLog returns short text unchanged', () => {
  assert.equal(truncateForLog('hello'), 'hello');
});

test('truncateForLog truncates long text', () => {
  const longText = 'a'.repeat(400);
  const result = truncateForLog(longText);
  assert.ok(result.length < 400);
  assert.ok(result.endsWith('...'));
});

test('truncateForLog respects custom maxLen', () => {
  const text = 'hello world';
  const result = truncateForLog(text, 5);
  assert.equal(result, 'hello...');
});

test('truncateForLog normalizes whitespace', () => {
  const text = '  hello   world  ';
  const result = truncateForLog(text);
  assert.equal(result, 'hello world');
});

test('truncateForLog handles null/undefined', () => {
  assert.equal(truncateForLog(null), '');
  assert.equal(truncateForLog(undefined), '');
});

test('escapeRegex escapes special characters', () => {
  assert.equal(escapeRegex('hello.world'), 'hello\\.world');
  assert.equal(escapeRegex('hello+world'), 'hello\\+world');
  assert.equal(escapeRegex('hello*world'), 'hello\\*world');
});
