const { groqChatCompletion: defaultGroqChatCompletion } = require('./groqService');
const { huggingfaceChatCompletion: defaultHfChatCompletion } = require('./huggingfaceService');
const { geminiChatCompletion: defaultGeminiChatCompletion, DEFAULT_GEMINI_MODEL } = require('./geminiChatService');
const { getGuildByokKey } = require('./configService');
const { shuffleArray } = require('../utils/array');

function createAiInferenceHelper(deps = {}) {
  const {
    randomizeGroqKeys = true,
    randomFn = Math.random,
    groqChatCompletion = defaultGroqChatCompletion,
    huggingfaceChatCompletion = defaultHfChatCompletion,
    geminiChatCompletion = defaultGeminiChatCompletion,
    config = {},
    GROQ_API_KEY,
    HUGGINGFACE_API_KEY,
    GEMINI_API_KEY = require('./runtimeConfig').GEMINI_API_KEY,
    getGroqKeyPoolWithAvailability,
    getHfKeyPoolWithAvailability,
    getGeminiKeyPoolWithAvailability,
    peekGroqKeysBatch,
    peekHfKeysBatch,
    resolveGroqChatModels,
    resolveHfChatModels,
    resolveGeminiChatModels,
    resolveInferenceProviders,
    RUNTIME_GROQ_CHAT_MODEL = 'llama-3.3-70b-versatile',
    RUNTIME_HUGGINGFACE_CHAT_MODEL = 'Qwen/Qwen2.5-72B-Instruct',
    RUNTIME_GEMINI_CHAT_MODEL = DEFAULT_GEMINI_MODEL,
  } = deps;

  function getModelsForProvider(provider) {
    if (provider === 'groq') {
      if (typeof resolveGroqChatModels === 'function') {
        const models = resolveGroqChatModels();
        if (Array.isArray(models) && models.length > 0) return models;
      }
      if (Array.isArray(config.groqChatModels) && config.groqChatModels.length > 0) {
        return config.groqChatModels.filter(Boolean);
      }
      if (config.groqChatModel) return [config.groqChatModel];
      return [RUNTIME_GROQ_CHAT_MODEL || 'llama-3.3-70b-versatile'];
    }

    if (provider === 'gemini') {
      if (typeof resolveGeminiChatModels === 'function') {
        const models = resolveGeminiChatModels();
        if (Array.isArray(models) && models.length > 0) return models;
      }
      if (Array.isArray(config.geminiChatModels) && config.geminiChatModels.length > 0) {
        return config.geminiChatModels.filter(Boolean);
      }
      if (config.geminiChatModel) return [config.geminiChatModel];
      return [RUNTIME_GEMINI_CHAT_MODEL || DEFAULT_GEMINI_MODEL];
    }

    if (provider === 'huggingface') {
      if (typeof resolveHfChatModels === 'function') {
        const models = resolveHfChatModels();
        if (Array.isArray(models) && models.length > 0) return models;
      }
      if (Array.isArray(config.hfChatModels) && config.hfChatModels.length > 0) {
        return config.hfChatModels.filter(Boolean);
      }
      if (config.hfChatModel) return [config.hfChatModel];
      return [RUNTIME_HUGGINGFACE_CHAT_MODEL || 'Qwen/Qwen2.5-72B-Instruct'];
    }

    return [];
  }

  function poolFnFor(provider) {
    if (provider === 'groq') return getGroqKeyPoolWithAvailability;
    if (provider === 'gemini') return getGeminiKeyPoolWithAvailability;
    return getHfKeyPoolWithAvailability;
  }

  async function hasReadyProviderKey(provider) {
    const keys = await resolveProviderKeys(provider);
    const getPoolFn = poolFnFor(provider);
    if (keys.length === 0 || typeof getPoolFn !== 'function') return keys.length > 0;
    try {
      return (getPoolFn(keys)?.available || []).length > 0;
    } catch {
      return true;
    }
  }

  async function resolveProviderKeys(provider) {
    const rawKeys = [];

    // 1. Check managed keys stored in config (same way chatbot does)
    const managedConfigKeys = provider === 'groq'
      ? (Array.isArray(config.groqApiKeys) ? config.groqApiKeys : [])
      : provider === 'gemini'
        ? (Array.isArray(config.geminiApiKeys) ? config.geminiApiKeys : [])
        : (Array.isArray(config.hfApiKeys) ? config.hfApiKeys : []);

    for (const k of managedConfigKeys) {
      const keyStr = String(k || '').trim();
      if (keyStr && !rawKeys.includes(keyStr)) {
        rawKeys.push(keyStr);
      }
    }

    // 2. Check static config or environment keys
    const staticKey = provider === 'groq'
      ? (process.env.GROQ_API_KEY || GROQ_API_KEY || config.GROQ_API_KEY)
      : provider === 'gemini'
        ? (GEMINI_API_KEY || config.GEMINI_API_KEY)
        : (process.env.HUGGINGFACE_API_KEY || HUGGINGFACE_API_KEY || config.HUGGINGFACE_API_KEY);

    if (staticKey && !rawKeys.includes(String(staticKey).trim())) {
      rawKeys.push(String(staticKey).trim());
    }

    // 3. Check rotating queue batch (extracting item.key if object)
    const peekFn = provider === 'groq'
      ? peekGroqKeysBatch
      : provider === 'huggingface'
        ? peekHfKeysBatch
        : null;

    if (typeof peekFn === 'function') {
      try {
        const fetched = await peekFn(100);
        if (Array.isArray(fetched)) {
          for (const item of fetched) {
            const keyStr = String(item?.key || item || '').trim();
            if (keyStr && !rawKeys.includes(keyStr)) {
              rawKeys.push(keyStr);
            }
          }
        }
      } catch (err) {
        // Ignored
      }
    }

    // 4. Filter through availability function to prioritize non-rate-limited keys
    const getPoolFn = poolFnFor(provider);

    if (typeof getPoolFn === 'function') {
      try {
        const pool = getPoolFn(rawKeys);
        if (Array.isArray(pool?.available) && pool.available.length > 0) {
          return pool.available;
        }
        if (Array.isArray(pool?.readyKeys) && pool.readyKeys.length > 0) {
          return pool.readyKeys.map((item) => item?.key || item).filter(Boolean);
        }
      } catch (err) {
        // Ignored
      }
    }

    return rawKeys;
  }

  async function callAiInference({
    messages = [],
    temperature = 0.3,
    fallbackTemperature = null,
    preferredProvider = null,
    secondaryProvider = null,
    providerOrder: customProviderOrder = null,
    maxTokens = 800,
    guildId = null,
    tools = null,
  }) {
    const toolOptions = Array.isArray(tools) && tools.length > 0 ? { tools } : {};
    // 1. Check custom guild BYOK key if available
    if (guildId) {
      const byok = getGuildByokKey(guildId);
      if (byok && byok.apiKey) {
        try {
          const byokTemp = preferredProvider && byok.provider !== preferredProvider && fallbackTemperature !== null
            ? fallbackTemperature
            : temperature;
          if (byok.provider === 'gemini') {
            const models = getModelsForProvider('gemini');
            return await geminiChatCompletion({
              apiKey: byok.apiKey,
              messages,
              model: models[0] || DEFAULT_GEMINI_MODEL,
              temperature: byokTemp,
              maxTokens,
              ...toolOptions,
            });
          }
          if (byok.provider === 'groq') {
            const models = getModelsForProvider('groq');
            return await groqChatCompletion({
              apiKey: byok.apiKey,
              messages,
              model: models[0] || 'llama-3.3-70b-versatile',
              temperature: byokTemp,
              maxTokens,
              ...toolOptions,
            });
          }
          if (byok.provider === 'huggingface') {
            const models = getModelsForProvider('huggingface');
            return await huggingfaceChatCompletion({
              apiKey: byok.apiKey,
              messages,
              model: models[0] || 'Qwen/Qwen2.5-72B-Instruct',
              temperature: byokTemp,
              maxTokens,
              ...toolOptions,
            });
          }
        } catch (err) {
          console.warn(`[callAiInference] Guild BYOK (${byok.provider}) failed, falling back to default keys:`, err?.message || err);
        }
      }
    }

    // Determine provider order
    const defaultProviderOrder = typeof resolveInferenceProviders === 'function'
      ? resolveInferenceProviders()
      : (Array.isArray(config.aiInferenceProviders) && config.aiInferenceProviders.length > 0
        ? config.aiInferenceProviders
        : ['groq', 'huggingface', 'gemini']);

    let providerOrder = Array.isArray(customProviderOrder) && customProviderOrder.length > 0
      ? customProviderOrder
      : [...defaultProviderOrder];

    if (preferredProvider) {
      const picked = [preferredProvider, secondaryProvider]
        .map((p) => String(p || '').toLowerCase())
        .filter((p, i, arr) => p && arr.indexOf(p) === i);
      const readyPicked = [];
      for (const provider of picked) {
        if (await hasReadyProviderKey(provider)) readyPicked.push(provider);
      }
      providerOrder = readyPicked.length > 0
        ? readyPicked
        : [...picked, ...providerOrder.filter((p) => !picked.includes(String(p).toLowerCase()))];
    }

    const MAX_FAILURES_PER_PROVIDER = 3;
    const creditCooldownUntil = new Map();
    const CREDIT_COOLDOWN_MS = 10 * 60 * 1000;
    const isCreditsExhausted = (err) => err?.status === 402
      || /depleted|pre-?paid credits|quota exceeded|402/.test(String(err?.message || ''));

    for (const provider of providerOrder) {
      const cooldownUntil = creditCooldownUntil.get(provider) || 0;
      if (Date.now() < cooldownUntil) continue;
      creditCooldownUntil.delete(provider);
      let keys = await resolveProviderKeys(provider);
      const models = getModelsForProvider(provider);

      if (keys.length === 0 || models.length === 0) continue;

      if (provider === 'groq' && randomizeGroqKeys) {
        keys = shuffleArray(keys, randomFn);
      }

      const effectiveTemperature = preferredProvider && String(provider).toLowerCase() !== String(preferredProvider).toLowerCase() && fallbackTemperature !== null
        ? fallbackTemperature
        : temperature;

      let providerFailureCount = 0;
      for (const key of keys) {
        if (providerFailureCount >= MAX_FAILURES_PER_PROVIDER) break;
        for (const model of models) {
          if (providerFailureCount >= MAX_FAILURES_PER_PROVIDER) break;
          try {
            if (provider === 'gemini') {
              return await geminiChatCompletion({
                apiKey: key,
                messages,
                model,
                temperature: effectiveTemperature,
                maxTokens,
                ...toolOptions,
              });
            }
            if (provider === 'groq') {
              return await groqChatCompletion({
                apiKey: key,
                messages,
                model,
                temperature: effectiveTemperature,
                maxTokens,
                ...toolOptions,
              });
            }
            if (provider === 'huggingface') {
              return await huggingfaceChatCompletion({
                apiKey: key,
                messages,
                model,
                temperature: effectiveTemperature,
                maxTokens,
                ...toolOptions,
              });
            }
          } catch (err) {
            providerFailureCount += 1;
            if (isCreditsExhausted(err)) {
              creditCooldownUntil.set(provider, Date.now() + CREDIT_COOLDOWN_MS);
              console.warn(`[callAiInference] ${provider} reports exhausted credits, skipping it for ${CREDIT_COOLDOWN_MS / 60000} minutes`);
              break;
            }
            console.warn(`[callAiInference] ${provider} (${model}) failed, trying next: ${err?.message || err}`);
          }
        }
      }
    }

    throw new Error('No working AI provider key available for completion.');
  }

  return {
    callAiInference,
    resolveProviderKeys,
  };
}

module.exports = {
  createAiInferenceHelper,
};
