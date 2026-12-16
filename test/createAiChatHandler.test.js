const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createAiChatHandler,
  getDiscordServerTag,
  shouldUseSyncTagRoast,
} = require('../src/ai/createAiChatHandler');
const { createAttachmentContextBuilder, detectMediaMimeType } = require('../src/ai/attachmentContext');

function installFakeFetch(bytes = 'fake-bytes') {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    status: 200,
    arrayBuffer: async () => Uint8Array.from(Buffer.from(bytes)).buffer,
  });
  return () => {
    global.fetch = originalFetch;
  };
}
const {
  isExplicitMemberFactsRequestText,
  isExplicitMemberPermissionRequestText,
  looksLikeMemberInfoDisclosureText,
} = require('../src/ai/memberFacts');

test('SynC tag roast is gated to the requested AI triggers', () => {
  const message = { author: { primaryGuild: { tag: 'SynC' } } };

  assert.equal(getDiscordServerTag(message), 'SynC');
  assert.equal(shouldUseSyncTagRoast({ triggerReason: 'mention' }, message), true);
  assert.equal(shouldUseSyncTagRoast({ triggerReason: 'reply' }, message), true);
  assert.equal(shouldUseSyncTagRoast({ isRandomTrigger: true, triggerReason: 'random' }, message), true);
  assert.equal(shouldUseSyncTagRoast({ triggerReason: 'server-autorespond-includes-match' }, message), false);
  assert.equal(shouldUseSyncTagRoast({ triggerReason: 'mention' }, { author: { primaryGuild: { tag: 'Other' } } }), false);
});
const { _private: botPrivate } = require('../src/bot');
const weaoPrivate = require('../src/services/weaoService');

function buildDeps(overrides = {}) {
  return {
    config: {},
    buildModLogEmbed: () => ({ embeds: [] }),
    toEmbedFieldValue: (v) => String(v || ''),
    sendLogEmbed: async () => null,
    skipProviderReordering: true,
    randomizeGroqKeys: false,
    ...overrides,
  };
}

function buildMediaHandlerDeps(overrides = {}) {
  return buildDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: [],
    },
    client: { user: { id: 'bot1', username: 'Goose' } },
    DEFAULT_PREFIX: '!',
    AI_CALL_TIMEOUT_MS: 5_000,
    AI_FORCE_VISIBLE_REPLY: false,
    FALLBACK_AI_REPLY_TEXT: 'fallback',
    BOT_TIMEZONE: 'UTC',
    BOT_TIME_LOCALE: 'en-US',
    BOT_USERNAME_TAG: '@goose',
    IMAGE_ANALYSIS_TIMEOUT_MS: 2_000,
    buildAllGroqKeysCoolingError: () => Object.assign(new Error('groq cooling'), { code: 'GROQ_KEYS_RATE_LIMITED', status: 429 }),
    buildAllHfKeysCoolingError: () => Object.assign(new Error('hf cooling'), { code: 'HF_KEYS_RATE_LIMITED', status: 429 }),
    buildAttachmentContext: async () => ({
      hasAny: true,
      allowed: [],
      blocked: [],
      stickers: [],
      emoji: { custom: [], unicode: [] },
      lines: [],
    }),
    getGuildConfig: () => ({ prefix: '!' }),
    getGroqKeyPoolWithAvailability: (keys) => ({ available: keys, cooling: [] }),
    getHfKeyPoolWithAvailability: (keys) => ({ available: keys, cooling: [] }),
    getLocalizedAttachmentNotice: () => 'gif unsupported notice',
    groqChatCompletion: async () => 'ok from model',
    huggingfaceChatCompletion: async () => 'ok from hf',
    hasMediaAttachment: () => true,
    dropHfManagedKey: () => ({ removed: false, remaining: 0, masked: 'masked' }),
    resolveGroqChatModels: () => ['model-a'],
    resolveHfChatModels: () => ['hf-a'],
    resolveInferenceProviders: () => ['groq'],
    safeReplyTracked: async () => ({ id: 'reply-1' }),
    sendAiReplyGuaranteed: async () => ({
      sent: true,
      mode: 'primary',
      primary: { sent: true, reviewed: false, messageId: 'reply-1' },
    }),
    withTimeout: async (promise) => promise,
    ...overrides,
  });
}

test('returns early when no provider keys are available', async () => {
  const handleAiChat = createAiChatHandler(buildDeps({
    config: {
      groqApiKeys: [],
      hfApiKeys: [],
    },
  }));

  await assert.doesNotReject(async () => {
    await handleAiChat({}, {});
  });
});

test('rate-limit guard replies with slow-down message', async () => {
  const replies = [];
  const handleAiChat = createAiChatHandler(buildDeps({
    config: { groqApiKeys: ['gsk_test_key'] },
    client: { user: { id: 'bot1' } },
    DEFAULT_PREFIX: '!',
    getGuildConfig: () => ({ prefix: '!' }),
    isUserAiBlacklisted: () => false,
    detectReplyLanguage: () => 'en',
    getExactQuickReply: () => '',
    AI_RATE_LIMIT_PER_MINUTE: 20,
    AI_RATE_LIMIT_PING_ONLY_PER_MINUTE: 5,
    aiRateLimitBuckets: new Map(),
    addToUserBucket: () => ({ ok: false }),
    safeReply: async (_message, payload) => {
      replies.push(payload);
      return payload;
    },
    allowedMentionsSafe: () => ({ parse: [] }),
    safeReplyTracked: async () => null,
  }));

  await handleAiChat({
    id: 'm1',
    content: 'hello there',
    author: { id: 'u1' },
    guild: { id: 'g1' },
    channel: { isTextBased: () => true },
  }, {});

  assert.equal(replies.length, 1);
  assert.match(String(replies[0]?.content || ''), /slow down/i);
});

