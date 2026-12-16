const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizeStringList, normalizeSnowflakeList } = require('../../src/utils/sanitize');

test('normalizeStringList returns empty array for non-array input', () => {
  assert.deepEqual(normalizeStringList(null), []);
  assert.deepEqual(normalizeStringList(undefined), []);
  assert.deepEqual(normalizeStringList('string'), []);
});

test('normalizeStringList trims and deduplicates', () => {
  const result = normalizeStringList(['  hello  ', 'world', 'hello']);
  assert.deepEqual(result, ['hello', 'world']);
});

test('normalizeStringList filters empty strings', () => {
  const result = normalizeStringList(['hello', '', '  ', 'world']);
  assert.deepEqual(result, ['hello', 'world']);
});

test('normalizeSnowflakeList returns empty array for non-array input', () => {
  assert.deepEqual(normalizeSnowflakeList(null), []);
  assert.deepEqual(normalizeSnowflakeList(undefined), []);
});

test('normalizeSnowflakeList filters invalid snowflakes', () => {
  const result = normalizeSnowflakeList(['123456789012345678', 'short', '123']);
  assert.deepEqual(result, ['123456789012345678']);
});

test('normalizeSnowflakeList deduplicates', () => {
  const result = normalizeSnowflakeList(['123456789012345678', '123456789012345678']);
  assert.deepEqual(result, ['123456789012345678']);
});

test('normalizeSnowflakeList trims whitespace', () => {
  const result = normalizeSnowflakeList(['  123456789012345678  ']);
  assert.deepEqual(result, ['123456789012345678']);
});
