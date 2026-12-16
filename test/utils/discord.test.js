const test = require('node:test');
const assert = require('node:assert/strict');

const {
  defaultCommandAllowedMentions,
  toEmbedFieldValue,
} = require('../../src/utils/discord');

test('defaultCommandAllowedMentions returns correct structure', () => {
  const result = defaultCommandAllowedMentions();
  assert.deepEqual(result, {
    parse: [],
    roles: [],
    users: [],
    repliedUser: true,
  });
});

test('toEmbedFieldValue handles plain strings and default fallback', () => {
  assert.equal(toEmbedFieldValue('hello world'), 'hello world');
  assert.equal(toEmbedFieldValue(''), '-');
  assert.equal(toEmbedFieldValue(null), '-');
  assert.equal(toEmbedFieldValue(undefined), '-');
  assert.equal(toEmbedFieldValue('   '), '-');
});

test('toEmbedFieldValue supports string fallback', () => {
  assert.equal(toEmbedFieldValue('', 'N/A'), 'N/A');
  assert.equal(toEmbedFieldValue(null, 'No text provided'), 'No text provided');
});

test('toEmbedFieldValue safely handles options object without returning object', () => {
  // Critical regression test: passing { maxLength: 1024 } to empty string must return string, not the object!
  const result1 = toEmbedFieldValue('', { maxLength: 1024 });
  assert.equal(typeof result1, 'string');
  assert.equal(result1, '-');

  const result2 = toEmbedFieldValue('   ', { maxLength: 1024, fallback: '(empty)' });
  assert.equal(typeof result2, 'string');
  assert.equal(result2, '(empty)');

  const result3 = toEmbedFieldValue(null, { maxLength: 1024 });
  assert.equal(result3, '-');
});

test('toEmbedFieldValue truncates strings exceeding maxLength', () => {
  const longText = 'a'.repeat(2000);
  const result = toEmbedFieldValue(longText, { maxLength: 100 });
  assert.equal(result.length, 100);
  assert.equal(result.endsWith('...'), true);
});

test('toEmbedFieldValue converts objects to stringified JSON', () => {
  const result = toEmbedFieldValue({ reason: 'blocked' });
  assert.equal(result, '{"reason":"blocked"}');
});