test('primary provider with no keys falls back to secondary provider', async () => {
  let groqCalls = 0;
  let hfCalls = 0;
  const sent = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: [],
      hfApiKeys: ['hf_key_1'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['groq', 'huggingface'],
    groqChatCompletion: async () => {
      groqCalls += 1;
      return 'should not call groq';
    },
    huggingfaceChatCompletion: async () => {
      hfCalls += 1;
      return 'hf answer';
    },
    sendAiReplyGuaranteed: async ({ content }) => {
      sent.push(String(content || ''));
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'primary-no-keys-fallback',
    content: 'hello',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Guild One' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(groqCalls, 0);
  assert.equal(hfCalls, 1);
  assert.deepEqual(sent, ['hf answer']);
});

test('primary provider with cooling keys falls back to secondary provider', async () => {
  let hfCalls = 0;
  const sent = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: ['hf_key_1'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['groq', 'huggingface'],
    getGroqKeyPoolWithAvailability: () => ({
      available: [],
      cooling: [{ key: 'gsk_key_1', blockedUntilAt: Date.now() + 60_000 }],
    }),
    huggingfaceChatCompletion: async () => {
      hfCalls += 1;
      return 'hf after cooling';
    },
    sendAiReplyGuaranteed: async ({ content }) => {
      sent.push(String(content || ''));
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'primary-cooling-fallback',
    content: 'hello',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Guild One' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(hfCalls, 1);
  assert.deepEqual(sent, ['hf after cooling']);
});

test('all providers unavailable delegates to outage safe reply path', async () => {
  const outageMessages = [];
  const normalReplies = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: [],
      hfApiKeys: [],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['groq', 'huggingface'],
    recordProviderOutageReply: async (message) => {
      outageMessages.push(`${message.guild?.id || ''}:${message.channel?.id || ''}`);
      return { id: `outage-${outageMessages.length}` };
    },
    safeReply: async (_message, payload) => {
      normalReplies.push(payload);
      return payload;
    },
  }));

  await handleAiChat({
    id: 'all-provider-outage',
    content: 'hello',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Guild One' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.deepEqual(outageMessages, ['g1:c1']);
  assert.equal(normalReplies.length, 0);
});

test('Groq 429 rotates to try remaining keys', async () => {
  const attempts = [];
  const rateLimitErr = new Error('rate limited');
  rateLimitErr.status = 429;

  const handleAiChat = createAiChatHandler(buildDeps({
    config: {
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1', 'gsk_key_2'],
      hfApiKeys: [],
    },
    client: { user: { id: 'bot1', username: 'Goose' } },
    DEFAULT_PREFIX: '!',
    GROQ_API_KEY: '',
    HUGGINGFACE_API_KEY: '',
    DEFAULT_GROQ_VISION_MODEL: 'vision',
    DEFAULT_HF_VISION_MODEL: 'vision',
    AI_CALL_TIMEOUT_MS: 5_000,
    FALLBACK_AI_REPLY_TEXT: 'fallback',
    BOT_TIMEZONE: 'UTC',
    BOT_TIME_LOCALE: 'en-US',
    BOT_USERNAME_TAG: '@goose',
    WEAO_MAX_MATCHES: 3,
    MAX_REPLY_CHAIN_DEPTH: 3,
    MAX_RANDOM_CONTEXT_KEEP: 2,
    MIN_RANDOM_CONTEXT_KEEP: 1,
    MAX_RANDOM_CONTEXT_SCAN: 4,
    MAX_IMAGE_ATTACHMENT_BYTES: 1_000_000,
    IMAGE_ANALYSIS_TIMEOUT_MS: 2_000,
    AI_RATE_LIMIT_PER_MINUTE: 20,
    AI_RATE_LIMIT_PING_ONLY_PER_MINUTE: 5,
    aiRateLimitBuckets: new Map(),
    aiInFlight: new Map(),
    addToUserBucket: () => ({ ok: true }),
    allowedMentionsSafe: () => ({ parse: [] }),
    allowedMentionsAiReplyPing: () => ({ parse: [] }),
    getGuildConfig: () => ({ prefix: '!' }),
    isUserAiBlacklisted: () => false,
    detectReplyLanguage: () => 'en',
    getExactQuickReply: () => '',
    isBotInviteRequest: () => false,
    startTyping: () => () => {},
    hasMediaAttachment: () => false,
    buildCurrentDateTimeContext: () => ({ timeZone: 'UTC', localText: 'now', isoUtc: 'now', unixSeconds: 0 }),
    stripControlChars: (s) => String(s || ''),
    stripOutputControlChars: (s) => String(s || ''),
    resolveInferenceProviders: () => ['groq'],
    extractWebSearchQuery: () => '',
    performWebSearch: async () => [],
    extractUrls: () => [],
    extractCustomEmojiTokens: () => [],
    extractUnicodeEmojiTokens: () => [],
    fetchReplyChain: async () => [],
    buildReplyChainImageContext: async () => [],
    selectAdaptiveFallbackContext: () => [],
    formatMessageForContext: (m) => {
      const tag = m?.author?.tag || m?.author?.username || '';
      const body = String(m?.content || '');
      return tag ? `${tag}: ${body}`.trim() : body;
    },
    detectContextTopicMix: () => ({ mixed: false }),
    shouldBuildMemberFactsContext: () => false,
    shouldIncludeAuthorFactsTarget: () => false,
    buildAuthorMemberFactsTarget: () => null,
    extractAskedMemberTargets: async () => [],
    buildMemberFactsBlock: async () => '',
    isExecutorQuestion: () => false,
    isExecutorStatusFactRequestText: () => false,
    fetchAllExploits: async () => [],
    buildExecutorTrackerSummary: () => '',
    buildVisibleChannelsBlock: async () => '',
    pickBotNameFromDisplayName: () => 'Goose',
    buildRawAiSystemPrompt: () => 'system prompt',
    buildAiSystemPrompt: () => 'system prompt',
    buildModLogEmbed: () => ({ embeds: [] }),
    computeAiChatTimeoutMs: () => 5_000,
    computeDynamicTemperature: () => 0.7,
    getGroqKeyPoolWithAvailability: (keys) => ({ available: keys, cooling: [] }),
    buildAllGroqKeysCoolingError: () => Object.assign(new Error('cooling'), { status: 429 }),
    resolveGroqChatModels: () => ['model-a', 'model-b'],
    groqChatCompletion: async ({ apiKey, model }) => {
      attempts.push(`${apiKey}:${model}`);
      if (apiKey === 'gsk_key_1') throw rateLimitErr;
      return 'ok from second key';
    },
    markGroqInferenceUsage: () => {},
    clearGroqKeyRateLimitIfExpired: () => {},
    markGroqKeyRateLimited: () => {},
    isGroqRateLimitError: (e) => Number(e?.status) === 429,
    isGroqOrganizationRestrictedError: () => false,
    isGroqServiceUnavailableError: () => false,
    handleGroqRestrictedKey: async () => {},
    isGroqCreditDepletedError: () => false,
    maskApiKey: () => 'masked',
    notifyCreatorLowCredits: async () => false,
    dropGroqManagedKey: () => ({ removed: false }),
    groqDepletedCounts: new Map(),
    groqDepletedCreatorNotified: new Set(),
    summarizeErr: (e) => String(e?.message || e || ''),
    toEmbedFieldValue: (v) => String(v || ''),
    safeReply: async () => null,
    safeReplyTracked: async () => ({ id: 'reply-1' }),
    sendAiReplyGuaranteed: async () => ({
      sent: true,
      mode: 'primary',
      primary: { sent: true, reviewed: false, messageId: 'reply-1' },
    }),
    stripModelThinking: (s) => String(s || ''),
    shouldRetryForLocaleMismatch: () => false,
    normalizeAiStyle: (s) => String(s || ''),
    looksLikeMemberFactsLeak: () => false,
    collapseRepetitiveLines: (lines) => lines,
    trackBotMessage: () => {},
  }));

  await handleAiChat({
    id: 'm2',
    content: 'hello world',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.deepEqual(attempts, [
    'gsk_key_1:model-a',
    'gsk_key_2:model-a',
  ]);
});

test('does not inject member facts or weao tracker into prompt when disclosure is not explicit', async () => {
  let capturedUserContent = '';
  const sentReplies = [];
  let askedTargetCalls = 0;
  let buildFactsCalls = 0;
  let fetchWeaoCalls = 0;

  const handleAiChat = createAiChatHandler(buildDeps({
    config: {
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: [],
    },
    client: { user: { id: 'bot1', username: 'Goose' } },
    DEFAULT_PREFIX: '!',
    GROQ_API_KEY: '',
    HUGGINGFACE_API_KEY: '',
    DEFAULT_GROQ_VISION_MODEL: 'vision',
    DEFAULT_HF_VISION_MODEL: 'vision',
    AI_CALL_TIMEOUT_MS: 5_000,
    FALLBACK_AI_REPLY_TEXT: 'fallback',
    BOT_TIMEZONE: 'UTC',
    BOT_TIME_LOCALE: 'en-US',
    BOT_USERNAME_TAG: '@goose',
    WEAO_MAX_MATCHES: 3,
    MAX_REPLY_CHAIN_DEPTH: 3,
    MAX_RANDOM_CONTEXT_KEEP: 2,
    MIN_RANDOM_CONTEXT_KEEP: 1,
    MAX_RANDOM_CONTEXT_SCAN: 4,
    MAX_IMAGE_ATTACHMENT_BYTES: 1_000_000,
    IMAGE_ANALYSIS_TIMEOUT_MS: 2_000,
    AI_RATE_LIMIT_PER_MINUTE: 20,
    AI_RATE_LIMIT_PING_ONLY_PER_MINUTE: 5,
    aiRateLimitBuckets: new Map(),
    aiInFlight: new Map(),
    addToUserBucket: () => ({ ok: true }),
    allowedMentionsSafe: () => ({ parse: [] }),
    allowedMentionsAiReplyPing: () => ({ parse: [] }),
    getGuildConfig: () => ({ prefix: '!' }),
    isUserAiBlacklisted: () => false,
    detectReplyLanguage: () => 'en',
    getExactQuickReply: () => '',
    isBotInviteRequest: () => false,
    startTyping: () => () => {},
    hasMediaAttachment: () => false,
    buildCurrentDateTimeContext: () => ({ timeZone: 'UTC', localText: 'now', isoUtc: 'now', unixSeconds: 0 }),
    stripControlChars: (s) => String(s || ''),
    stripOutputControlChars: (s) => String(s || ''),
    resolveInferenceProviders: () => ['groq'],
    extractWebSearchQuery: () => '',
    performWebSearch: async () => [],
    extractUrls: () => [],
    extractCustomEmojiTokens: () => [],
    extractUnicodeEmojiTokens: () => [],
    fetchReplyChain: async () => [],
    buildReplyChainImageContext: async () => [],
    selectAdaptiveFallbackContext: () => [],
    formatMessageForContext: () => '',
    detectContextTopicMix: () => ({ mixed: false }),
    shouldBuildMemberFactsContext: () => true,
    isExplicitMemberFactsRequestText: () => false,
    isExplicitMemberPermissionRequestText: () => false,
    shouldIncludeAuthorFactsTarget: () => false,
    buildAuthorMemberFactsTarget: () => null,
    extractAskedMemberTargets: async () => {
      askedTargetCalls += 1;
      return [{ id: 'u1', label: 'goose', lookupSource: 'mention' }];
    },
    buildMemberFactsBlock: async () => {
      buildFactsCalls += 1;
      return '\nMember facts:\n- goose: roles helper; perms admin no';
    },
    isExecutorQuestion: () => true,
    isExecutorStatusFactRequestText: () => false,
    fetchAllExploits: async () => {
      fetchWeaoCalls += 1;
      return [{ title: 'wave' }];
    },
    buildExecutorTrackerSummary: () => '1. wave | windows internal | status active',
    buildVisibleChannelsBlock: async () => '',
    pickBotNameFromDisplayName: () => 'Goose',
    buildRawAiSystemPrompt: () => 'system prompt',
    buildAiSystemPrompt: () => 'system prompt',
    computeAiChatTimeoutMs: () => 5_000,
    computeDynamicTemperature: () => 0.7,
    getGroqKeyPoolWithAvailability: (keys) => ({ available: keys, cooling: [] }),
    buildAllGroqKeysCoolingError: () => Object.assign(new Error('cooling'), { status: 429 }),
    resolveGroqChatModels: () => ['model-a'],
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return 'plain reply';
    },
    markGroqInferenceUsage: () => {},
    clearGroqKeyRateLimitIfExpired: () => {},
    markGroqKeyRateLimited: () => {},
    isGroqRateLimitError: () => false,
    isGroqOrganizationRestrictedError: () => false,
    isGroqServiceUnavailableError: () => false,
    handleGroqRestrictedKey: async () => {},
    isGroqCreditDepletedError: () => false,
    maskApiKey: () => 'masked',
    notifyCreatorLowCredits: async () => false,
    dropGroqManagedKey: () => ({ removed: false }),
    groqDepletedCounts: new Map(),
    groqDepletedCreatorNotified: new Set(),
    summarizeErr: (e) => String(e?.message || e || ''),
    safeReply: async () => null,
    safeReplyTracked: async () => ({ id: 'reply-1' }),
    sendAiReplyGuaranteed: async ({ sendPrimary, fallbackText }) => {
      const payload = await sendPrimary('plain reply').catch(() => null);
      sentReplies.push(payload || fallbackText);
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
    sendWithMentionReview: async (_message, payload) => payload,
    stripModelThinking: (s) => String(s || ''),
    shouldRetryForLocaleMismatch: () => false,
    normalizeAiStyle: (s) => String(s || ''),
    looksLikeMemberFactsLeak: () => false,
    collapseRepetitiveLines: (lines) => lines,
    trackBotMessage: () => {},
  }));

  await handleAiChat({
    id: 'm3',
    content: 'who is goose',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(capturedUserContent.includes('Member facts:'), false);
  assert.equal(capturedUserContent.includes('Executor tracker (WEAO live):'), false);
  assert.equal(capturedUserContent.includes('Context availability (optional): member_facts=not_requested, weao=not_requested'), true);
  assert.equal(askedTargetCalls, 0);
  assert.equal(buildFactsCalls, 0);
  assert.equal(fetchWeaoCalls, 0);
  assert.equal(sentReplies.length, 1);
});

test('does not call WEAO tracker when server WEAO toggle is disabled', async () => {
  let fetchWeaoCalls = 0;
  let capturedUserContent = '';

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    hasMediaAttachment: () => false,
    getGuildConfig: () => ({ prefix: '!', weaoEnabled: false }),
    isExecutorStatusFactRequestText: () => true,
    fetchAllExploits: async () => {
      fetchWeaoCalls += 1;
      return [{ title: 'Executor', detected: true }];
    },
    groqChatCompletion: async ({ messages }) => {
      capturedUserContent = messages.find((m) => m.role === 'user')?.content || '';
      return 'ok';
    },
  }));

  await handleAiChat({
    id: 'weao-disabled',
    content: 'show weao tracker',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Guild One' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(fetchWeaoCalls, 0);
  assert.equal(capturedUserContent.includes('Executor tracker (WEAO live):'), false);
  assert.equal(capturedUserContent.includes('weao=not_requested'), true);
});

test('executor tracker summary is awaited so the fallback uses real rows', async () => {
  const replies = [];
  const capturedUserContent = [];
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    hasMediaAttachment: () => false,
    getGuildConfig: () => ({ prefix: '!', weaoEnabled: true }),
    isExecutorStatusFactRequestText: () => true,
    isExecutorStatusAnswerConfident: weaoPrivate.isExecutorStatusAnswerConfident,
    buildExecutorStatusFallbackText: weaoPrivate.buildExecutorStatusFallbackText,
    fetchAllExploits: async () => [
      {
        title: 'Velocity',
        executorType: 'windows internal',
        platform: 'Windows',
        version: '1',
        updated: true,
        detected: false,
        clientmods: false,
        free: true,
        unc: 90,
        sunc: null,
        updatedDate: '09/04/2026',
        url: 'https://v.example',
      },
    ],
    buildExecutorTrackerSummary: (exploits) => [
      'source: WEAO live tracker',
      'match_status: matched',
      `results: ${exploits.length}/${exploits.length}`,
      '1. Velocity | windows internal | Windows | v1 | status active | updated yes | detected no | clientmods no | free | UNC 90% | sUNC n/a | 09/04/2026 | https://v.example',
    ].join('\n'),
    groqChatCompletion: async ({ messages }) => {
      capturedUserContent.push(String(messages.find((m) => m.role === 'user')?.content || ''));
      return 'i dunno maybe';
    },
    sendAiReplyGuaranteed: async ({ content }) => {
      replies.push(content);
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'weao-await',
    content: 'is velocity executor detected rn',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g2', name: 'Guild Two' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(capturedUserContent.some((c) => c.includes('Executor tracker (WEAO live):')), true);
  assert.equal(capturedUserContent.some((c) => c.includes('[object Promise]')), false);
  assert.equal(replies.some((r) => /velocity:/i.test(r)), true);
  assert.equal(replies.some((r) => /no live rows/i.test(r)), false);
});

test('creative prompt mentioning perms does not request member facts', async () => {
  let capturedUserContent = '';

  const handleAiChat = createAiChatHandler(buildDeps({
    config: {
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: [],
    },
    client: { user: { id: 'bot1', username: 'Goose' } },
    DEFAULT_PREFIX: '!',
    GROQ_API_KEY: '',
    HUGGINGFACE_API_KEY: '',
    DEFAULT_GROQ_VISION_MODEL: 'vision',
    DEFAULT_HF_VISION_MODEL: 'vision',
    AI_CALL_TIMEOUT_MS: 5_000,
    FALLBACK_AI_REPLY_TEXT: 'fallback',
    BOT_TIMEZONE: 'UTC',
    BOT_TIME_LOCALE: 'en-US',
    BOT_USERNAME_TAG: '@goose',
    WEAO_MAX_MATCHES: 3,
    MAX_REPLY_CHAIN_DEPTH: 3,
    MAX_RANDOM_CONTEXT_KEEP: 2,
    MIN_RANDOM_CONTEXT_KEEP: 1,
    MAX_RANDOM_CONTEXT_SCAN: 4,
    MAX_IMAGE_ATTACHMENT_BYTES: 1_000_000,
    IMAGE_ANALYSIS_TIMEOUT_MS: 2_000,
    AI_RATE_LIMIT_PER_MINUTE: 20,
    AI_RATE_LIMIT_PING_ONLY_PER_MINUTE: 5,
    aiRateLimitBuckets: new Map(),
    aiInFlight: new Map(),
    addToUserBucket: () => ({ ok: true }),
    allowedMentionsSafe: () => ({ parse: [] }),
    allowedMentionsAiReplyPing: () => ({ parse: [] }),
    getGuildConfig: () => ({ prefix: '!' }),
    isUserAiBlacklisted: () => false,
    detectReplyLanguage: () => 'en',
    getExactQuickReply: () => '',
    isBotInviteRequest: () => false,
    startTyping: () => () => {},
    hasMediaAttachment: () => false,
    buildCurrentDateTimeContext: () => ({ timeZone: 'UTC', localText: 'now', isoUtc: 'now', unixSeconds: 0 }),
    stripControlChars: (s) => String(s || ''),
    stripOutputControlChars: (s) => String(s || ''),
    resolveInferenceProviders: () => ['groq'],
    extractWebSearchQuery: () => '',
    performWebSearch: async () => [],
    extractUrls: () => [],
    extractCustomEmojiTokens: () => [],
    extractUnicodeEmojiTokens: () => [],
    fetchReplyChain: async () => [],
    buildReplyChainImageContext: async () => [],
    selectAdaptiveFallbackContext: () => [],
    formatMessageForContext: () => '',
    detectContextTopicMix: () => ({ mixed: false }),
    shouldBuildMemberFactsContext: () => true,
    isExplicitMemberFactsRequestText,
    isExplicitMemberPermissionRequestText,
    shouldIncludeAuthorFactsTarget: () => false,
    buildAuthorMemberFactsTarget: () => null,
    extractAskedMemberTargets: async () => [{ id: 'u1', label: 'goose', lookupSource: 'mention' }],
    buildMemberFactsBlock: async () => '\nMember facts:\n- goose: roles helper; perms admin no',
    isExecutorQuestion: () => false,
    isExecutorStatusFactRequestText: () => false,
    fetchAllExploits: async () => [],
    buildExecutorTrackerSummary: () => '',
    buildVisibleChannelsBlock: async () => '',
    pickBotNameFromDisplayName: () => 'Goose',
    buildRawAiSystemPrompt: () => 'system prompt',
    buildAiSystemPrompt: () => 'system prompt',
    computeAiChatTimeoutMs: () => 5_000,
    computeDynamicTemperature: () => 0.7,
    getGroqKeyPoolWithAvailability: (keys) => ({ available: keys, cooling: [] }),
    buildAllGroqKeysCoolingError: () => Object.assign(new Error('cooling'), { status: 429 }),
    resolveGroqChatModels: () => ['model-a'],
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return 'plain reply';
    },
    markGroqInferenceUsage: () => {},
    clearGroqKeyRateLimitIfExpired: () => {},
    markGroqKeyRateLimited: () => {},
    isGroqRateLimitError: () => false,
    isGroqOrganizationRestrictedError: () => false,
    isGroqServiceUnavailableError: () => false,
    handleGroqRestrictedKey: async () => {},
    isGroqCreditDepletedError: () => false,
    maskApiKey: () => 'masked',
    notifyCreatorLowCredits: async () => false,
    dropGroqManagedKey: () => ({ removed: false }),
    groqDepletedCounts: new Map(),
    groqDepletedCreatorNotified: new Set(),
    summarizeErr: (e) => String(e?.message || e || ''),
    safeReply: async () => null,
    safeReplyTracked: async () => ({ id: 'reply-1' }),
    sendAiReplyGuaranteed: async ({ sendPrimary }) => {
      await sendPrimary('plain reply');
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
    sendWithMentionReview: async (_message, payload) => payload,
    stripModelThinking: (s) => String(s || ''),
    shouldRetryForLocaleMismatch: () => false,
    normalizeAiStyle: (s) => String(s || ''),
    looksLikeMemberFactsLeak: () => false,
    collapseRepetitiveLines: (lines) => lines,
    trackBotMessage: () => {},
  }));

  await handleAiChat({
    id: 'm4',
    content: 'write a satirical long formal mail letter to mel &washywashy to lend me embed perms',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(capturedUserContent.includes('Member facts:'), false);
  assert.equal(capturedUserContent.includes('member_facts=present'), false);
});

test('blocks member info style output when member facts were not requested', async () => {
  const sent = [];
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    hasMediaAttachment: () => false,
    looksLikeMemberInfoDisclosureText,
    groqChatCompletion: async () => 'goose has roles helper, mod',
    sendAiReplyGuaranteed: async ({ content }) => {
      sent.push(content);
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'member-info-not-requested',
    content: 'hello goose',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.deepEqual(sent, ['i cant share member info unless u ask for it directly']);
});

test('member facts confidence requires all requested targets to be answered', () => {
  const block = [
    'Member facts:',
    '- goose (id 111111111111111111): roles helper; perms admin no',
    '- alex (id 222222222222222222): roles mod; perms admin yes',
  ].join('\n');

  assert.equal(botPrivate.isMemberFactsAnswerConfident('goose has roles helper', block), false);
  assert.equal(botPrivate.isMemberFactsAnswerConfident('goose has roles helper. alex has roles mod.', block), true);
});

test('executor fallback includes all matched rows and confidence requires each one', () => {
  const block = [
    'source: WEAO live tracker',
    'match_status: matched',
    'results: 2/2',
    '1. Velocity | windows internal | Windows | v1 | status active | updated yes | detected no | clientmods no | free | UNC 90% | sUNC n/a | now | https://v.example',
    '2. Codex | android | Android | v2 | status active | updated yes | detected no | clientmods no | free | UNC 80% | sUNC n/a | now | https://c.example',
  ].join('\n');

  const fallback = botPrivate.buildExecutorStatusFallbackText(block);
  assert.match(fallback, /Velocity:/);
  assert.match(fallback, /Codex:/);
  assert.equal(botPrivate.isExecutorStatusAnswerConfident('Velocity is active', block), false);
  assert.equal(botPrivate.isExecutorStatusAnswerConfident('Velocity is active and Codex is active', block), true);
});

test('executor fallback uses only the relevant WEAO row and field for specific queries', () => {
  const block = [
    'source: WEAO live tracker',
    'match_status: matched',
    'results: 2/2',
    '1. Velocity | windows internal | Windows | v1 | status active | updated yes | detected no | clientmods no | free | UNC 90% | sUNC n/a | now | https://v.example',
    '2. Codex | android | Android | v2 | status active | updated yes | detected no | clientmods no | free | UNC 80% | sUNC n/a | now | https://c.example',
  ].join('\n');

  const fallback = botPrivate.buildExecutorStatusFallbackText(block, '', 'what is velocity unc');
  assert.match(fallback, /^Velocity: UNC 90%$/);
  assert.doesNotMatch(fallback, /Codex/);
  assert.equal(botPrivate.isExecutorStatusAnswerConfident('Velocity UNC is 90%', block, '', 'what is velocity unc'), true);
});

test('executor fallback reports no match without leaking top tracker row', () => {
  const block = [
    'source: WEAO live tracker',
    'match_status: no_match',
    'results: 0/2',
  ].join('\n');

  assert.match(botPrivate.buildExecutorStatusFallbackText(block), /couldnt find a matching executor/);
  assert.equal(botPrivate.isExecutorStatusAnswerConfident('no matching executor found', block), true);
});

test('gif-only media uses unsupported notice path', async () => {
  const notices = [];
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    buildAttachmentContext: async () => ({
      hasAny: true,
      allowed: [],
      blocked: [{ name: 'loop.gif' }],
      stickers: [],
      emoji: { custom: [], unicode: [] },
      lines: [],
    }),
    sendAiReplyGuaranteed: async ({ content }) => {
      notices.push(content);
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'gif-only',
    content: 'what does this say',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1' },
    attachments: { size: 1 },
    stickers: { size: 0 },
  }, {});

  assert.deepEqual(notices, ['gif unsupported notice']);
});

test('supported media still reaches the model when gif items are excluded', async () => {
  let capturedUserContent = '';
  const notices = [];
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    buildAttachmentContext: async () => ({
      hasAny: true,
      allowed: [{ info: { kind: 'image', name: 'still.png' } }],
      blocked: [{ name: 'loop.gif' }],
      stickers: [],
      emoji: { custom: [], unicode: [] },
      lines: ['[attachment image: still.png | caption: menu screenshot | ocr: Enable feature]'],
    }),
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return 'ok from model';
    },
    sendAiReplyGuaranteed: async ({ content }) => {
      notices.push(content);
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'mixed-media',
    content: 'read this',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1' },
    attachments: { size: 2 },
    stickers: { size: 0 },
  }, {});

  assert.equal(notices.includes('gif unsupported notice'), false);
  assert.equal(capturedUserContent.includes('[attachment image: still.png | caption: menu screenshot | ocr: Enable feature]'), true);
});

test('analyzeImage refuses gif and video inputs for OCR', async () => {
  const analyzed = [];
  let groqOcrCalls = 0;
  let hfOcrCalls = 0;
  const restoreFetch = installFakeFetch('fake-media-bytes');
  try {

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    buildAttachmentContext: async (_message, { analyzeImage }) => {
      analyzed.push(await analyzeImage({
        url: 'https://example.test/loop.gif',
        name: 'loop.gif',
        contentType: 'image/gif',
        size: 512,
      }));
      analyzed.push(await analyzeImage({
        url: 'https://example.test/clip.mp4',
        name: 'clip.mp4',
        contentType: 'video/mp4',
        size: 1024,
      }));
      return {
        hasAny: true,
        allowed: [],
        blocked: [{ name: 'loop.gif' }, { name: 'clip.mp4' }],
        stickers: [],
        emoji: { custom: [], unicode: [] },
        lines: [],
      };
    },
    groqImageOcr: async () => {
      groqOcrCalls += 1;
      return 'ocr';
    },
    huggingfaceImageOcr: async () => {
      hfOcrCalls += 1;
      return 'ocr';
    },
  }));

  await handleAiChat({
    id: 'ocr-refuse-media',
    content: 'read this media',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1' },
    attachments: { size: 2, values: () => [] },
    stickers: { size: 0 },
  }, {});

  assert.deepEqual(analyzed, [
    { caption: '', ocrText: '', kind: 'gif' },
    { caption: '', ocrText: '', kind: 'video' },
  ]);
  assert.equal(groqOcrCalls, 0);
  assert.equal(hfOcrCalls, 0);
  } finally {
    restoreFetch();
  }
});

test('gemini media engine analyses gif attachments and feeds caption into reply context', async () => {
  const geminiCalls = [];
  const capturedUserContent = [];
  const restoreFetch = installFakeFetch('fake-gif-bytes');
  try {
    const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
      config: {
        allowAttachments: true,
        aiRawMode: true,
        groqApiKeys: ['gsk_key_1'],
        hfApiKeys: [],
        geminiApiKeys: ['AQ.gEmInImEdIaKeY'],
        geminiMediaModel: 'gemini-3.6-flash',
      },
      buildAttachmentContext: createAttachmentContextBuilder({}),
      geminiMediaAnalyze: async ({ apiKey, media, model }) => {
        geminiCalls.push({ apiKey, mimeType: media?.[0]?.mimeType, model });
        return 'Caption: a funny gif of a dog';
      },
      groqChatCompletion: async ({ messages }) => {
        const userMsg = messages.find((m) => m.role === 'user');
        capturedUserContent.push(String(userMsg?.content || ''));
        return 'ok from model';
      },
      sendAiReplyGuaranteed: async () => ({
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      }),
    }));

    await handleAiChat({
      id: 'gif-media-engine',
      content: 'what is this',
      author: { id: 'u1', tag: 'u1#0001' },
      channel: { id: 'c1', isTextBased: () => true },
      guild: { id: 'g1' },
      attachments: {
        size: 1,
        values: () => [{
          url: 'https://example.test/loop.gif',
          name: 'loop.gif',
          contentType: 'image/gif',
          size: 512,
        }],
      },
      stickers: { size: 0 },
    }, {});

    assert.equal(geminiCalls.length, 1);
    assert.equal(geminiCalls[0].mimeType, 'image/gif');
    assert.equal(geminiCalls[0].model, 'gemini-3.6-flash');
    assert.ok(String(capturedUserContent[0] || '').includes('a funny gif of a dog'));
  } finally {
    restoreFetch();
  }
});

test('detectMediaMimeType sniffs real formats from magic bytes', () => {
  const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(20)]);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(20)]);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
  const pdf = Buffer.concat([Buffer.from('%PDF-1.7'), Buffer.alloc(20)]);
  const mp4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftyp'), Buffer.alloc(20)]);
  assert.equal(detectMediaMimeType(gif), 'image/gif');
  assert.equal(detectMediaMimeType(png), 'image/png');
  assert.equal(detectMediaMimeType(jpeg), 'image/jpeg');
  assert.equal(detectMediaMimeType(webp), 'image/webp');
  assert.equal(detectMediaMimeType(pdf), 'application/pdf');
  assert.equal(detectMediaMimeType(mp4), 'video/mp4');
  assert.equal(detectMediaMimeType(Buffer.from('nothing here at all')), null);
});

