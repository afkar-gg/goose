const test = require('node:test');
const assert = require('node:assert/strict');
const {
  stripEmojis,
  buildTranslatePrompt,
  parseTranslateResponse,
  executeTranslation,
} = require('../src/services/translateService');

test('stripEmojis removes emoji characters cleanly', () => {
  assert.equal(stripEmojis('Hello 😀 World 🚀!'), 'Hello World !');
  assert.equal(stripEmojis('Plain text without emojis'), 'Plain text without emojis');
  assert.equal(stripEmojis('🌐 AI Translation [ID-EN]'), 'AI Translation [ID-EN]');
});

test('stripEmojis keeps typographic symbols that are not emoji', () => {
  assert.equal(stripEmojis('Trade™ mark and infoℹ and ‽really'), 'Trade™ mark and infoℹ and ‽really');
});

test('stripEmojis supports preserveGoose and preserveNewlines options', () => {
  const multiLineWithEmojis = 'Heading 📌\n\n- Key Point 1 🚀\n- Goose item 🪿\n\nConclusion ✨';
  const stripped = stripEmojis(multiLineWithEmojis, { preserveGoose: true, preserveNewlines: true });
  assert.equal(stripped, 'Heading\n\n- Key Point 1\n- Goose item 🪿\n\nConclusion');

  const noGoose = stripEmojis('Goose 🪿 and Cat 🐱', { preserveGoose: false });
  assert.equal(noGoose, 'Goose and Cat');

  const withGoose = stripEmojis('Goose 🪿 and Cat 🐱', { preserveGoose: true });
  assert.equal(withGoose, 'Goose 🪿 and Cat');
});

test('buildTranslatePrompt asks for plain text instead of a json schema', () => {
  const { systemPrompt, userPrompt } = buildTranslatePrompt({
    text: 'aku bangga sama kamu bro',
    targetLanguage: 'English',
  });
  assert.equal(userPrompt, 'aku bangga sama kamu bro');
  assert.match(systemPrompt, /Translate the user text into English/);
  assert.match(systemPrompt, /LANG:/);
  assert.match(systemPrompt, /^---$/m);
  assert.doesNotMatch(systemPrompt, /JSON/);
  assert.doesNotMatch(systemPrompt, /translatedText/);
  assert.ok(systemPrompt.length < 400, `system prompt should stay short, got ${systemPrompt.length}`);
});

test('buildTranslatePrompt only requests notes when includeNotes is set', () => {
  const without = buildTranslatePrompt({ text: 'hi', targetLanguage: 'English' });
  const with_ = buildTranslatePrompt({ text: 'hi', targetLanguage: 'English', includeNotes: true });
  assert.doesNotMatch(without.systemPrompt, /NOTES:/);
  assert.match(with_.systemPrompt, /NOTES:/);
});

test('parseTranslateResponse parses the plain text format', () => {
  const raw = 'LANG: Indonesian\n---\nI am so proud of you bro';
  const parsed = parseTranslateResponse(raw, 'English');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sourceLanguage, 'Indonesian');
  assert.equal(parsed.targetLanguage, 'English');
  assert.equal(parsed.translatedText, 'I am so proud of you bro');
  assert.equal(parsed.slangNotes, '');
});

test('parseTranslateResponse preserves line breaks in the translation', () => {
  const raw = 'LANG: Japanese\n---\nfirst line\n\nsecond line';
  const parsed = parseTranslateResponse(raw, 'English');
  assert.equal(parsed.translatedText, 'first line\n\nsecond line');
});

test('parseTranslateResponse strips notes out of the translated text', () => {
  const raw = 'LANG: Indonesian\n---\nI cannot breathe\nNOTES: "gabisa napas" is literally "cannot breathe"';
  const parsed = parseTranslateResponse(raw, 'English');
  assert.equal(parsed.translatedText, 'I cannot breathe');
  assert.match(parsed.slangNotes, /cannot breathe/);
});

test('parseTranslateResponse treats unstructured output as the translation', () => {
  const parsed = parseTranslateResponse('Just raw text translation result', 'Spanish');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.targetLanguage, 'Spanish');
  assert.equal(parsed.translatedText, 'Just raw text translation result');
  assert.equal(parsed.sourceLanguage, 'Auto-detected');
});

test('parseTranslateResponse still understands legacy json responses', () => {
  const legacy = JSON.stringify({
    sourceLanguage: 'Indonesian',
    targetLanguage: 'English',
    translatedText: 'You are awesome bro',
    slangNotes: 'bro is informal address',
  });
  const parsed = parseTranslateResponse(legacy, 'English');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sourceLanguage, 'Indonesian');
  assert.equal(parsed.translatedText, 'You are awesome bro');
  assert.equal(parsed.slangNotes, 'bro is informal address');
});

test('executeTranslation defaults to groq with a low temperature and no hot fallback', async () => {
  let capturedOptions = null;
  const mockAiCall = async (options) => {
    capturedOptions = options;
    return 'LANG: Indonesian\n---\nYou are awesome bro';
  };

  const result = await executeTranslation({
    text: 'lu emang keren bro',
    targetLanguage: 'English',
    callAiInference: mockAiCall,
  });

  assert.equal(result.ok, true);
  assert.equal(result.translatedText, 'You are awesome bro');
  assert.equal(capturedOptions.preferredProvider, 'groq');
  assert.equal(capturedOptions.temperature, 0.2);
  assert.equal(capturedOptions.fallbackTemperature, undefined);
});

test('executeTranslation scales maxTokens with the input length', async () => {
  const sizes = [];
  const mockAiCall = async (options) => {
    sizes.push(options.maxTokens);
    return 'LANG: English\n---\nok';
  };

  await executeTranslation({ text: 'hi', callAiInference: mockAiCall });
  await executeTranslation({ text: 'x'.repeat(2000), callAiInference: mockAiCall });

  assert.ok(sizes[1] > sizes[0], `expected longer text to allow more tokens: ${sizes}`);
  assert.ok(sizes[1] <= 1400, `maxTokens must stay bounded: ${sizes[1]}`);
});

test('executeTranslation refuses empty input without calling the model', async () => {
  let called = false;
  const result = await executeTranslation({
    text: '   ',
    callAiInference: async () => { called = true; return ''; },
  });
  assert.equal(result.ok, false);
  assert.equal(called, false);
});
