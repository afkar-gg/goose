const test = require('node:test');
const assert = require('node:assert/strict');

const {
  detectReplyLanguage,
  getLocalizedAttachmentNotice,
  normalizeLocale,
} = require('../src/ai/localeGuard');

test('detectReplyLanguage recognizes slang and multilingual text', () => {
  const locale1 = detectReplyLanguage({ messageText: 'tolong cek lampiran ini dong' });
  assert.equal(locale1, 'id');

  const locale2 = detectReplyLanguage({
    messageText: 'jirla',
    repliedText: 'ya gitu kok aneh banget',
  });
  assert.equal(locale2, 'id');

  const locale3 = detectReplyLanguage({ messageText: 'por favor revisa este archivo adjunto' });
  assert.equal(locale3, 'es');
});

test('returns localized unsupported media notice', () => {
  const text = getLocalizedAttachmentNotice('media_unsupported', 'id');
  assert.equal(text.includes('belum didukung') || text.includes('tidak didukung'), true);
  assert.equal(text.toLowerCase().includes('gif'), true);
});

test('normalizes locale and falls back to english', () => {
  assert.equal(normalizeLocale('es-MX'), 'es');
  const text = getLocalizedAttachmentNotice('attachments_disabled', 'xx');
  assert.equal(typeof text, 'string');
  assert.equal(text.length > 0, true);
});