test('classifyAttachmentType routes media by extension when contentType is missing', () => {
  const { classifyAttachmentType } = require('../src/ai/attachmentContext');
  const noCt = (name) => ({ name, contentType: '' });
  assert.equal(classifyAttachmentType(noCt('cat.png')), 'media');
  assert.equal(classifyAttachmentType(noCt('cat.jpg')), 'media');
  assert.equal(classifyAttachmentType(noCt('cat.webp')), 'media');
  assert.equal(classifyAttachmentType(noCt('cat.mp4')), 'media');
  assert.equal(classifyAttachmentType(noCt('cat.mp3')), 'media');
  assert.equal(classifyAttachmentType(noCt('cat.gif')), 'media');
  assert.equal(classifyAttachmentType(noCt('notes.txt')), 'text');
  assert.equal(classifyAttachmentType(noCt('cat.weird')), 'other');
});

test('gemini media analysis fixes gif mime when contentType is missing', async () => {
  const geminiCalls = [];
  const restoreFetch = installFakeFetch(Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(128)]));
  try {
    const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
      config: {
        allowAttachments: true,
        aiRawMode: true,
        groqApiKeys: [],
        hfApiKeys: [],
        geminiApiKeys: ['AQ.gEmInImEdIaKeY'],
      },
      buildAttachmentContext: createAttachmentContextBuilder({}),
      geminiMediaAnalyze: async ({ media }) => {
        geminiCalls.push({ mimeType: media?.[0]?.mimeType });
        return 'Caption: a gif of a cat';
      },
    }));

    await handleAiChat({
      id: 'gif-no-contenttype',
      content: 'what is this',
      author: { id: 'u1', tag: 'u1#0001' },
      channel: { id: 'c1', isTextBased: () => true },
      guild: { id: 'g1' },
      attachments: {
        size: 1,
        values: () => [{
          url: 'https://example.test/cat.webp',
          name: 'cat.webp',
          contentType: 'image/webp',
          size: 512,
        }],
      },
      stickers: { size: 0 },
    }, {});

    assert.equal(geminiCalls.length, 1);
    assert.equal(geminiCalls[0].mimeType, 'image/gif');
  } finally {
    restoreFetch();
  }
});

