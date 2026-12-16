const test = require('node:test');
const assert = require('node:assert/strict');

const { detectScriptLocale } = require('../../src/utils/i18n');

test('detectScriptLocale returns empty for empty input', () => {
  assert.equal(detectScriptLocale(''), '');
  assert.equal(detectScriptLocale(null), '');
  assert.equal(detectScriptLocale(undefined), '');
});

test('detectScriptLocale returns empty for English text', () => {
  assert.equal(detectScriptLocale('Hello world'), '');
});

test('detectScriptLocale detects Arabic', () => {
  assert.equal(detectScriptLocale('مرحبا'), 'ar');
});

test('detectScriptLocale detects Russian', () => {
  assert.equal(detectScriptLocale('Привет'), 'ru');
});

test('detectScriptLocale detects Japanese', () => {
  assert.equal(detectScriptLocale('こんにちは'), 'ja');
});

test('detectScriptLocale detects Korean', () => {
  assert.equal(detectScriptLocale('안녕하세요'), 'ko');
});

test('detectScriptLocale detects Chinese', () => {
  assert.equal(detectScriptLocale('你好'), 'zh');
});

test('detectScriptLocale detects additional scripts', () => {
  assert.equal(detectScriptLocale('नमस्ते'), 'hi');
  assert.equal(detectScriptLocale('สวัสดี'), 'th');
  assert.equal(detectScriptLocale('Γεια σου'), 'el');
  assert.equal(detectScriptLocale('Привіт'), 'uk');
});
