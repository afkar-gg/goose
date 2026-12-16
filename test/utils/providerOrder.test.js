const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizeInferenceProviderOrder } = require('../../src/utils/providerOrder');

test('normalizeInferenceProviderOrder returns all providers for empty input', () => {
  const result = normalizeInferenceProviderOrder([], ['groq', 'huggingface', 'gemini']);
  assert.deepEqual(result, ['groq', 'huggingface', 'gemini']);
});

test('normalizeInferenceProviderOrder filters invalid providers', () => {
  const result = normalizeInferenceProviderOrder(['groq', 'invalid'], ['groq', 'huggingface', 'gemini']);
  assert.deepEqual(result, ['groq', 'huggingface', 'gemini']);
});

test('normalizeInferenceProviderOrder deduplicates providers', () => {
  const result = normalizeInferenceProviderOrder(['groq', 'groq'], ['groq', 'huggingface', 'gemini']);
  assert.deepEqual(result, ['groq', 'huggingface', 'gemini']);
});

test('normalizeInferenceProviderOrder returns ordered unique providers', () => {
  const result = normalizeInferenceProviderOrder(['huggingface', 'groq'], ['groq', 'huggingface', 'gemini']);
  assert.deepEqual(result, ['huggingface', 'groq']);
});

test('normalizeInferenceProviderOrder handles single provider', () => {
  const result = normalizeInferenceProviderOrder(['groq'], ['groq', 'huggingface', 'gemini']);
  assert.deepEqual(result, ['groq', 'huggingface', 'gemini']);
});

test('normalizeInferenceProviderOrder normalizes case', () => {
  const result = normalizeInferenceProviderOrder(['GROQ'], ['groq', 'huggingface', 'gemini']);
  assert.deepEqual(result, ['groq', 'huggingface', 'gemini']);
});