test('mp4 attachments are ignored without analysis or unsupported notice', async () => {
  const geminiCalls = [];
  let capturedUserContent = '';
  let replies = 0;
  const restoreFetch = installFakeFetch(Buffer.concat([Buffer.alloc(4), Buffer.from('ftyp'), Buffer.alloc(128)]));
  try {
    const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
      config: {
        allowAttachments: true,
        aiRawMode: true,
        groqApiKeys: ['gsk_key_1'],
        hfApiKeys: [],
        geminiApiKeys: ['AQ.gEmInImEdIaKeY'],
      },
      buildAttachmentContext: createAttachmentContextBuilder({}),
      geminiMediaAnalyze: async () => {
        geminiCalls.push(1);
        return 'Caption: should never be called';
      },
      groqChatCompletion: async ({ messages }) => {
        const userMsg = messages.find((m) => m.role === 'user');
        capturedUserContent = String(userMsg?.content || '');
        return 'ok from model';
      },
      sendAiReplyGuaranteed: async () => {
        replies += 1;
        return { sent: true, mode: 'primary', primary: { sent: true, reviewed: false, messageId: 'reply-1' } };
      },
    }));

    await handleAiChat({
      id: 'mp4-ignored',
      content: 'what is this',
      author: { id: 'u1', tag: 'u1#0001' },
      channel: { id: 'c1', isTextBased: () => true },
      guild: { id: 'g1' },
      attachments: {
        size: 1,
        values: () => [{
          url: 'https://example.test/movie.mp4',
          name: 'movie.mp4',
          contentType: 'video/mp4',
          size: 512,
        }],
      },
      stickers: { size: 0 },
    }, {});

    assert.equal(geminiCalls.length, 0);
    assert.equal(replies, 1);
    assert.ok(capturedUserContent.includes('[attachment video: movie.mp4]'));
  } finally {
    restoreFetch();
  }
});

test('direct media url in message content is analyzed like an attachment', async () => {
  const gifUrl = 'https://images-ext-1.discordapp.net/external/svz8yssYUHBHyp_SY1-tYQnotwSdrVX0eHJS8PDhU2E/https/r2.e-z.host/89f12c0f-033a-445c-a79d-0a1811ec8380/p3osq21w.gif';
  const geminiCalls = [];
  let capturedUserContent = '';
  let replies = 0;
  const restoreFetch = installFakeFetch(Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(128)]));
  try {
    const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
      config: {
        allowAttachments: true,
        aiRawMode: true,
        groqApiKeys: ['gsk_key_1'],
        hfApiKeys: [],
        geminiApiKeys: ['AQ.gEmInImEdIaKeY'],
      },
      buildAttachmentContext: createAttachmentContextBuilder({}),
      extractUrls: (text) => (String(text || '').includes('http') ? [gifUrl] : []),
      geminiMediaAnalyze: async () => {
        geminiCalls.push(1);
        return 'Caption: a swinging animation';
      },
      groqChatCompletion: async ({ messages }) => {
        const userMsg = messages.find((m) => m.role === 'user');
        capturedUserContent = String(userMsg?.content || '');
        return 'ok from model';
      },
      sendAiReplyGuaranteed: async () => {
        replies += 1;
        return { sent: true, mode: 'primary', primary: { sent: true, reviewed: false, messageId: 'reply-1' } };
      },
    }));

    await handleAiChat({
      id: 'linked-gif',
      content: gifUrl,
      author: { id: 'u1', tag: 'u1#0001' },
      channel: { id: 'c1', isTextBased: () => true },
      guild: { id: 'g1' },
      attachments: { size: 0 },
      stickers: { size: 0 },
    }, {});

    assert.equal(geminiCalls.length, 1);
    assert.equal(replies, 1);
    assert.ok(capturedUserContent.includes('p3osq21w.gif'));
    assert.ok(capturedUserContent.includes('[attachment gif: p3osq21w.gif |'));
  } finally {
    restoreFetch();
  }
});

test('gemini media engine parses caption and ocr split output', async () => {
  const geminiCalls = [];
  const restoreFetch = installFakeFetch('fake-frame-bytes');
  try {
    const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
      config: {
        allowAttachments: true,
        aiRawMode: true,
        groqApiKeys: [],
        hfApiKeys: [],
        geminiApiKeys: ['AQ.gEmInImEdIaKeY'],
      },
      buildAttachmentContext: createAttachmentContextBuilder({}),
      geminiMediaAnalyze: async () => {
        geminiCalls.push(1);
        return 'Caption: a war meme\nOCR: h 3 l l o   w o r l d\nsecond line';
      },
      sendAiReplyGuaranteed: async () => ({
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      }),
    }));

    await handleAiChat({
      id: 'gif-media-ocr',
      content: 'what does this say',
      author: { id: 'u1', tag: 'u1#0001' },
      channel: { id: 'c1', isTextBased: () => true },
      guild: { id: 'g1' },
      attachments: {
        size: 1,
        values: () => [{
          url: 'https://example.test/meme.gif',
          name: 'meme.gif',
          contentType: 'image/gif',
          size: 512,
        }],
      },
      stickers: { size: 0 },
    }, {});

    assert.equal(geminiCalls.length, 1);
  } finally {
    restoreFetch();
  }
});

test('does not log successful autorespond AI replies', async () => {
  const logEmbeds = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    hasMediaAttachment: () => false,
    buildAttachmentContext: async () => ({
      hasAny: false,
      allowed: [],
      blocked: [],
      stickers: [],
      emoji: { custom: [], unicode: [] },
      lines: [],
    }),
    buildModLogEmbed: (payload) => payload,
    sendLogEmbed: async (_ctx, embed) => {
      logEmbeds.push(embed);
    },
  }));

  await handleAiChat({
    id: 'autorespond-log-reason',
    content: 'hello there',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Guild One' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {
    triggerReason: 'server-autorespond-includes-match',
    isRandomTrigger: false,
  });

  assert.equal(logEmbeds.length, 0);
});

