const test = require('node:test');
const assert = require('node:assert/strict');

const { buildInternalUrl } = require('../../src/utils/url');

test('buildInternalUrl creates URL with base and pathname', () => {
  const url = buildInternalUrl('/api/test', {}, 'https://example.com');
  assert.equal(url.href, 'https://example.com/api/test');
});

test('buildInternalUrl adds query parameters', () => {
  const url = buildInternalUrl('/api/test', { key: 'value', num: 123 }, 'https://example.com');
  assert.equal(url.searchParams.get('key'), 'value');
  assert.equal(url.searchParams.get('num'), '123');
});

test('buildInternalUrl skips null/undefined query values', () => {
  const url = buildInternalUrl('/api/test', { key: 'value', empty: null, undef: undefined }, 'https://example.com');
  assert.equal(url.searchParams.has('key'), true);
  assert.equal(url.searchParams.has('empty'), false);
  assert.equal(url.searchParams.has('undef'), false);
});

test('buildInternalUrl handles trailing slash in base', () => {
  const url = buildInternalUrl('/api/test', {}, 'https://example.com/');
  assert.equal(url.href, 'https://example.com/api/test');
});

test('buildInternalUrl throws for missing baseUrl', () => {
  assert.throws(() => buildInternalUrl('/api/test', {}, ''), /baseUrl is required/);
});
