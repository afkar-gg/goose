process.env.AI_INFERENCE_ONLY_PROVIDERS = 'gemini';
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  geminiChatCompletion,
  DEFAULT_GEMINI_MODEL,
} = require('../src/services/geminiChatService');

const {
  buildAiRoutingPanelPayload,
} = require('../src/services/aiRoutingPanelService');

const {
  loadConfig,
} = require('../src/services/configService');

test('direct Google chat rejects incompatible credentials before sending', async () => {
  await assert.rejects(geminiChatCompletion({ apiKey: 'invalid' }), /Google Gemini API key/);
});

test('media requests keep the Google key out of the URL and response errors', async (t) => {
  const { geminiMediaAnalyze } = require('../src/services/geminiMediaService');
  const apiKey = 'AQ.' + 'x'.repeat(30);
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).origin, 'https://generativelanguage.googleapis.com');
    assert.equal(new URL(url).search, '');
    assert.equal(options.headers['x-goog-api-key'], apiKey);
    assert.equal(options.redirect, 'error');
    return new Response('private details', { status: 400 });
  });
  await assert.rejects(
    geminiMediaAnalyze({ apiKey, media: [{ mimeType: 'image/png', base64: 'YQ==' }] }),
    { message: 'Gemini media error 400' },
  );
});

test('geminiChatCompletion validates apiKey and model', async () => {
  await assert.rejects(
    async () => {
      await geminiChatCompletion({ apiKey: '', model: DEFAULT_GEMINI_MODEL, messages: [{ role: 'user', content: 'hi' }] });
    },
    /Missing Gemini API key/
  );

  await assert.rejects(
    async () => {
      await geminiChatCompletion({ apiKey: 'key', model: '', messages: [{ role: 'user', content: 'hi' }] });
    },
    /Missing Gemini chat model/
  );
});

test('loadConfig sets default aiCircumstanceRouting schema', () => {
  const cfg = loadConfig();
  assert.ok(cfg.aiCircumstanceRouting);
  assert.equal(cfg.aiCircumstanceRouting.enabled, true);
  assert.equal(cfg.aiCircumstanceRouting.longProvider, 'groq');
  assert.equal(cfg.aiCircumstanceRouting.shortProvider, 'gemini');
  assert.equal(cfg.aiCircumstanceRouting.summarizeProvider, 'groq');
  assert.equal(cfg.aiCircumstanceRouting.translateProvider, 'huggingface');
  assert.equal(cfg.aiCircumstanceRouting.wordThreshold, 125);
  assert.ok(Array.isArray(cfg.aiInferenceProviders));
});

