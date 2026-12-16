const test = require('node:test');
const assert = require('node:assert/strict');

const { parseOpenAiText } = require('../../src/utils/openai');

test('parseOpenAiText returns string input directly', () => {
  assert.equal(parseOpenAiText('hello'), 'hello');
});

test('parseOpenAiText trims whitespace', () => {
  assert.equal(parseOpenAiText('  hello  '), 'hello');
});

test('parseOpenAiText extracts text from object', () => {
  assert.equal(parseOpenAiText({ text: 'hello' }), 'hello');
});

test('parseOpenAiText extracts content from object', () => {
  assert.equal(parseOpenAiText({ content: 'hello' }), 'hello');
});

test('parseOpenAiText extracts output_text from object', () => {
  assert.equal(parseOpenAiText({ output_text: 'hello' }), 'hello');
});

test('parseOpenAiText filters non-text types', () => {
  assert.equal(parseOpenAiText({ type: 'image', text: 'hello' }), '');
});

test('parseOpenAiText joins array parts', () => {
  assert.equal(parseOpenAiText([{ text: 'hello' }, { text: 'world' }]), 'hello world');
});

test('parseOpenAiText handles string array', () => {
  assert.equal(parseOpenAiText(['hello', 'world']), 'hello world');
});

test('parseOpenAiText filters non-text types in array', () => {
  assert.equal(parseOpenAiText([{ type: 'image', text: 'hello' }, { text: 'world' }]), 'world');
});

test('parseOpenAiText returns empty for null/undefined', () => {
  assert.equal(parseOpenAiText(null), '');
  assert.equal(parseOpenAiText(undefined), '');
});
