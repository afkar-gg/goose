const test = require('node:test');
const assert = require('node:assert/strict');

const { createInferenceProviderSubsystem } = require('../src/services/inferenceProviderSubsystem');

function buildSubsystem(overrides = {}) {
  const config = overrides.config || {};
  let saveCalls = 0;
  const saveConfig = () => {
    saveCalls += 1;
  };

  const subsystem = createInferenceProviderSubsystem({
    config,
    saveConfig,
    client: {},
    GROQ_RATE_LIMIT_FALLBACK_MS: 30_000,
    resolveGroqRetryAfterMs: (err) => Number(err?.retryAfterMs) || 0,
    parseRetryAfterMsFromText: () => 0,
    maskApiKey: (key) => String(key || ''),
    notifyCreatorLowCredits: async () => false,
    groqRestrictedCreatorNotified: new Set(),
    ...overrides,
  });

  return { subsystem, config, getSaveCalls: () => saveCalls };
}

test('resolveInferenceProviders falls back to default order', () => {
  const { subsystem } = buildSubsystem({
    config: { aiInferenceProviders: ['groq'] },
  });

  const providers = subsystem.resolveInferenceProviders();
  assert.deepEqual(providers, ['groq', 'huggingface', 'gemini']);
});

test('resolveInferenceProviders preserves huggingface-first when only one provider is configured', () => {
  const { subsystem } = buildSubsystem({
    config: { aiInferenceProviders: ['huggingface'] },
  });

  const providers = subsystem.resolveInferenceProviders();
  assert.deepEqual(providers, ['huggingface', 'groq', 'gemini']);
});

test('applyPrimeProviders updates config and persists', () => {
  const { subsystem, config, getSaveCalls } = buildSubsystem({
    config: { aiInferenceProviders: ['huggingface', 'groq'] },
  });

  const result = subsystem.applyPrimeProviders(['huggingface', 'groq']);

  assert.deepEqual(result, { providers: ['huggingface', 'groq'] });
  assert.deepEqual(config.aiInferenceProviders, ['huggingface', 'groq']);
  assert.equal(getSaveCalls(), 1);
});

test('applyPrimeProviders accepts shorthand and auto-adds fallback provider', () => {
  const { subsystem, config, getSaveCalls } = buildSubsystem({
    config: { aiInferenceProviders: ['groq', 'huggingface'] },
  });

  const result = subsystem.applyPrimeProviders('huggingface');

  assert.deepEqual(result, { providers: ['huggingface', 'groq', 'gemini'] });
  assert.deepEqual(config.aiInferenceProviders, ['huggingface', 'groq', 'gemini']);
  assert.equal(getSaveCalls(), 1);
});

test('Groq key queue additions notify provider recovery', async () => {
  const notified = [];
  const removed = [];
  const { subsystem, config, getSaveCalls } = buildSubsystem({
    config: { groqApiKeys: [] },
    peekGroqKeysBatch: async () => ([{ id: 'item-1', key: 'gsk_abcdefghijklmnop' }]),
    removeGroqKeyById: async (id) => {
      removed.push(id);
    },
    onProviderKeyAdded: async ({ provider }) => {
      notified.push(provider);
    },
  });

  await subsystem.pollGroqKeyQueue({ reason: 'test' });

  assert.deepEqual(config.groqApiKeys, ['gsk_abcdefghijklmnop']);
  assert.deepEqual(removed, ['item-1']);
  assert.deepEqual(notified, ['groq']);
  assert.equal(getSaveCalls(), 1);
});

test('HF key queue additions notify provider recovery', async () => {
  const notified = [];
  const removed = [];
  const { subsystem, config, getSaveCalls } = buildSubsystem({
    config: { hfApiKeys: [] },
    peekHfKeysBatch: async () => ([{ id: 'item-1', key: 'hf_abcdefghijklmnop' }]),
    removeHfKeyById: async (id) => {
      removed.push(id);
    },
    onProviderKeyAdded: async ({ provider }) => {
      notified.push(provider);
    },
  });

  await subsystem.pollHfKeyQueue({ reason: 'test' });

  assert.deepEqual(config.hfApiKeys, ['hf_abcdefghijklmnop']);
  assert.deepEqual(removed, ['item-1']);
  assert.deepEqual(notified, ['huggingface']);
  assert.equal(getSaveCalls(), 1);
});

