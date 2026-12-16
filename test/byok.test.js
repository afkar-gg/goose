process.env.BYOK_ENCRYPTION_KEY = 'synthetic-test-secret';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  encryptSecret,
  decryptSecret,
  maskApiKey,
  getGuildTier,
  setGuildTier,
  setGuildByokKey,
  getGuildByokKey,
  removeGuildByokKey,
} = require('../src/services/configService');

test('encryptSecret and decryptSecret work with encryption key', () => {
  const secretKey = 'my-super-secret-key-12345';
  const plainText = 'gsk_test_api_key_987654321';

  const encrypted = encryptSecret(plainText, secretKey);
  assert.equal(encrypted.startsWith('enc:'), true);
  assert.notEqual(encrypted, plainText);

  const decrypted = decryptSecret(encrypted, secretKey);
  assert.equal(decrypted, plainText);
});

test('unencrypted keys cannot be stored or read', () => {
  const plainText = 'gsk_test_api_key_987654321';
  assert.equal(encryptSecret(plainText, ''), '');
  assert.equal(decryptSecret(plainText, 'configured'), '');
  assert.equal(decryptSecret(encryptSecret(plainText, 'one'), 'two'), '');
});

test('maskApiKey masks keys properly', () => {
  assert.equal(maskApiKey('gsk_1234567890abcdef'), 'gsk_...cdef');
  assert.equal(maskApiKey('short'), '****');
  assert.equal(maskApiKey(''), 'none');
});

test('guild tier management and BYOK keys per guild', () => {
  const testGuildId = '999888777666555444';
  removeGuildByokKey(testGuildId);
  setGuildTier(testGuildId, 'free');

  assert.equal(getGuildTier(testGuildId), 'free');


  setGuildTier(testGuildId, 'voter', 3600_000);
  assert.equal(getGuildTier(testGuildId), 'voter');

  setGuildTier(testGuildId, 'free');
  assert.equal(getGuildTier(testGuildId), 'free');

  const setRes = setGuildByokKey(testGuildId, 'groq', 'gsk_sample123456789');
  assert.equal(setRes, true);

  const byok = getGuildByokKey(testGuildId);
  assert.equal(byok.provider, 'groq');
  assert.equal(byok.apiKey, 'gsk_sample123456789');
  assert.equal(byok.maskedKey, 'gsk_...6789');

  const removeRes = removeGuildByokKey(testGuildId);
  assert.equal(removeRes, true);
  assert.equal(getGuildByokKey(testGuildId), null);
});