test('does not log successful random AI replies', async () => {
  const logEmbeds = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    hasMediaAttachment: () => false,
    buildAttachmentContext: async () => ({
      hasAny: false,
      allowed: [],
      blocked: [],
      stickers: [],
      emoji: { custom: [], unicode: [] },
      lines: [],
    }),
    buildModLogEmbed: (payload) => payload,
    sendLogEmbed: async (_ctx, embed) => {
      logEmbeds.push(embed);
    },
  }));

  await handleAiChat({
    id: 'random-log-reason',
    content: 'ambient chat',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Guild One' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {
    triggerReason: 'random',
    isRandomTrigger: true,
  });

  assert.equal(logEmbeds.length, 0);
});

test('random trigger prompt is framed as ambient conversation and keeps mention text non-pinging', async () => {
  let capturedUserContent = '';
  let sentPayload = null;

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: false,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: [],
    },
    hasMediaAttachment: () => false,
    buildAttachmentContext: async () => ({
      hasAny: false,
      allowed: [],
      blocked: [],
      stickers: [],
      emoji: { custom: [], unicode: [] },
      lines: [],
    }),
    buildAiSystemPrompt: () => 'system prompt',
    fetchRecentChannelMessages: async () => [
      { id: 'old1', content: 'previous topic', author: { id: 'u2', tag: 'u2#0001' } },
    ],
    selectAdaptiveFallbackContext: (messages) => messages,
    formatMessageForContext: (msg) => `${msg.author?.tag || 'unknown'}: ${msg.content || ''}`,
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return '@everyone <@&123456789012345678> hi <@999999999999999999>';
    },
    sanitizeAiOutput: (s) => ({ text: String(s || ''), analysis: { reasons: [] } }),
    convertKnownUsernamesToMentions: (text) => ({ text: String(text || ''), userIds: ['999999999999999999'] }),
    allowedMentionsAiReplyPing: () => ({
      parse: [],
      roles: [],
      users: [],
      repliedUser: true,
    }),
    sendAiReplyGuaranteed: async ({ content, sendPrimary }) => {
      const primary = await sendPrimary(content);
      return {
        sent: !!primary?.sent,
        mode: 'primary',
        primary,
      };
    },
    sendWithMentionReview: async (payload) => {
      sentPayload = payload;
      return { sent: true, reviewed: false, messageId: 'reply-1' };
    },
  }));

  await handleAiChat({
    id: 'random-ambient',
    content: 'lol true',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Guild One' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {
    triggerReason: 'random',
    isRandomTrigger: true,
  });

  assert.equal(capturedUserContent.includes('Random trigger mode: ambient jump-in'), true);
  assert.equal(capturedUserContent.includes('Latest ambient channel message from u1#0001: lol true'), true);
  assert.equal(capturedUserContent.includes('New message from u1#0001: lol true'), false);
  assert.equal(sentPayload.content, '@everyone <@&123456789012345678> hi <@999999999999999999>');
  assert.deepEqual(sentPayload.allowedMentions, {
    parse: [],
    roles: [],
    users: [],
    repliedUser: true,
  });
});

test('autorespond prompt uses recent channel context and speaker trigger metadata', async () => {
  let capturedUserContent = '';

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: false,
      aiRawMode: false,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: [],
    },
    hasMediaAttachment: () => false,
    buildAttachmentContext: async () => ({
      hasAny: false,
      allowed: [],
      blocked: [],
      stickers: [],
      emoji: { custom: [], unicode: [] },
      lines: [],
    }),
    buildAiSystemPrompt: () => 'system prompt',
    fetchRecentChannelMessages: async () => [
      { id: 'old1', content: 'talking about beta builds', author: { id: 'u2', tag: 'u2#0001' } },
    ],
    selectAdaptiveFallbackContext: (messages) => messages,
    formatMessageForContext: (msg) => `${msg.author?.tag || 'unknown'}: ${msg.content || ''}`,
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return 'plain reply';
    },
    sendAiReplyGuaranteed: async () => ({
      sent: true,
      mode: 'primary',
      primary: { sent: true, reviewed: false, messageId: 'reply-1' },
    }),
  }));

  await handleAiChat({
    id: 'autorespond-context',
    content: 'beta phrase dropped',
    author: {
      id: 'u1',
      tag: 'u1#0001',
      username: 'userone',
      globalName: 'User One',
    },
    member: {
      displayName: 'Server User One',
      permissions: { has: (flag) => flag === 'ManageMessages' },
    },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Guild One' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {
    triggerReason: 'server-autorespond-includes-match',
    replySource: 'server-autorespond',
    autoRespondMatchedTrigger: 'beta phrase',
  });

  assert.equal(capturedUserContent.includes('Recent channel context'), true);
  assert.equal(capturedUserContent.includes('u2#0001: talking about beta builds'), true);
  assert.equal(capturedUserContent.includes('Trigger: server-autorespond-includes-match'), true);
  assert.equal(capturedUserContent.includes('Matched autorespond trigger: beta phrase'), true);
  assert.equal(capturedUserContent.includes('Current speaker: tag=u1#0001 | display=Server User One | id=u1 | bot=no | mod=yes'), true);
  assert.equal(capturedUserContent.includes('Autorespond mode: ambient relevant-channel participation'), true);
  assert.equal(capturedUserContent.includes('Latest ambient channel message from u1#0001: beta phrase dropped'), true);
});

test('speaker permission metadata ignores invalid Discord.js bitfield strings', async () => {
  let capturedUserContent = '';

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: false,
      aiRawMode: false,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: [],
    },
    hasMediaAttachment: () => false,
    buildAttachmentContext: async () => ({
      hasAny: false,
      allowed: [],
      blocked: [],
      stickers: [],
      emoji: { custom: [], unicode: [] },
      lines: [],
    }),
    buildAiSystemPrompt: () => 'system prompt',
    fetchRecentChannelMessages: async () => [],
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return 'plain reply';
    },
    sendAiReplyGuaranteed: async () => ({
      sent: true,
      mode: 'primary',
      primary: { sent: true, reviewed: false, messageId: 'reply-1' },
    }),
  }));

  await assert.doesNotReject(() => handleAiChat({
    id: 'permissions-no-throw',
    content: 'hello',
    author: { id: 'u1', tag: 'u1#0001', username: 'userone' },
    member: {
      displayName: 'Server User One',
      permissions: {
        has: (flag) => {
          if (/^[A-Z_]+$/.test(String(flag))) {
            throw Object.assign(new RangeError(`Invalid bitfield flag or number: ${flag}`), {
              code: 'BitFieldInvalid',
            });
          }
          return false;
        },
      },
    },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Guild One' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {
    triggerReason: 'server-autorespond-includes-match',
    replySource: 'server-autorespond',
    autoRespondMatchedTrigger: 'hello',
  }));

  assert.equal(capturedUserContent.includes('Current speaker: tag=u1#0001 | display=Server User One | id=u1 | bot=no | mod=no'), true);
});