test('fallback HF env key cooldown is persisted and blocks key until expiry', () => {
  const { subsystem, config } = buildSubsystem({
    config: { hfApiKeys: [], hfKeyUsage: {} },
  });

  subsystem.markHfKeyRateLimited('hf_env_only_key', { retryAfterMs: 4_000 });
  const stats = subsystem.readHfUsageStats('hf_env_only_key');

  assert.equal(stats.lastRetryAfterMs >= 4_000, true);
  assert.equal(stats.blockedUntilAt > Date.now(), true);
  assert.equal(typeof config.hfKeyUsage.hf_env_only_key, 'object');

  const coolingPool = subsystem.getHfKeyPoolWithAvailability(['hf_env_only_key']);
  assert.deepEqual(coolingPool.available, []);
  assert.equal(coolingPool.cooling.length, 1);

  const { subsystem: restartedSubsystem } = buildSubsystem({ config });
  config.hfKeyUsage.hf_env_only_key.blockedUntilAt = Date.now() - 1;
  const readyPool = restartedSubsystem.getHfKeyPoolWithAvailability(['hf_env_only_key']);
  assert.deepEqual(readyPool.available, ['hf_env_only_key']);
});

test('groq usage records are initialized with normalized counters', () => {
  const { subsystem, config } = buildSubsystem({
    config: { groqKeyUsage: {} },
  });

  subsystem.ensureGroqUsageRecord('gsk_example');
  const stats = subsystem.readGroqUsageStats('gsk_example');

  assert.equal(typeof config.groqKeyUsage.gsk_example, 'object');
  assert.equal(stats.total, 0);
  assert.equal(stats.success, 0);
  assert.equal(stats.failed, 0);
});

test('fallback Groq env key cooldown is persisted and blocks key until expiry', () => {
  const { subsystem, config } = buildSubsystem({
    config: { groqApiKeys: [], groqKeyUsage: {} },
  });

  subsystem.markGroqKeyRateLimited('gsk_env_only_key', { retryAfterMs: 5_000 });
  const stats = subsystem.readGroqUsageStats('gsk_env_only_key');

  assert.equal(stats.lastRetryAfterMs >= 5_000, true);
  assert.equal(stats.blockedUntilAt > Date.now(), true);
  assert.equal(typeof config.groqKeyUsage.gsk_env_only_key, 'object');

  const coolingPool = subsystem.getGroqKeyPoolWithAvailability(['gsk_env_only_key']);
  assert.deepEqual(coolingPool.available, []);
  assert.equal(coolingPool.cooling.length, 1);

  const { subsystem: restartedSubsystem } = buildSubsystem({ config });
  config.groqKeyUsage.gsk_env_only_key.blockedUntilAt = Date.now() - 1;
  const readyPool = restartedSubsystem.getGroqKeyPoolWithAvailability(['gsk_env_only_key']);
  assert.deepEqual(readyPool.available, ['gsk_env_only_key']);
});

test('fallback HF env key cooldown is persisted and blocks key until expiry', () => {
  const { subsystem, config } = buildSubsystem({
    config: { hfApiKeys: [], hfKeyUsage: {} },
  });

  subsystem.markHfKeyRateLimited('hf_env_only_key', { retryAfterMs: 4_000 });
  const stats = subsystem.readHfUsageStats('hf_env_only_key');

  assert.equal(stats.lastRetryAfterMs >= 4_000, true);
  assert.equal(stats.blockedUntilAt > Date.now(), true);
  assert.equal(typeof config.hfKeyUsage.hf_env_only_key, 'object');

  const coolingPool = subsystem.getHfKeyPoolWithAvailability(['hf_env_only_key']);
  assert.deepEqual(coolingPool.available, []);
  assert.equal(coolingPool.cooling.length, 1);

  const { subsystem: restartedSubsystem } = buildSubsystem({ config });
  config.hfKeyUsage.hf_env_only_key.blockedUntilAt = Date.now() - 1;
  const readyPool = restartedSubsystem.getHfKeyPoolWithAvailability(['hf_env_only_key']);
  assert.deepEqual(readyPool.available, ['hf_env_only_key']);
});

