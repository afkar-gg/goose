const test = require('node:test');
const assert = require('node:assert/strict');

const { createMediaDescriber, splitCaptionAndOcr } = require('../src/ai/mediaDescriber');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]);

test('splitCaptionAndOcr separates caption and OCR lines', () => {
  assert.deepEqual(splitCaptionAndOcr('Caption: a cat\nOCR: hello'), { caption: 'a cat', ocrText: 'hello' });
  assert.deepEqual(splitCaptionAndOcr('just a dog'), { caption: 'just a dog', ocrText: '' });
});

test('images skip gemini when it is not routed and use groq vision instead', async () => {
  const used = [];
  const describe = createMediaDescriber({
    getReadyKeys: () => ['key'],
    isGeminiAllowed: () => false,
    geminiMediaAnalyze: async () => { used.push('gemini'); return 'gemini caption'; },
    groqImageCaption: async () => { used.push('groq'); return 'a red car'; },
    fetchBuffer: async () => PNG,
  });
  const text = await describe([{ name: 'car.png', url: 'https://cdn/car.png', contentType: 'image/png', size: 10 }]);
  assert.deepEqual(used, ['groq']);
  assert.match(text, /car\.png/);
  assert.match(text, /a red car/);
});

test('text attachments are read and unreadable files are reported', async () => {
  const describe = createMediaDescriber({ getReadyKeys: () => [] });
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: true, arrayBuffer: async () => Buffer.from('print("hi")') });
  try {
    const text = await describe([
      { name: 'script.lua', url: 'https://cdn/script.lua', contentType: 'text/plain', size: 11 },
      { name: 'archive.zip', url: 'https://cdn/archive.zip', contentType: 'application/zip', size: 5 },
    ]);
    assert.match(text, /print\("hi"\)/);
    assert.match(text, /archive\.zip: could not be read/);
  } finally {
    global.fetch = originalFetch;
  }
});