test('buildAiRoutingPanelPayload builds Discord Component v2 container with select menus and buttons', () => {
  const { MessageFlags } = require('discord.js');
  const config = {
    aiCircumstanceRouting: {
      enabled: true,
      longProvider: 'groq',
      shortProvider: 'gemini',
      summarizeProvider: 'groq',
      translateProvider: 'huggingface',
      wordThreshold: 125,
    },
  };

  const payload = buildAiRoutingPanelPayload(config);
  assert.equal(payload.flags, MessageFlags.IsComponentsV2);
  assert.ok(payload.components && payload.components.length === 1);

  const containerJson = payload.components[0].toJSON();
  assert.equal(containerJson.type, 17); // ContainerBuilder

  const textComponent = containerJson.components.find((c) => c.type === 10);
  assert.ok(textComponent);
  assert.match(textComponent.content, /## AI Routing Configuration/);
  assert.doesNotMatch(textComponent.content, /🤖/);
  assert.doesNotMatch(textComponent.content, /Component v2/i);

  const actionRows = containerJson.components.filter((c) => c.type === 1);
  assert.equal(actionRows.length, 5);

  // Row 1: Short provider select
  assert.equal(actionRows[0].components[0].custom_id, 'airouting_short');
  assert.equal(actionRows[0].components[0].min_values, 1);
  assert.equal(actionRows[0].components[0].max_values, 2);

  // Row 2: Long provider select
  assert.equal(actionRows[1].components[0].custom_id, 'airouting_long');
  assert.equal(actionRows[1].components[0].min_values, 1);
  assert.equal(actionRows[1].components[0].max_values, 2);

  // Row 3: Summarize provider select
  assert.equal(actionRows[2].components[0].custom_id, 'airouting_summarize');
  assert.equal(actionRows[2].components[0].min_values, 1);
  assert.equal(actionRows[2].components[0].max_values, 2);

  // Row 4: Translate provider select
  assert.equal(actionRows[3].components[0].custom_id, 'airouting_translate');
  assert.equal(actionRows[3].components[0].min_values, 1);
  assert.equal(actionRows[3].components[0].max_values, 2);

  // Row 5: Control buttons
  const buttons = actionRows[4].components;
  const buttonIds = buttons.map((c) => c.custom_id);
  assert.ok(!buttonIds.includes('airouting_toggle'));
  assert.ok(!buttonIds.includes('airouting_thresh_down'));
  assert.ok(buttonIds.includes('airouting_thresh_edit'));
  assert.ok(buttonIds.includes('airouting_reset'));
});

test('word threshold modal uses a text box and validates input', () => {
  const { buildWordThresholdModal, parseWordThreshold } = require('../src/services/aiRoutingPanelService');
  const modal = buildWordThresholdModal(140).toJSON();
  const input = modal.components[0].components[0];
  assert.equal(modal.custom_id, 'airouting_thresh_modal');
  assert.equal(input.custom_id, 'airouting_thresh_value');
  assert.equal(input.value, '140');

  assert.equal(parseWordThreshold(' 200 '), 200);
  assert.equal(parseWordThreshold('0'), null);
  assert.equal(parseWordThreshold('1001'), null);
  assert.equal(parseWordThreshold('12.5'), null);
  assert.equal(parseWordThreshold('abc'), null);
});

test('isGroqOrganizationRestrictedError detects restricted key responses', () => {
  const { isGroqOrganizationRestrictedError, isGroqAccessRestrictedError } = require('../src/services/groqService');
  assert.equal(isGroqOrganizationRestrictedError({ message: 'organization_restricted' }), true);
  assert.equal(isGroqOrganizationRestrictedError({ message: 'access_restricted: your key is banned' }), true);
  assert.equal(isGroqOrganizationRestrictedError({ status: 400, message: 'access restricted by admin' }), true);
  assert.equal(isGroqOrganizationRestrictedError({ status: 403, message: 'account banned' }), true);
  assert.equal(isGroqAccessRestrictedError({ status: 403, message: 'organization policy blocked' }), true);
  assert.equal(isGroqOrganizationRestrictedError({ status: 429, message: 'rate limit reached' }), false);
  assert.equal(isGroqOrganizationRestrictedError(new Error('connection reset')), false);
});

test('isRateLimitError accurately detects 429s and rate limit errors', () => {
  const { isRateLimitError } = require('../src/services/logService');
  assert.equal(isRateLimitError({ status: 429 }), true);
  assert.equal(isRateLimitError({ code: 'RATE_LIMIT' }), true);
  assert.equal(isRateLimitError({ code: 'GROQ_KEYS_RATE_LIMITED' }), true);
  assert.equal(isRateLimitError({ message: 'Too many requests, try again later' }), true);
  assert.equal(isRateLimitError({ message: 'rate limit exceeded' }), true);
  assert.equal(isRateLimitError({ status: 500, message: 'Internal Server Error' }), false);
  assert.equal(isRateLimitError({ status: 400, message: 'Invalid parameter' }), false);
  assert.equal(isRateLimitError(new Error('Database connection failed')), false);
});

test('logErrorToGlobalLog sends formatted embed for errors and ignores 429 rate limits', async () => {
  const { logErrorToGlobalLog } = require('../src/services/logService');
  const sentMessages = [];
  const fakeChannel = {
    isTextBased: () => true,
    send: async (payload) => {
      sentMessages.push(payload);
      return { id: 'msg-1' };
    },
    permissionsFor: () => ({ has: () => true }),
  };
  const fakeClient = {
    channels: {
      fetch: async (id) => (id === 'log-123' ? fakeChannel : null),
    },
    user: { id: 'bot-1' },
    __config: {
      globalLogChannelId: 'log-123',
    },
  };

  // Regular codebase error should be logged
  await logErrorToGlobalLog({
    client: fakeClient,
    error: new Error('ReferenceError: defaultCommandAllowedMentions is not defined'),
    context: 'interactionCreate',
    source: 'slashCommand',
  });

  assert.equal(sentMessages.length, 1);
  assert.ok(sentMessages[0].embeds && sentMessages[0].embeds.length > 0);

  // Rate limit error should NOT be logged
  await logErrorToGlobalLog({
    client: fakeClient,
    error: { status: 429, message: 'Rate limit exceeded' },
    context: 'groqApi',
  });

  assert.equal(sentMessages.length, 1); // Unchanged
});