test('resolveGroqOcrModels prefers configured OCR model over runtime vision model', () => {
  const { subsystem } = buildSubsystem({
    config: {
      groqOcrModels: ['qwen/qwen2.5-vl-72b-instruct'],
    },
    RUNTIME_GROQ_VISION_MODEL: 'meta-llama/llama-4-scout-17b-16e-instruct',
  });

  const models = subsystem.resolveGroqOcrModels();
  assert.deepEqual(models, ['qwen/qwen2.5-vl-72b-instruct']);
});

test('resolveHfOcrModels prefers configured OCR model over runtime vision model', () => {
  const { subsystem } = buildSubsystem({
    config: {
      hfOcrModels: ['Qwen/Qwen2.5-VL-72B-Instruct'],
    },
    RUNTIME_HUGGINGFACE_VISION_MODEL: 'meta-llama/Llama-3.2-11B-Vision-Instruct',
  });

  const models = subsystem.resolveHfOcrModels();
  assert.deepEqual(models, ['Qwen/Qwen2.5-VL-72B-Instruct']);
});

test('resolveHfChatModels prefers saved command selection over runtime default', () => {
  const { subsystem } = buildSubsystem({
    config: {
      hfChatModels: ['moonshotai/Kimi-K2.6'],
    },
    RUNTIME_HUGGINGFACE_CHAT_MODEL: 'moonshotai/Kimi-K2.5',
  });

  const models = subsystem.resolveHfChatModels();
  assert.deepEqual(models, ['moonshotai/Kimi-K2.6']);
});

test('resolveHfChatModels preserves provider suffix and normalizes suffix case', () => {
  const { subsystem } = buildSubsystem({
    config: {
      hfChatModels: ['moonshotai/Kimi-K2.6:DeepInfra'],
    },
  });

  const models = subsystem.resolveHfChatModels();
  assert.deepEqual(models, ['moonshotai/Kimi-K2.6:deepinfra']);
});

test('resolveHfChatModels uses runtime default when no saved selection exists', () => {
  const { subsystem } = buildSubsystem({
    config: {
      hfChatModel: '',
      hfChatModels: [],
    },
    RUNTIME_HUGGINGFACE_CHAT_MODEL: 'moonshotai/Kimi-K2.5',
  });

  const models = subsystem.resolveHfChatModels();
  assert.deepEqual(models, ['moonshotai/Kimi-K2.5']);
});

test('hf rate-limit alert DM is sent once per cooldown window', async () => {
  const alerts = [];
  const { subsystem, config } = buildSubsystem({
    config: { hfApiKeys: ['hf_live_key'], hfKeyUsage: {} },
    client: { id: 'client-1' },
    maskApiKey: () => 'hf_****',
    notifyCreatorLowCredits: async (_client, payload) => {
      alerts.push(payload);
      return true;
    },
  });

  subsystem.markHfKeyRateLimited('hf_live_key', { retryAfterMs: 4_000 }, { guild: { id: 'guild-1' } });
  subsystem.markHfKeyRateLimited('hf_live_key', { retryAfterMs: 4_000 }, { guild: { id: 'guild-1' } });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]?.guild?.id, 'guild-1');
  assert.equal(alerts[0]?.keyMasked, 'hf_****');

  config.hfKeyUsage.hf_live_key.blockedUntilAt = Date.now() - 1;
  subsystem.clearHfKeyRateLimitIfExpired('hf_live_key');
  subsystem.markHfKeyRateLimited('hf_live_key', { retryAfterMs: 4_000 }, { guild: { id: 'guild-2' } });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(alerts.length, 2);
  assert.equal(alerts[1]?.guild?.id, 'guild-2');
});

