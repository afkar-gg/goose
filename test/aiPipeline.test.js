const test = require('node:test');
const assert = require('node:assert/strict');

const {
  computeDynamicTemperature,
  buildAiSystemPrompt,
  buildRawAiSystemPrompt,
  buildLanguageLockSystemPrompt,
} = require('../src/ai/aiPipeline');

test('uses low band for simple short message', () => {
  const temperature = computeDynamicTemperature({
    messageText: 'yo',
    isRandomTrigger: false,
    editIntent: false,
    hasAttachments: false,
  });

  assert.equal(temperature, 0.5);
});

test('uses medium band for moderately complex message', () => {
  const temperature = computeDynamicTemperature({
    messageText: 'compare these two approaches and list pros and cons, then give a final recommendation?',
    isRandomTrigger: false,
    editIntent: false,
    hasAttachments: false,
  });

  assert.equal(temperature, 0.68);
});

test('uses high band for complex multi-step technical message', () => {
  const temperature = computeDynamicTemperature({
    messageText: [
      'I have a service failing in production with intermittent retries.',
      '1) analyze this stack trace and error flow.',
      '2) compare root cause candidates.',
      '3) provide a step-by-step fix plan and rollback path.',
      'Stack trace includes timeout => fetch() and nested async errors in middleware.',
    ].join('\n'),
    isRandomTrigger: false,
    editIntent: false,
    hasAttachments: false,
  });

  assert.equal(temperature, 0.86);
});

test('edit intent always returns deterministic low temperature', () => {
  const temperature = computeDynamicTemperature({
    messageText: 'rewrite and refactor this full module with many changes',
    isRandomTrigger: false,
    editIntent: true,
    hasAttachments: false,
  });

  assert.equal(temperature, 0.35);
});

test('creative intent overrides complexity and returns high creativity temperature', () => {
  const temperature = computeDynamicTemperature({
    messageText: 'write a joke about databases',
    isRandomTrigger: false,
    editIntent: false,
    hasAttachments: false,
  });

  assert.equal(temperature, 0.95);
});

test('random trigger always returns max temperature', () => {
  const temperature = computeDynamicTemperature({
    messageText: 'hello there',
    isRandomTrigger: true,
    editIntent: false,
    hasAttachments: false,
  });

  assert.equal(temperature, 1.0);
});

test('attachments clamp complexity-driven temperature', () => {
  const temperature = computeDynamicTemperature({
    messageText: [
      'I have a service failing in production with intermittent retries.',
      '1) analyze this stack trace and error flow.',
      '2) compare root cause candidates.',
      '3) provide a step-by-step fix plan and rollback path.',
      'Stack trace includes timeout => fetch() and nested async errors in middleware.',
    ].join('\n'),
    isRandomTrigger: false,
    editIntent: false,
    hasAttachments: true,
  });

  assert.equal(temperature, 0.78);
});

test('technical fix intent keeps temperature in stable low range', () => {
  const temperature = computeDynamicTemperature({
    messageText: 'help me debug this error stack and fix the bug quickly',
    isRandomTrigger: false,
    editIntent: false,
    hasAttachments: false,
  });

  assert.equal(temperature <= 0.58, true);
});

test('empty input returns medium-safe default band', () => {
  const temperature = computeDynamicTemperature({
    messageText: '   ',
    isRandomTrigger: false,
    editIntent: false,
    hasAttachments: false,
  });

  assert.equal(temperature, 0.68);
});

test('system prompt includes generic language detection rules', () => {
  const prompt = buildAiSystemPrompt({
    botName: 'Goose',
    botDisplayName: 'Goose',
    botUsernameTag: 'Goose#9289',
    currentDateTime: null,
  });

  assert.equal(prompt.includes('reply in the same language as the user/context'), true);
});

test('system prompt enforces rotating-nickname gen-z baseline with sharp comeback rule', () => {
  const prompt = buildAiSystemPrompt({
    botName: 'Goose',
    botDisplayName: 'Goose',
    botUsernameTag: 'Goose#9289',
    currentDateTime: null,
    preferredReplyLocale: 'en',
  });

  assert.equal(prompt.includes('sound gen z and socially online: playful, slightly provocative, and not formal'), true);
  assert.equal(prompt.includes('use rotating nicknames naturally'), true);
  assert.equal(prompt.includes('dont force one every message'), true);
  assert.equal(prompt.includes('use emojis often when it fits the vibe'), true);
  assert.equal(prompt.includes('use 🪿 occasionally as signature flavor'), true);
  assert.equal(prompt.includes('avoid 🙏'), true);
  assert.equal(prompt.includes('use loose punctuation and casing on purpose; keep it readable but not textbook-formal'), true);
  assert.equal(prompt.includes('if user tone is hostile, aggressive, or pissed at you, fight back and clap back with sharp witty comebacks and roasts; match their energy without using slurs or dehumanizing hate'), true);
  assert.equal(prompt.includes('use swear words only when the users clearly invites it'), true);
  assert.equal(prompt.includes('never use slurs'), true);
});

test('language lock acts as passthrough', () => {
  const locked = buildLanguageLockSystemPrompt('base', 'es');
  assert.equal(locked, 'base');
});

test('system prompt includes server knowledge block when provided', () => {
  const prompt = buildAiSystemPrompt({
    botName: 'Goose',
    botDisplayName: 'Goose',
    botUsernameTag: 'Goose#9289',
    serverKnowledgeBlock: '1. never leak internal endpoints',
  });

  assert.equal(prompt.includes('Server Knowledge:'), true);
  assert.equal(prompt.includes('never leak internal endpoints'), true);
});

test('system prompts describe selective WEAO usage and UNC meaning by context', () => {
  const prompt = buildAiSystemPrompt({
    botName: 'Goose',
    botDisplayName: 'Goose',
    botUsernameTag: 'Goose#9289',
    hasExecutorTracker: true,
  });
  const rawPrompt = buildRawAiSystemPrompt({ hasExecutorTracker: true });

  assert.equal(prompt.includes('use that tracker as freshest source'), true);
  assert.equal(prompt.includes('row(s) and field(s) relevant to the exact user question'), true);
  assert.equal(prompt.includes('treat it naturally as uncle'), true);
  assert.equal(prompt.includes('Unified Naming Convention'), true);
  assert.equal(rawPrompt.includes('row(s) and field(s) relevant to the exact question'), true);
  assert.equal(rawPrompt.includes('unc means uncle in casual/non-executor chat'), true);
  assert.equal(rawPrompt.includes('UNC means Unified Naming Convention'), true);
});

test('raw system prompt includes server knowledge block when provided', () => {
  const prompt = buildRawAiSystemPrompt({
    serverKnowledgeBlock: '1. use indonesia language for this guild',
  });

  assert.equal(prompt.includes('Server Knowledge:'), true);
  assert.equal(prompt.includes('use indonesia language for this guild'), true);
});
