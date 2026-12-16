const test = require('node:test');
const assert = require('node:assert/strict');
const {
  detectTimeZoneRequest,
  buildDirectTimeReply,
  resolveTimeContextForPrompt,
} = require('../src/utils/time');
const { buildAiSystemPrompt } = require('../src/ai/aiPipeline');

test('detects timezone requests for Indonesia and Nepal without web search', () => {
  const indo = detectTimeZoneRequest('what time is it in indo');
  const nepal = detectTimeZoneRequest('what time is it in nepalcurrently');

  assert.equal(indo?.timeZone, 'Asia/Jakarta');
  assert.equal(nepal?.timeZone, 'Asia/Kathmandu');
});

test('builds a direct time reply instead of a web search fallback', () => {
  const reply = buildDirectTimeReply('what time is it in nepalcurrently');
  assert.match(reply, /Nepal|Kathmandu|Asia\/Kathmandu|time/i);
});

test('resolves the requested timezone for the AI so it can answer naturally', () => {
  const context = resolveTimeContextForPrompt('what time is it in nepalcurrently', 'en-US', 'Asia/Jakarta');
  const systemPrompt = buildAiSystemPrompt({
    botName: 'Goose',
    botDisplayName: 'Goose',
    botUsernameTag: 'Goose#9289',
    currentDateTime: context,
  });

  assert.equal(context.timeZone, 'Asia/Kathmandu');
  assert.match(systemPrompt, /current datetime in Asia\/Kathmandu/i);
  assert.match(systemPrompt, /use this runtime context exactly/i);
});
