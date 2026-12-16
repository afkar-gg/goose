const test = require('node:test');
const assert = require('node:assert/strict');
const { handleTranslateCommand } = require('../src/commands/translateCommand');

test('handleTranslateCommand sends usage embed if no source text provided', async () => {
  let replyPayload = null;
  const mockMessage = {
    reference: null,
    channel: {},
  };

  const replyCommand = async (msg, payload) => {
    replyPayload = payload;
  };

  await handleTranslateCommand({
    message: mockMessage,
    args: [],
    prefix: 's.',
    replyCommand,
  });

  assert.ok(replyPayload && replyPayload.embeds);
  assert.equal(replyPayload.embeds[0].data.title, 'AI Translate Usage');
});

test('handleTranslateCommand executes translation and sends embed without emojis', async () => {
  let replyPayload = null;
  const mockMessage = {
    reference: null,
    channel: {},
  };

  const replyCommand = async (msg, payload) => {
    replyPayload = payload;
  };

  const mockCallAiInference = async () => JSON.stringify({
    sourceLanguage: 'Indonesian',
    sourceLangCode: 'ID',
    targetLanguage: 'English',
    targetLangCode: 'EN',
    langPair: 'ID-EN',
    translatedText: 'This is super cool bro',
    slangNotes: 'bro is informal address',
  });

  await handleTranslateCommand({
    message: mockMessage,
    args: ['english', 'lu', 'emang', 'keren', 'bro'],
    prefix: 's.',
    callAiInference: mockCallAiInference,
    replyCommand,
  });

  assert.ok(replyPayload && replyPayload.embeds);
  const embed = replyPayload.embeds[0].data;
  assert.equal(embed.title, 'AI Translation [Indonesian -> English]');
  assert.equal(embed.fields[0].name, 'Original Text');
  assert.equal(embed.fields[0].value, 'lu emang keren bro');
  assert.equal(embed.fields[1].name, 'Translation');
  assert.equal(embed.fields[1].value, 'This is super cool bro');
  assert.equal(embed.fields[2].name, 'Slang & Nuance Notes');
  assert.equal(embed.fields[2].value, 'bro is informal address');
  assert.ok(!embed.fields.some((f) => f.name === 'Language Pair'));
});

test('handleTranslateCommand translates replied message content', async () => {
  let replyPayload = null;
  const mockMessage = {
    reference: { messageId: '123' },
    referencedMessage: { content: 'halo opo kabare' },
    channel: {},
  };

  const replyCommand = async (msg, payload) => {
    replyPayload = payload;
  };

  const mockCallAiInference = async () => JSON.stringify({
    sourceLanguage: 'Javanese',
    sourceLangCode: 'JV',
    targetLanguage: 'English',
    targetLangCode: 'EN',
    langPair: 'JV-EN',
    translatedText: 'Hello how are you',
    slangNotes: '',
  });

  await handleTranslateCommand({
    message: mockMessage,
    args: ['english'],
    prefix: 's.',
    callAiInference: mockCallAiInference,
    replyCommand,
  });

  assert.ok(replyPayload && replyPayload.embeds);
  const embed = replyPayload.embeds[0].data;
  assert.equal(embed.title, 'AI Translation [Javanese -> English]');
  assert.equal(embed.fields[0].value, 'halo opo kabare');
  assert.equal(embed.fields[1].value, 'Hello how are you');
});

test('handleTranslateCommand parses the plain text model reply', async () => {
  let replyPayload = null;
  const mockMessage = { reference: null, channel: {} };
  const replyCommand = async (msg, payload) => {
    replyPayload = payload;
  };

  await handleTranslateCommand({
    message: mockMessage,
    args: ['english', 'gabisa napas'],
    prefix: 's.',
    callAiInference: async () => 'LANG: Indonesian\n---\nI cannot breathe',
    replyCommand,
  });

  const embed = replyPayload.embeds[0].data;
  assert.equal(embed.title, 'AI Translation [Indonesian -> English]');
  assert.equal(embed.fields[1].value, 'I cannot breathe');
  assert.ok(!embed.fields.some((f) => f.name === 'Slang & Nuance Notes'));
});

test('handleTranslateCommand adds the notes field when --notes is passed', async () => {
  let replyPayload = null;
  const mockMessage = { reference: null, channel: {} };
  const replyCommand = async (msg, payload) => {
    replyPayload = payload;
  };

  await handleTranslateCommand({
    message: mockMessage,
    args: ['english', 'gabisa napas', '--notes'],
    prefix: 's.',
    callAiInference: async () => 'LANG: Indonesian\n---\nI cannot breathe\nNOTES: literal "cannot breathe"',
    replyCommand,
  });

  const embed = replyPayload.embeds[0].data;
  assert.equal(embed.fields[1].value, 'I cannot breathe');
  assert.equal(embed.fields[2].name, 'Slang & Nuance Notes');
});

test('handleTranslateCommand includeNotes option overrides the --notes argument', async () => {
  let replyPayload = null;
  const mockMessage = { reference: null, channel: {} };
  const replyCommand = async (msg, payload) => {
    replyPayload = payload;
  };

  await handleTranslateCommand({
    message: mockMessage,
    args: ['english', 'gabisa napas'],
    prefix: 's.',
    includeNotes: true,
    callAiInference: async () => 'LANG: Indonesian\n---\nI cannot breathe\nNOTES: literal',
    replyCommand,
  });

  assert.equal(replyPayload.embeds[0].data.fields[2].name, 'Slang & Nuance Notes');
});

test('handleTranslateCommand clamps long text to the discord embed field limit', async () => {
  let replyPayload = null;
  const mockMessage = { reference: null, channel: {} };
  const replyCommand = async (msg, payload) => {
    replyPayload = payload;
  };

  const longText = 'a'.repeat(1500);

  await handleTranslateCommand({
    message: mockMessage,
    args: ['english', longText],
    prefix: 's.',
    callAiInference: async () => `LANG: English\n---\n${'b'.repeat(1500)}`,
    replyCommand,
  });

  const embed = replyPayload.embeds[0].data;
  for (const field of embed.fields) {
    assert.ok(field.value.length <= 1024, `field ${field.name} is ${field.value.length} chars`);
  }
});