test('corrupted output switches to a different model before send', async () => {
  const groqCalls = [];
  const sent = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: ['hf_key_1'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['groq', 'huggingface'],
    resolveGroqChatModels: () => ['model-a', 'model-b'],
    groqChatCompletion: async ({ model }) => {
      groqCalls.push(model);
      if (model === 'model-a') {
        return 'Gl Mc Mcgl Mc Mont Mr MrFrgl Mc Thomas gl玻 par Q glBr gl U Qinner McBr';
      }
      return 'clean retry answer';
    },
    huggingfaceChatCompletion: async () => 'hf fallback answer',
    looksLikeCorruptedModelOutput: (text) => /mcgl|qinner|ste青oublebon/i.test(String(text || '')),
    sendAiReplyGuaranteed: async ({ content }) => {
      sent.push(String(content || ''));
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'corrupted-retry-same',
    content: 'normal chat pls',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(groqCalls.length, 2);
  assert.deepEqual(groqCalls, ['model-a', 'model-b']);
  assert.deepEqual(sent, ['clean retry answer']);
});

test('corrupted output switches to alternate provider when the original model is the only Groq option', async () => {
  let groqCalls = 0;
  let hfCalls = 0;
  const sent = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: ['hf_key_1'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['groq', 'huggingface'],
    resolveGroqChatModels: () => ['model-a'],
    resolveHfChatModels: () => ['hf-a'],
    groqChatCompletion: async () => {
      groqCalls += 1;
      return 'Gl Mc Mcgl Mc Mont Mr MrFrgl Mc Thomas gl玻 par Q glBr gl U Qinner McBr';
    },
    huggingfaceChatCompletion: async () => {
      hfCalls += 1;
      return 'clean hf answer';
    },
    looksLikeCorruptedModelOutput: (text) => /mcgl|qinner|ste青oublebon/i.test(String(text || '')),
    sendAiReplyGuaranteed: async ({ content }) => {
      sent.push(String(content || ''));
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'corrupted-switch-provider',
    content: 'another normal chat',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(groqCalls, 1);
  assert.equal(hfCalls, 1);
  assert.deepEqual(sent, ['clean hf answer']);
});

test('corrupted bot reply is suppressed from chat context before prompt build', async () => {
  let capturedUserContent = '';
  const corruptedBotText = 'Max Ednew new ed home生物 new nationalnewroad home governmentnewchool masternew government家里 government commercial bi government important父 existing commercialnew complex existingnew government existing母new newnew government弟new government Min governmentAT mobile constructionroadAT劳';

  const handleAiChat = createAiChatHandler(buildDeps({
    config: {
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: [],
    },
    client: { user: { id: 'bot1', username: 'Goose' } },
    DEFAULT_PREFIX: '!',
    GROQ_API_KEY: '',
    HUGGINGFACE_API_KEY: '',
    DEFAULT_GROQ_VISION_MODEL: 'vision',
    DEFAULT_HF_VISION_MODEL: 'vision',
    AI_CALL_TIMEOUT_MS: 5_000,
    FALLBACK_AI_REPLY_TEXT: 'fallback',
    BOT_TIMEZONE: 'UTC',
    BOT_TIME_LOCALE: 'en-US',
    BOT_USERNAME_TAG: '@goose',
    WEAO_MAX_MATCHES: 3,
    MAX_REPLY_CHAIN_DEPTH: 3,
    MAX_RANDOM_CONTEXT_KEEP: 2,
    MIN_RANDOM_CONTEXT_KEEP: 1,
    MAX_RANDOM_CONTEXT_SCAN: 4,
    MAX_IMAGE_ATTACHMENT_BYTES: 1_000_000,
    IMAGE_ANALYSIS_TIMEOUT_MS: 2_000,
    AI_RATE_LIMIT_PER_MINUTE: 20,
    AI_RATE_LIMIT_PING_ONLY_PER_MINUTE: 5,
    aiRateLimitBuckets: new Map(),
    aiInFlight: new Map(),
    addToUserBucket: () => ({ ok: true }),
    allowedMentionsSafe: () => ({ parse: [] }),
    allowedMentionsAiReplyPing: () => ({ parse: [] }),
    getGuildConfig: () => ({ prefix: '!' }),
    isUserAiBlacklisted: () => false,
    detectReplyLanguage: () => 'en',
    getExactQuickReply: () => '',
    isBotInviteRequest: () => false,
    startTyping: () => () => {},
    hasMediaAttachment: () => false,
    buildCurrentDateTimeContext: () => ({ timeZone: 'UTC', localText: 'now', isoUtc: 'now', unixSeconds: 0 }),
    stripControlChars: (s) => String(s || ''),
    stripOutputControlChars: (s) => String(s || ''),
    resolveInferenceProviders: () => ['groq'],
    extractWebSearchQuery: () => '',
    performWebSearch: async () => [],
    extractUrls: () => [],
    extractCustomEmojiTokens: () => [],
    extractUnicodeEmojiTokens: () => [],
    fetchReplyChain: async () => [{
      author: { id: 'bot1', tag: 'Goose#9289', bot: true },
      member: { displayName: 'wasps fav duck UwU' },
      content: corruptedBotText,
      attachments: { size: 0, values: () => [] },
      stickers: { size: 0 },
      embeds: [],
    }],
    buildReplyChainImageContext: async () => [],
    selectAdaptiveFallbackContext: () => [],
    formatMessageForContext: (msg) => String(msg?.content || ''),
    detectContextTopicMix: () => ({ mixed: false }),
    shouldBuildMemberFactsContext: () => false,
    shouldIncludeAuthorFactsTarget: () => false,
    buildAuthorMemberFactsTarget: () => null,
    extractAskedMemberTargets: async () => [],
    buildMemberFactsBlock: async () => '',
    isExecutorQuestion: () => false,
    isExecutorStatusFactRequestText: () => false,
    fetchAllExploits: async () => [],
    buildExecutorTrackerSummary: () => '',
    buildVisibleChannelsBlock: async () => '',
    pickBotNameFromDisplayName: () => 'Goose',
    buildRawAiSystemPrompt: () => 'system prompt',
    buildAiSystemPrompt: () => 'system prompt',
    computeAiChatTimeoutMs: () => 5_000,
    computeDynamicTemperature: () => 0.7,
    getGroqKeyPoolWithAvailability: (keys) => ({ available: keys, cooling: [] }),
    buildAllGroqKeysCoolingError: () => Object.assign(new Error('cooling'), { status: 429 }),
    resolveGroqChatModels: () => ['model-a'],
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return 'plain reply';
    },
    markGroqInferenceUsage: () => {},
    clearGroqKeyRateLimitIfExpired: () => {},
    markGroqKeyRateLimited: () => {},
    isGroqRateLimitError: () => false,
    isGroqOrganizationRestrictedError: () => false,
    isGroqServiceUnavailableError: () => false,
    handleGroqRestrictedKey: async () => {},
    isGroqCreditDepletedError: () => false,
    maskApiKey: () => 'masked',
    notifyCreatorLowCredits: async () => false,
    dropGroqManagedKey: () => ({ removed: false }),
    groqDepletedCounts: new Map(),
    groqDepletedCreatorNotified: new Set(),
    summarizeErr: (e) => String(e?.message || e || ''),
    safeReply: async () => null,
    safeReplyTracked: async () => ({ id: 'reply-1' }),
    sendAiReplyGuaranteed: async () => ({
      sent: true,
      mode: 'primary',
      primary: { sent: true, reviewed: false, messageId: 'reply-1' },
    }),
    stripModelThinking: (s) => String(s || ''),
    shouldRetryForLocaleMismatch: () => false,
    normalizeAiStyle: (s) => String(s || ''),
    looksLikeCorruptedModelOutput: (text) => /home生物|government家里|constructionroadAT劳/i.test(String(text || '')),
    looksLikeMemberFactsLeak: () => false,
    looksLikePromptLeak: () => false,
    looksLikeReasoningLeak: () => false,
    collapseRepetitiveLines: (lines) => lines,
    trackBotMessage: () => {},
  }));

  await handleAiChat({
    id: 'corrupted-context',
    content: 'is that a',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, { repliedToMessageId: 'prev1' });

  assert.equal(capturedUserContent.includes(corruptedBotText), false);
  assert.equal(capturedUserContent.includes('[previous bot reply omitted: corrupted output]'), true);
});

test('guild debug mode uploads debug payload without success log embeds', async () => {
  const logEmbeds = [];
  const uploadPayloads = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: ['hf_key_1'],
    },
    hasMediaAttachment: () => false,
    getGuildConfig: () => ({ prefix: '!', aiDebugEnabled: true }),
    resolveInferenceProviders: () => ['huggingface', 'groq'],
    resolveHfChatModels: () => ['hf-a', 'hf-b'],
    resolveGroqChatModels: () => ['gq-a'],
    huggingfaceChatCompletion: async () => 'debug mode reply text',
    sendAiReplyGuaranteed: async () => ({
      sent: false,
      mode: 'failed',
      primary: {
        sent: false,
        reviewed: false,
        error: 'discord blocked',
      },
      fallbackMessage: null,
      finalError: 'discord blocked',
    }),
    uploadAiDebugLoadstring: async (payload) => {
      uploadPayloads.push(payload);
      return {
        ok: true,
        scriptName: 'ai-debug-hash',
        publicPath: '/goose/ai-debug-hash',
        publicUrl: 'https://example.org/goose/ai-debug-hash',
      };
    },
    buildModLogEmbed: (payload) => payload,
    sendLogEmbed: async (_ctx, embed) => {
      logEmbeds.push(embed);
    },
  }));

  await handleAiChat({
    id: 'debug-ai-reply',
    content: 'please answer this',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Guild One' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(uploadPayloads.length, 1);
  assert.deepEqual(uploadPayloads[0].inferenceProviders, ['huggingface', 'groq']);
  assert.equal(uploadPayloads[0].selectedProvider, 'huggingface');
  assert.equal(Array.isArray(uploadPayloads[0].providerAttempts), true);
  assert.equal(uploadPayloads[0].providerAttempts.length, 1);
  assert.equal(uploadPayloads[0].providerAttempts[0].provider, 'huggingface');
  assert.equal(uploadPayloads[0].providerAttempts[0].success, true);

  assert.equal(logEmbeds.length, 0);
  assert.equal(uploadPayloads[0].guildId, undefined);
  assert.equal(uploadPayloads[0].userId, undefined);
  assert.equal(uploadPayloads[0].guildName, 'Guild One');
});

test('huggingface primary auth error does not fallback to groq when hf is primary', async () => {
  let groqCalls = 0;
  const replies = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: ['hf_key_1'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['huggingface', 'groq'],
    resolveHfChatModels: () => ['hf-a'],
    resolveGroqChatModels: () => ['gq-a'],
    huggingfaceChatCompletion: async () => {
      const err = new Error('unauthorized');
      err.status = 401;
      err.code = 'HF_HTTP_ERROR';
      throw err;
    },
    groqChatCompletion: async () => {
      groqCalls += 1;
      return 'groq fallback answer';
    },
    safeReply: async (_message, payload) => {
      replies.push(payload);
      return payload;
    },
    sendAiReplyGuaranteed: async () => ({
      sent: true,
      mode: 'primary',
      primary: { sent: true, reviewed: false, messageId: 'reply-1' },
    }),
  }));

  await handleAiChat({
    id: 'hf-no-fallback-auth',
    content: 'hello',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(groqCalls, 0);
  assert.equal(replies.length > 0, true);
  assert.match(String(replies[0]?.content || ''), /my brain didn't work rn try again later/i);
});

test('huggingface-first only falls back to groq after huggingface keys are exhausted', async () => {
  const uploadPayloads = [];
  let hfCalls = 0;
  let groqCalls = 0;
  const sent = [];
  const hfAttemptLogs = [];
  const originalConsoleError = console.error;
  console.error = (...args) => {
    const line = args.map((part) => String(part || '')).join(' ');
    if (line.includes('[ai-chat] hf chat attempt failed')) {
      hfAttemptLogs.push(line);
    }
  };

  try {
    const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
      config: {
        allowAttachments: true,
        aiRawMode: true,
        groqApiKeys: ['gsk_key_1'],
        hfApiKeys: ['hf_key_1', 'hf_key_2'],
      },
      hasMediaAttachment: () => false,
      getGuildConfig: () => ({ prefix: '!', aiDebugEnabled: true }),
      resolveInferenceProviders: () => ['huggingface', 'groq'],
      resolveHfChatModels: () => ['hf-a'],
      resolveGroqChatModels: () => ['gq-a'],
      huggingfaceChatCompletion: async () => {
        hfCalls += 1;
        const err = new Error(`hf failed ${hfCalls}`);
        err.status = 500;
        throw err;
      },
      groqChatCompletion: async () => {
        groqCalls += 1;
        return 'groq fallback answer';
      },
      sendAiReplyGuaranteed: async ({ content }) => {
        sent.push(String(content || ''));
        return {
          sent: true,
          mode: 'primary',
          primary: { sent: true, reviewed: false, messageId: 'reply-1' },
        };
      },
      uploadAiDebugLoadstring: async (payload) => {
        uploadPayloads.push(payload);
        return { ok: true, scriptName: 'debug', publicPath: '/goose/debug' };
      },
      buildModLogEmbed: (payload) => payload,
    }));

    await handleAiChat({
      id: 'hf-exhaust-then-groq',
      content: 'test provider order',
      author: { id: 'u1', tag: 'u1#0001' },
      channel: { id: 'c1', isTextBased: () => true },
      guild: { id: 'g1', name: 'Guild One' },
      attachments: { size: 0 },
      stickers: { size: 0 },
    }, {});
  } finally {
    console.error = originalConsoleError;
  }

  assert.equal(hfCalls, 2);
  assert.equal(groqCalls, 1);
  assert.deepEqual(sent, ['groq fallback answer']);
  assert.equal(uploadPayloads.length, 1);
  assert.equal(uploadPayloads[0].selectedProvider, 'groq');
  assert.equal(uploadPayloads[0].providerAttempts.length, 2);
  assert.equal(uploadPayloads[0].providerAttempts[0].provider, 'huggingface');
  assert.equal(uploadPayloads[0].providerAttempts[0].exhausted, true);
  assert.equal(uploadPayloads[0].providerAttempts[0].success, false);
  assert.equal(uploadPayloads[0].providerAttempts[0].attemptedKeys, 2);
  assert.equal(uploadPayloads[0].providerAttempts[1].provider, 'groq');
  assert.equal(uploadPayloads[0].providerAttempts[1].success, true);
  assert.equal(hfAttemptLogs.length, 2);
  assert.match(hfAttemptLogs[0], /switching to next HF key/i);
  assert.match(hfAttemptLogs[1], /all HF keys\/models exhausted/i);
});

