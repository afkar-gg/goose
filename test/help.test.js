const test = require('node:test');
const assert = require('node:assert/strict');
const { _private } = require('../src/bot');

const { buildHelpText, buildHelpEmbeds } = _private;

test('buildHelpText generates standard help with ai and translate', () => {
  const text = buildHelpText('s.');

  assert.match(text, /Goose Help/);
  assert.match(text, /\/version/);
  assert.match(text, /\/translate/);
  assert.match(text, /\/ai <prompt>/);
  assert.match(text, /\/summarize/);
  assert.match(text, /\/ping/);
  assert.match(text, /\/knowledge/);
  assert.match(text, /\/autorespond/);
  assert.ok(!text.includes("s.botupdate / s.reload"));
  assert.doesNotMatch(text, /Admin bot/);
});

test('buildHelpText with includeAll includes creator/whitelist commands', () => {
  const text = buildHelpText('s.', { includeAll: true });

  assert.match(text, /Goose Help - All Commands/);
  assert.match(text, /\/translate/);
  assert.match(text, /Admin bot/);
  assert.match(text, /\/blacklist <add\|remove\|list> \[user\] \[userid\] \[duration\] \[reason\]/);
  assert.match(text, /\/ls <keys\|models\|ocr-models>/);
  assert.match(text, /\/airouting/);
  assert.ok(text.includes("s.botupdate / s.reload"));
  assert.doesNotMatch(text, /lsgq <|lshf <|args/);
  assert.match(text, /\/setglog <ai\|modactions\|error>/);
});

test('buildHelpEmbeds chunks help text into embed objects', () => {
  const embeds = buildHelpEmbeds('s.', { includeAll: false });

  assert.ok(Array.isArray(embeds));
  assert.ok(embeds.length >= 1);
  assert.equal(embeds[0].color, 0x5865f2);
  assert.match(embeds[0].description, /\/version/);
  assert.match(embeds[0].description, /\/translate/);
  assert.match(embeds[0].description, /\/ai/);
});