test('buildApiListPagePayload constructs components and pagination buttons without errors', () => {
  const { subsystem } = buildSubsystem();
  const payload = subsystem.buildApiListPagePayload({
    entries: [
      { key: 'key1', status: 'ready', usage: 10, totalUsage: 50 },
      { key: 'key2', status: 'rate-limited', usage: 5, totalUsage: 20 },
      { key: 'key3', status: 'ready', usage: 1, totalUsage: 10 },
      { key: 'key4', status: 'ready', usage: 0, totalUsage: 0 },
      { key: 'key5', status: 'ready', usage: 0, totalUsage: 0 },
      { key: 'key6', status: 'ready', usage: 0, totalUsage: 0 },
      { key: 'key7', status: 'ready', usage: 0, totalUsage: 0 },
      { key: 'key8', status: 'ready', usage: 0, totalUsage: 0 },
      { key: 'key9', status: 'ready', usage: 0, totalUsage: 0 },
      { key: 'key10', status: 'ready', usage: 0, totalUsage: 0 },
      { key: 'key11', status: 'ready', usage: 0, totalUsage: 0 },
    ],
    page: 1,
    panelId: 'test-panel',
    providerLabel: 'Groq',
    providerOptions: [
      { label: 'Groq (Ready)', provider: 'groq', status: 'ready', description: 'Groq ready' },
    ],
    selectedProvider: 'groq',
    selectedStatus: 'ready',
    selectedSort: 'default',
  });

  assert.ok(payload.embeds);
  assert.ok(Array.isArray(payload.components));
  assert.ok(payload.components.length > 0);
});

test('fetchAvailableHfModels does not throw when REQUIRED_HF_CHAT_MODELS is not injected', async () => {
  const { subsystem } = buildSubsystem({
    config: {
      hfModelCache: { fetchedAt: Date.now(), models: ['cached/model-a'] },
    },
    HF_MODEL_CACHE_TTL_MS: 10 * 60 * 1000,
    RUNTIME_HUGGINGFACE_CHAT_MODEL: 'owner/active-model:preferred',
  });

  const result = await subsystem.fetchAvailableHfModels();

  assert.equal(result.source, 'cache');
  assert.ok(result.models.includes('cached/model-a'));
});

test('active runtime hf model is always listed even when the cache omits it', async () => {
  const { subsystem } = buildSubsystem({
    config: {
      hfModelCache: { fetchedAt: Date.now(), models: ['cached/model-a'] },
    },
    HF_MODEL_CACHE_TTL_MS: 10 * 60 * 1000,
    RUNTIME_HUGGINGFACE_CHAT_MODEL: 'owner/active-model:preferred',
  });

  const result = await subsystem.fetchAvailableHfModels();

  assert.ok(
    result.models.includes('owner/active-model:preferred'),
    'the model the bot actually uses must appear in the lister',
  );
});

test('an explicit REQUIRED_HF_CHAT_MODELS list takes precedence over the active runtime model', async () => {
  const { subsystem } = buildSubsystem({
    config: {
      hfModelCache: { fetchedAt: Date.now(), models: ['cached/model-a'] },
    },
    HF_MODEL_CACHE_TTL_MS: 10 * 60 * 1000,
    RUNTIME_HUGGINGFACE_CHAT_MODEL: 'owner/active-model:preferred',
    REQUIRED_HF_CHAT_MODELS: ['owner/required-model:hf'],
  });

  const result = await subsystem.fetchAvailableHfModels();

  assert.ok(result.models.includes('owner/required-model:hf'));
  assert.ok(!result.models.includes('owner/active-model:preferred'));
});

test('hf model list never contains undefined entries when nothing is configured', async () => {
  const { subsystem } = buildSubsystem({
    config: { hfModelCache: { fetchedAt: Date.now(), models: ['cached/model-a'] } },
    HF_MODEL_CACHE_TTL_MS: 10 * 60 * 1000,
  });

  const result = await subsystem.fetchAvailableHfModels();

  assert.ok(result.models.every((m) => typeof m === 'string' && m.length > 0));
});
