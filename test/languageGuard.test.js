const test = require('node:test');
const assert = require('node:assert/strict');

const {
  isLikelyEnglishText,
  shouldRetryForLocaleMismatch,
} = require('../src/ai/localeGuard');

test('detects likely english output', () => {
  assert.equal(isLikelyEnglishText('i can help you with that right now'), true);
});

test('does not classify japanese text as english', () => {
  assert.equal(isLikelyEnglishText('こんにちは それはできます'), false);
});

test('does not retry for locale mismatch (trusts natural AI instinct)', () => {
  const shouldRetryJa = shouldRetryForLocaleMismatch({
    expectedLocale: 'ja',
    userText: '日本語で話して',
    outputText: 'i can help with that',
  });
  assert.equal(shouldRetryJa, false);

  const shouldRetryId = shouldRetryForLocaleMismatch({
    expectedLocale: 'id',
    userText: 'tolong bantu aku cek ini',
    outputText: 'i can check that for you',
  });
  assert.equal(shouldRetryId, false);

  const shouldRetryEn = shouldRetryForLocaleMismatch({
    expectedLocale: 'en',
    userText: 'help me',
    outputText: 'sure i can help',
  });
  assert.equal(shouldRetryEn, false);
});