test('huggingface primary timeout falls back to groq when hf is primary', async () => {
  let hfCalls = 0;
  let groqCalls = 0;
  const sent = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: ['hf_key_1'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['huggingface', 'groq'],
    resolveHfChatModels: () => ['hf-a'],
    resolveGroqChatModels: () => ['gq-a'],
    huggingfaceChatCompletion: async () => {
      hfCalls += 1;
      const err = new Error('timeout');
      err.code = 'HF_TIMEOUT';
      throw err;
    },
    groqChatCompletion: async () => {
      groqCalls += 1;
      return 'groq fallback answer';
    },
    sendAiReplyGuaranteed: async ({ content }) => {
      sent.push(String(content || ''));
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'hf-fallback-timeout',
    content: 'hello',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(hfCalls, 1);
  assert.equal(groqCalls, 1);
  assert.deepEqual(sent, ['groq fallback answer']);
});

test('huggingface monthly credits depletion marks key as cooling for calendar month and advances to next key', async () => {
  let hfCalls = 0;
  const rateLimited = [];
  const sent = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: ['hf_key_1', 'hf_key_2'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['huggingface', 'groq'],
    resolveHfChatModels: () => ['hf-a', 'hf-b'],
    resolveGroqChatModels: () => ['gq-a'],
    huggingfaceChatCompletion: async ({ apiKey }) => {
      hfCalls += 1;
      if (apiKey === 'hf_key_1') {
        const err = new Error('Hugging Face chat error 402: {"error":"You have depleted your monthly included credits."}');
        err.status = 402;
        err.code = 'HF_HTTP_ERROR';
        err.body = '{"error":"You have depleted your monthly included credits."}';
        throw err;
      }
      return 'hf second key worked';
    },
    markHfKeyRateLimited: (_key, err) => {
      rateLimited.push(Number(err?.retryAfterMs) || 0);
    },
    sendAiReplyGuaranteed: async ({ content }) => {
      sent.push(String(content || ''));
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'hf-monthly-depleted',
    content: 'hello',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(hfCalls, 2);
  assert.equal(rateLimited.length, 1);
  assert.equal(rateLimited[0] >= 27 * 24 * 60 * 60 * 1000, true);
  assert.equal(rateLimited[0] <= 32 * 24 * 60 * 60 * 1000, true);
  assert.deepEqual(sent, ['hf second key worked']);
});

test('huggingface server_overload does not mark key as rate-limited', async () => {
  let hfCalls = 0;
  let groqCalls = 0;
  const rateLimited = [];
  const sent = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: ['hf_key_1', 'hf_key_2'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['huggingface', 'groq'],
    resolveHfChatModels: () => ['hf-a'],
    resolveGroqChatModels: () => ['gq-a'],
    huggingfaceChatCompletion: async () => {
      hfCalls += 1;
      const err = new Error('Hugging Face chat error 429: {"error":"server_overload"}');
      err.status = 429;
      err.code = 'HF_HTTP_ERROR';
      err.body = '{"error":"server_overload"}';
      throw err;
    },
    groqChatCompletion: async () => {
      groqCalls += 1;
      return 'groq fallback answer';
    },
    markHfKeyRateLimited: (key) => {
      rateLimited.push(key);
    },
    sendAiReplyGuaranteed: async ({ content }) => {
      sent.push(String(content || ''));
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'hf-server-overload',
    content: 'hello',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(hfCalls, 2);
  assert.equal(groqCalls, 1);
  assert.deepEqual(rateLimited, []);
  assert.deepEqual(sent, ['groq fallback answer']);
});

test('huggingface insufficient permissions removes key and advances to next key', async () => {
  let hfCalls = 0;
  const droppedKeys = [];
  const sent = [];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      allowAttachments: true,
      aiRawMode: true,
      groqApiKeys: ['gsk_key_1'],
      hfApiKeys: ['hf_key_1', 'hf_key_2'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['huggingface', 'groq'],
    resolveHfChatModels: () => ['hf-a', 'hf-b'],
    resolveGroqChatModels: () => ['gq-a'],
    huggingfaceChatCompletion: async ({ apiKey }) => {
      hfCalls += 1;
      if (apiKey === 'hf_key_1') {
        const err = new Error('Hugging Face chat error 403: {"error":"This authentication method does not have sufficient permissions"}');
        err.status = 403;
        err.code = 'HF_HTTP_ERROR';
        err.body = '{"error":"This authentication method does not have sufficient permissions"}';
        throw err;
      }
      return 'hf fallback key worked';
    },
    dropHfManagedKey: (key) => {
      droppedKeys.push(String(key || ''));
      return { removed: true, remaining: 1, masked: 'masked' };
    },
    sendAiReplyGuaranteed: async ({ content }) => {
      sent.push(String(content || ''));
      return {
        sent: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
  }));

  await handleAiChat({
    id: 'hf-perm-remove',
    content: 'hello',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(hfCalls, 2);
  assert.deepEqual(droppedKeys, ['hf_key_1']);
  assert.deepEqual(sent, ['hf fallback key worked']);
});

test('createAiChatHandler initializes with empty deps and handles search message without throwing', async () => {
  const handleAiChat = createAiChatHandler({});
  assert.ok(typeof handleAiChat === 'function');

  // Should execute cleanly without TypeError: extractWebSearchQuery is not a function
  await assert.doesNotReject(async () => {
    await handleAiChat({
      id: 'msg-default-deps',
      content: 'search: what is the meaning of life? https://example.com',
      author: { id: 'u1', tag: 'u1#0001' },
      channel: { id: 'c1', isTextBased: () => true },
      guild: null,
      attachments: { size: 0 },
      stickers: { size: 0 },
    }, {});
  });
});

test('createAiChatHandler suppresses output when model returns (no response needed)', async () => {
  const sent = [];
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    hasMediaAttachment: () => false,
    groqChatCompletion: async () => '(no response needed)',
    sendAiReplyGuaranteed: async ({ content }) => {
      sent.push(content);
      return {
        ok: true,
        mode: 'primary',
        primary: { sent: true, reviewed: false, messageId: 'reply-1' },
      };
    },
    safeReplyTracked: async (msg, payload) => {
      sent.push(payload.content);
      return { id: 'fallback-1' };
    },
  }));

  await handleAiChat({
    id: 'msg-no-response',
    content: ',pat @Alviehjjk',
    author: { id: 'u1', tag: 'u1#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(sent.length, 0, 'No message should be sent when model returns (no response needed)');
});

test('createAiChatHandler reacts with loading during skill execution and records server debug state', async () => {
  let reactionAdded = null;
  let reactionRemoved = false;
  const mockReaction = {
    emoji: { id: '⏳' },
    users: {
      remove: async () => {
        reactionRemoved = true;
      },
    },
  };

  const mockMessage = {
    id: 'msg-skill-1',
    content: 'search the web for something',
    author: { id: 'u1', tag: 'user#0001', username: 'user' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g-test-debug', name: 'Debug Guild' },
    attachments: { size: 0 },
    stickers: { size: 0 },
    react: async (emoji) => {
      reactionAdded = emoji;
      return mockReaction;
    },
    reactions: {
      cache: new Map([['⏳', mockReaction]]),
    },
  };

  let callCount = 0;
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    client: {
      user: { id: 'bot-id' },
    },
    config: {
      aiRawMode: true,
      groqApiKeys: ['gsk_test'],
      guildConfigs: {
        'g-test-debug': { aiDebugEnabled: true },
      },
    },
    getGuildConfig: (_cfg, gId) => ({ prefix: '!', aiDebugEnabled: true }),
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['groq'],
    resolveGroqChatModels: () => ['llama-3.3-70b-versatile'],
    groqChatCompletion: async () => {
      callCount += 1;
      if (callCount === 1) {
        return {
          text: '<think>thinking deeply</think>',
          tool_calls: [{
            id: 'call_1',
            type: 'function',
            function: {
              name: 'discord_context',
              arguments: JSON.stringify({ action: 'channel_info' }),
            },
          }],
        };
      }
      return {
        text: '<think>thinking deeply</think>here is the channel info result',
      };
    },
    sendAiReplyGuaranteed: async () => ({
      sent: true,
      mode: 'primary',
      primary: { sent: true, reviewed: false, messageId: 'reply-1' },
    }),
  }));

  await handleAiChat(mockMessage, {});

  const { getServerAiDebug } = require('../src/services/aiDebugStateService');
  const serverDebug = getServerAiDebug('g-test-debug');

  assert.ok(reactionAdded, 'Loading reaction should be added on skill execution');
  assert.equal(reactionRemoved, true, 'Loading reaction should be cleaned up after response');
  assert.ok(serverDebug, 'Server debug entry should be recorded');
  assert.equal(serverDebug.guildId, 'g-test-debug');
  assert.equal(serverDebug.thinking, 'thinking deeply');
  assert.ok(serverDebug.skillsUsed.some((s) => s.name === 'discord_context'));
});

test('ai failure causing maintenance reply logs error to global log with bypassRateLimitCheck', async () => {
  const globalLogCalls = [];
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      groqApiKeys: ['gsk_1'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['groq'],
    getGroqKeyPoolWithAvailability: () => ({ available: ['gsk_1'], cooling: [] }),
    groqChatCompletion: async () => {
      const err = new Error('500 internal error');
      err.status = 500;
      throw err;
    },
    logErrorToGlobalLog: async (params) => {
      globalLogCalls.push(params);
    },
    safeReply: async () => {},
  }));

  await handleAiChat({
    id: 'msg-err-log',
    content: 'hello world',
    author: { id: 'u1', tag: 'user#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Test Guild' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(globalLogCalls.length, 1);
  assert.equal(globalLogCalls[0].context, 'ai-reply-failed');
  assert.equal(globalLogCalls[0].source, 'aiChat');
  assert.equal(globalLogCalls[0].bypassRateLimitCheck, true);
  assert.equal(globalLogCalls[0].error.message, '500 internal error');
});

test('groq rotates to next available key when the first key is 429 rate limited', async () => {
  const keysAttempted = [];
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      groqApiKeys: ['gsk_key_1', 'gsk_key_2'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['groq'],
    getGroqKeyPoolWithAvailability: () => ({ available: ['gsk_key_1', 'gsk_key_2'], cooling: [] }),
    isGroqRateLimitError: (e) => e?.status === 429,
    groqChatCompletion: async ({ apiKey }) => {
      keysAttempted.push(apiKey);
      if (apiKey === 'gsk_key_1') {
        const err = new Error('rate limited');
        err.status = 429;
        throw err;
      }
      return { text: 'success from key 2' };
    },
    sendAiReplyGuaranteed: async () => ({ sent: true }),
  }));

  await handleAiChat({
    id: 'msg-groq-rot',
    content: 'test key rotation',
    author: { id: 'u1', tag: 'user#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.deepEqual(keysAttempted, ['gsk_key_1', 'gsk_key_2']);
});

test('groq key access restricted immediately aborts groq and falls back to huggingface', async () => {
  const providersCalled = [];
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      groqApiKeys: ['gsk_key_1', 'gsk_key_2'],
      hfApiKeys: ['hfsk_1'],
    },
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['groq', 'huggingface'],
    getGroqKeyPoolWithAvailability: () => ({ available: ['gsk_key_1', 'gsk_key_2'], cooling: [] }),
    getHfKeyPoolWithAvailability: () => ({ available: ['hfsk_1'], cooling: [] }),
    isGroqOrganizationRestrictedError: (e) => e?.status === 403 && e?.message === 'access_restricted',
    groqChatCompletion: async ({ apiKey }) => {
      providersCalled.push(`groq:${apiKey}`);
      const err = new Error('access_restricted');
      err.status = 403;
      err.body = 'access_restricted';
      throw err;
    },
    huggingfaceChatCompletion: async ({ apiKey }) => {
      providersCalled.push(`huggingface:${apiKey}`);
      return { text: 'success from huggingface' };
    },
    sendAiReplyGuaranteed: async () => ({ sent: true }),
  }));

  await handleAiChat({
    id: 'msg-groq-restricted',
    content: 'test access restriction',
    author: { id: 'u1', tag: 'user#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(providersCalled[0], 'groq:gsk_key_1');
  assert.equal(providersCalled.includes('groq:gsk_key_2'), false);
  assert.equal(providersCalled[1], 'huggingface:hfsk_1');
});

test('circumstance routing orders primary then secondary provider based on word threshold', async () => {
  let calledProvider = '';
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      aiCircumstanceRouting: {
        enabled: true,
        wordThreshold: 50,
        shortProvider: 'groq',
        shortSecondaryProvider: 'huggingface',
        longProvider: 'huggingface',
        longSecondaryProvider: 'groq',
      },
    },
    hasMediaAttachment: () => false,
    skipProviderReordering: false,
    resolveInferenceProviders: () => ['groq', 'huggingface', 'gemini'],
    getGroqKeyPoolWithAvailability: () => ({ available: ['gsk_1'], cooling: [] }),
    getHfKeyPoolWithAvailability: () => ({ available: ['hfsk_1'], cooling: [] }),
    groqChatCompletion: async () => {
      calledProvider = 'groq';
      return { text: 'reply groq' };
    },
    huggingfaceChatCompletion: async () => {
      calledProvider = 'huggingface';
      return { text: 'reply huggingface' };
    },
    sendAiReplyGuaranteed: async () => ({ sent: true }),
  }));

  // Short message (< 50 words) -> shortProvider is groq
  await handleAiChat({
    id: 'msg-short',
    content: 'short prompt',
    author: { id: 'u1', tag: 'user#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});
  assert.equal(calledProvider, 'groq');

  // Long message (>= 50 words) -> longProvider is huggingface
  const longText = new Array(60).fill('word').join(' ');
  await handleAiChat({
    id: 'msg-long',
    content: longText,
    author: { id: 'u1', tag: 'user#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});
  assert.equal(calledProvider, 'huggingface');
});

test('circumstance routing never reaches unrouted gemini while routed providers have ready keys', async () => {
  const called = [];
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      groqApiKeys: ['gsk_1'],
      hfApiKeys: ['hfsk_1'],
      geminiApiKeys: ['gm_1'],
      aiCircumstanceRouting: {
        enabled: true,
        wordThreshold: 50,
        shortProvider: 'groq',
        shortSecondaryProvider: 'huggingface',
        longProvider: 'groq',
        longSecondaryProvider: 'huggingface',
      },
    },
    hasMediaAttachment: () => false,
    skipProviderReordering: false,
    resolveInferenceProviders: () => ['gemini', 'groq', 'huggingface'],
    getGroqKeyPoolWithAvailability: () => ({ available: ['gsk_1'], cooling: [] }),
    getHfKeyPoolWithAvailability: () => ({ available: ['hfsk_1'], cooling: [] }),
    getGeminiKeyPoolWithAvailability: () => ({ available: ['gm_1'], cooling: [] }),
    resolveGeminiChatModels: () => ['gm-model'],
    groqChatCompletion: async () => { called.push('groq'); throw Object.assign(new Error('groq unavailable'), { status: 503 }); },
    huggingfaceChatCompletion: async () => { called.push('huggingface'); throw Object.assign(new Error('hf unavailable'), { status: 503 }); },
    geminiChatCompletion: async () => { called.push('gemini'); return { text: 'gemini reply' }; },
    sendAiReplyGuaranteed: async () => ({ sent: true }),
  }));

  await handleAiChat({
    id: 'msg-routed',
    content: 'hello there',
    author: { id: 'u1', tag: 'user#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.ok(called.includes('groq'));
  assert.equal(called.includes('gemini'), false);
});

test('Groq inference request uses randomized key when randomizeGroqKeys is true', async () => {
  const usedKeys = [];
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      groqApiKeys: ['key_alpha', 'key_beta'],
    },
    randomizeGroqKeys: true,
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['groq'],
    getGroqKeyPoolWithAvailability: () => ({ available: ['key_alpha', 'key_beta'], cooling: [] }),
    groqChatCompletion: async ({ apiKey }) => {
      usedKeys.push(apiKey);
      return { text: 'ok' };
    },
  }));

  // Run multiple requests with random distribution
  for (let i = 0; i < 20; i += 1) {
    await handleAiChat({
      id: `msg-rnd-${i}`,
      content: 'hello',
      author: { id: 'u1', tag: 'user#0001' },
      channel: { id: 'c1', isTextBased: () => true },
      guild: null,
      attachments: { size: 0 },
      stickers: { size: 0 },
    }, {});
  }

  // Across 20 runs, both keys should be selected at least once
  assert.equal(usedKeys.includes('key_alpha'), true);
  assert.equal(usedKeys.includes('key_beta'), true);
});

test('Groq inference preserves guild BYOK key first when randomizing', async () => {
  const attempts = [];
  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    config: {
      groqApiKeys: ['bot_key_1', 'bot_key_2'],
    },
    getGuildByokKey: (guildId) => (guildId === 'guild-byok-1' ? { provider: 'groq', apiKey: 'gsk_custom_byok' } : null),
    randomizeGroqKeys: true,
    hasMediaAttachment: () => false,
    resolveInferenceProviders: () => ['groq'],
    getGroqKeyPoolWithAvailability: (keys) => ({ available: keys, cooling: [] }),
    groqChatCompletion: async ({ apiKey }) => {
      attempts.push(apiKey);
      return { text: 'ok' };
    },
  }));

  await handleAiChat({
    id: 'msg-byok-1',
    content: 'test byok',
    author: { id: 'u1', tag: 'user#0001' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'guild-byok-1' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(attempts[0], 'gsk_custom_byok');
});

test('reply chain messages are formatted with author tags and included in user payload as Chat context', async () => {
  let capturedUserContent = '';
  const replyHops = [
    {
      id: 'parent-1',
      author: { id: 'bot1', tag: 'Goose#9289', bot: true },
      content: 'apple is delicious',
      attachments: { size: 0 },
      stickers: { size: 0 },
      embeds: [],
    },
    {
      id: 'parent-2',
      author: { id: 'u1', tag: 'Alice#1234', bot: false },
      content: 'my favorite fruit is apple',
      attachments: { size: 0 },
      stickers: { size: 0 },
      embeds: [],
    },
  ];

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    hasMediaAttachment: () => false,
    fetchReplyChain: async () => replyHops,
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return { text: 'reply ok' };
    },
  }));

  await handleAiChat({
    id: 'msg-reply-1',
    content: 'what was my favorite fruit again?',
    author: { id: 'u1', tag: 'Alice#1234' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Test Guild' },
    reference: { messageId: 'parent-1' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {
    repliedToMessageId: 'parent-1',
  });

  assert.ok(capturedUserContent.includes('Chat context'));
  assert.ok(capturedUserContent.includes('Alice#1234: my favorite fruit is apple'));
  assert.ok(capturedUserContent.includes('Goose#9289: apple is delicious'));
  assert.ok(capturedUserContent.includes('New message from Alice#1234'));
});

test('short replies with reply references fetch reply chain and do not skip context', async () => {
  let replyChainFetched = false;
  let capturedUserContent = '';

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    hasMediaAttachment: () => false,
    fetchReplyChain: async () => {
      replyChainFetched = true;
      return [
        {
          id: 'parent-1',
          author: { id: 'bot1', tag: 'Goose#9289', bot: true },
          content: 'I like apples',
          attachments: { size: 0 },
          stickers: { size: 0 },
          embeds: [],
        },
      ];
    },
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return { text: 'ok' };
    },
  }));

  // Short message (<= 60 chars) but has reference.messageId
  await handleAiChat({
    id: 'msg-short-reply',
    content: 'why?',
    author: { id: 'u1', tag: 'Alice#1234' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Test Guild' },
    reference: { messageId: 'parent-1' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {});

  assert.equal(replyChainFetched, true);
  assert.ok(capturedUserContent.includes('Chat context'));
  assert.ok(capturedUserContent.includes('Goose#9289: I like apples'));
});

test('tracker-handled reply without initial context.repliedText backfills from replyChain[0]', async () => {
  let capturedUserContent = '';

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    hasMediaAttachment: () => false,
    fetchReplyChain: async () => [
      {
        id: 'tracked-bot-msg',
        author: { id: 'bot1', tag: 'Goose#9289', bot: true },
        content: 'I said Paris',
        attachments: { size: 0 },
        stickers: { size: 0 },
        embeds: [],
      },
    ],
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return { text: 'ok' };
    },
  }));

  // Trigger from tracker has repliedToMessageId but empty repliedText
  await handleAiChat({
    id: 'msg-tracker-reply',
    content: 'are you sure?',
    author: { id: 'u1', tag: 'Alice#1234' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Test Guild' },
    reference: { messageId: 'tracked-bot-msg' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {
    repliedToMessageId: 'tracked-bot-msg',
    replySource: 'tracker',
  });

  assert.ok(capturedUserContent.includes('replied-to user: Goose#9289'));
  assert.ok(capturedUserContent.includes('Goose#9289: I said Paris'));
});

test('DM replies prioritize reply chain over ambient channel messages', async () => {
  let capturedUserContent = '';

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    hasMediaAttachment: () => false,
    fetchReplyChain: async () => [
      {
        id: 'dm-parent-1',
        author: { id: 'bot1', tag: 'Goose#9289', bot: true },
        content: 'secret code is 42',
        attachments: { size: 0 },
        stickers: { size: 0 },
        embeds: [],
      },
    ],
    fetchRecentChannelMessages: async () => [
      { id: 'ambient-1', author: { tag: 'other' }, content: 'ambient noise' },
    ],
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return { text: 'ok' };
    },
  }));

  await handleAiChat({
    id: 'msg-dm-reply',
    content: 'repeat the code',
    author: { id: 'u1', tag: 'Alice#1234' },
    channel: { id: 'c1', isTextBased: () => true, isDMBased: () => true },
    guild: null,
    reference: { messageId: 'dm-parent-1' },
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {
    repliedToMessageId: 'dm-parent-1',
    isRandomTrigger: false,
    triggerReason: 'reply',
  });

  assert.ok(capturedUserContent.includes('Chat context'));
  assert.ok(capturedUserContent.includes('Goose#9289: secret code is 42'));
  assert.ok(!capturedUserContent.includes('ambient noise'));
});

test('message without reference property uses context.repliedToMessageId to fetch reply chain', async () => {
  let targetPassed = null;
  let capturedUserContent = '';

  const handleAiChat = createAiChatHandler(buildMediaHandlerDeps({
    hasMediaAttachment: () => false,
    fetchReplyChain: async (targetMsg) => {
      targetPassed = targetMsg;
      return [
        {
          id: 'synth-parent',
          author: { id: 'bot1', tag: 'Goose#9289', bot: true },
          content: 'I know everything',
          attachments: { size: 0 },
          stickers: { size: 0 },
          embeds: [],
        },
      ];
    },
    groqChatCompletion: async ({ messages }) => {
      const userMsg = messages.find((m) => m.role === 'user');
      capturedUserContent = String(userMsg?.content || '');
      return { text: 'ok' };
    },
  }));

  // No reference on message, but context has repliedToMessageId
  await handleAiChat({
    id: 'msg-synth',
    content: 'really?',
    author: { id: 'u1', tag: 'Alice#1234' },
    channel: { id: 'c1', isTextBased: () => true },
    guild: { id: 'g1', name: 'Test Guild' },
    reference: null,
    attachments: { size: 0 },
    stickers: { size: 0 },
  }, {
    repliedToMessageId: 'synth-parent',
  });

  assert.ok(targetPassed);
  assert.equal(targetPassed.reference?.messageId, 'synth-parent');
  assert.ok(capturedUserContent.includes('Chat context'));
  assert.ok(capturedUserContent.includes('Goose#9289: I know everything'));
});
