const { normalizeInferenceProviderOrder: normalizeInferenceProviderOrderBase } = require('../utils/providerOrder');

let ActionRowBuilder;
let ButtonBuilder;
let ButtonStyle;
let StringSelectMenuBuilder;

try {
  ({ ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js'));
} catch {
  ActionRowBuilder = class ActionRowBuilder {
    constructor() {
      this.components = [];
    }
    addComponents(...components) {
      this.components.push(...components);
      return this;
    }
  };

  ButtonBuilder = class ButtonBuilder {
    constructor() {
      this.data = {};
    }
    setCustomId(customId) {
      this.data.custom_id = customId;
      return this;
    }
    setLabel(label) {
      this.data.label = label;
      return this;
    }
    setStyle(style) {
      this.data.style = style;
      return this;
    }
    setDisabled(disabled) {
      this.data.disabled = !!disabled;
      return this;
    }
  };

  StringSelectMenuBuilder = class StringSelectMenuBuilder {
    constructor() {
      this.data = { options: [] };
    }
    setCustomId(customId) {
      this.data.custom_id = customId;
      return this;
    }
    setPlaceholder(placeholder) {
      this.data.placeholder = placeholder;
      return this;
    }
    addOptions(...options) {
      this.data.options.push(...options.flat());
      return this;
    }
  };

  ButtonStyle = {
    Primary: 1,
    Secondary: 2,
    Success: 3,
    Danger: 4,
    Link: 5,
  };
}

function createInferenceProviderSubsystem(deps = {}) {
  const {
    API_LIST_PAGE_SIZE = 10,
    ActionRowBuilder: ActionRowBuilderDep = ActionRowBuilder,
    ButtonBuilder: ButtonBuilderDep = ButtonBuilder,
    ButtonStyle: ButtonStyleDep = ButtonStyle,
    StringSelectMenuBuilder: StringSelectMenuBuilderDep = StringSelectMenuBuilder,
    DEFAULT_GROQ_MODEL,
    DEFAULT_HF_MODEL,
    DEFAULT_GROQ_VISION_MODEL,
    DEFAULT_HF_VISION_MODEL,
    GROQ_API_KEY,
    GROQ_MODEL_CACHE_TTL_MS,
    GROQ_RATE_LIMIT_FALLBACK_MS = 30_000,
    GEMINI_QUOTA_COOLDOWN_MS = 15 * 60 * 1000,
    HF_MODEL_CACHE_TTL_MS,
    HUGGINGFACE_API_KEY,
    REQUIRED_HF_CHAT_MODELS = [],
    RUNTIME_GROQ_CHAT_MODEL,
    RUNTIME_HUGGINGFACE_CHAT_MODEL,
    RUNTIME_GROQ_VISION_MODEL,
    RUNTIME_HUGGINGFACE_VISION_MODEL,
    client,
    config,
    groqDepletedCounts = new Map(),
    groqDepletedCreatorNotified = new Set(),
    groqRestrictedCreatorNotified = new Set(),
    isGroqOrganizationRestrictedError,
    isGroqRateLimitError,
    isGroqServiceUnavailableError,
    listGroqModels,
    listHuggingFaceModels,
    maskApiKey,
    notifyCreatorLowCredits,
    parseRetryAfterMsFromText,
    peekGroqKey,
    peekGroqKeysBatch,
    peekHfKey,
    peekHfKeysBatch,
    removeGroqKeyById,
    removeHfKeyById,
    resolveGroqRetryAfterMs,
    saveConfig,
    onProviderKeyAdded,
  } = deps;

  let groqUsageSaveTimer = null;
  let groqUsageDirty = false;
  const groqUnmanagedRateLimit = new Map();
  let hfUsageSaveTimer = null;
  let hfUsageDirty = false;
  const hfUnmanagedRateLimit = new Map();
  let geminiUsageSaveTimer = null;
  let geminiUsageDirty = false;
  const geminiUnmanagedRateLimit = new Map();
  const DEFAULT_GEMINI_MODEL = deps.DEFAULT_GEMINI_MODEL || require('./geminiChatService').DEFAULT_GEMINI_MODEL;
  const GEMINI_API_KEY = require('./runtimeConfig').GEMINI_API_KEY;
  const SUPPORTED_INFERENCE_PROVIDERS = ['groq', 'huggingface', 'gemini'];
  const GROQ_RESTRICTED_COOLDOWN_MS = 60 * 60 * 1000;
  let groqProviderRestrictedUntilAt = Number(config?.groqProviderRestrictedUntilAt || 0);

  function normalizeInferenceProviderOrder(input) {
    return normalizeInferenceProviderOrderBase(input, SUPPORTED_INFERENCE_PROVIDERS);
  }
  const groqRateLimitedCreatorNotifiedUntil = new Map();
  const hfRateLimitedCreatorNotifiedUntil = new Map();
  const geminiRateLimitedCreatorNotifiedUntil = new Map();

  function ensureGroqUsageStore() {
    if (!config.groqKeyUsage || typeof config.groqKeyUsage !== 'object' || Array.isArray(config.groqKeyUsage)) {
      config.groqKeyUsage = {};
    }
    return config.groqKeyUsage;
  }

  function normalizeUsageCount(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function readGroqUsageStats(keyRaw = '') {
    const key = String(keyRaw || '').trim();
    const raw = ensureGroqUsageStore()?.[key];

    return {
      total: normalizeUsageCount(raw?.total),
      success: normalizeUsageCount(raw?.success),
      failed: normalizeUsageCount(raw?.failed),
      chat: normalizeUsageCount(raw?.chat),
      imageCaption: normalizeUsageCount(raw?.imageCaption),
      imageOcr: normalizeUsageCount(raw?.imageOcr),
      lastUsedAt: normalizeUsageCount(raw?.lastUsedAt),
      lastSuccessAt: normalizeUsageCount(raw?.lastSuccessAt),
      lastFailureAt: normalizeUsageCount(raw?.lastFailureAt),
      lastError: String(raw?.lastError || '').trim(),
      blockedUntilAt: normalizeUsageCount(raw?.blockedUntilAt),
      last429At: normalizeUsageCount(raw?.last429At),
      lastRetryAfterMs: normalizeUsageCount(raw?.lastRetryAfterMs),
    };
  }

  function ensureGroqUsageRecord(keyRaw = '') {
    const key = String(keyRaw || '').trim();
    if (!key) return null;

    const store = ensureGroqUsageStore();
    const current = readGroqUsageStats(key);
    store[key] = current;
    return store[key];
  }

  async function pollGroqKeyQueue({ reason = 'interval' } = {}) {
    try {
      let items = await peekGroqKeysBatch(100);
      if (!Array.isArray(items) || items.length === 0) {
        const single = await peekGroqKey();
        items = single ? [single] : [];
      }
      if (items.length === 0) return;

      let changed = false;
      let addedAny = false;
      for (const item of items) {
        if (!item?.id) continue;
        const key = String(item.key || '').trim();
        if (!/^gsk_[a-zA-Z0-9_-]{16,}$/.test(key)) {
          console.error(`[groq-queue] invalid key received (${reason})`);
          await removeGroqKeyById(item.id);
          continue;
        }

        const keys = Array.isArray(config.groqApiKeys) ? config.groqApiKeys : [];
        if (!keys.includes(key)) {
          keys.push(key);
          config.groqApiKeys = keys;
          ensureGroqUsageRecord(key);
          groqRestrictedCreatorNotified.delete(key);
          changed = true;
          addedAny = true;
          console.log(`[groq-queue] added groq key ${maskApiKey(key)} (total ${keys.length})`);
        } else {
          console.log(`[groq-queue] key already present ${maskApiKey(key)}; clearing queue item`);
        }

        await removeGroqKeyById(item.id);
      }

      if (changed) {
        saveConfig(config);
      }
      if (addedAny && typeof onProviderKeyAdded === 'function') {
        await onProviderKeyAdded({ provider: 'groq' });
      }
    } catch (err) {
      console.error('[groq-queue] poll failed:', {
        error: err?.message || err,
        code: err?.code,
        status: err?.status,
        stack: err?.stack,
        debugInfo: err?.debugInfo,
      });

      if (err?.debugInfo) {
        console.error('[groq-queue] error details:', JSON.stringify(err.debugInfo, null, 2));

        const { url, responseStatus, responseBody } = err.debugInfo;
        if (url) console.error(`  - URL: ${url}`);
        if (responseStatus) console.error(`  - HTTP Status: ${responseStatus}`);
        if (responseBody) console.error(`  - Response: ${responseBody.slice(0, 300)}`);
      }

      if (err?.code === 'ECONNREFUSED') {
        console.error('[groq-queue] The API server refused connection. Make sure the server is running.');
      } else if (err?.code === 'ENOTFOUND') {
        console.error('[groq-queue] The API server hostname was not found. Check GROQ_KEY_QUEUE_BASE_URL config.');
      } else if (err?.name === 'AbortError' || err?.code === 'GROQ_KEY_QUEUE_TIMEOUT') {
        console.error('[groq-queue] The request timed out. Check server performance or increase LOADSTRING_API_TIMEOUT_MS.');
      }
    }
  }

  async function pollHfKeyQueue({ reason = 'interval' } = {}) {
    try {
      let items = await peekHfKeysBatch(100);
      if (!Array.isArray(items) || items.length === 0) {
        const single = await peekHfKey();
        items = single ? [single] : [];
      }
      if (items.length === 0) return;

      let changed = false;
      let addedAny = false;
      for (const item of items) {
        if (!item?.id) continue;
        const key = String(item.key || '').trim();
        if (!/^hf_[a-zA-Z0-9_-]{16,}$/.test(key)) {
          console.error(`[hf-queue] invalid key received (${reason})`);
          await removeHfKeyById(item.id);
          continue;
        }

        const keys = Array.isArray(config.hfApiKeys) ? config.hfApiKeys : [];
        if (!keys.includes(key)) {
          keys.push(key);
          config.hfApiKeys = keys;
          ensureHfUsageRecord(key);
          changed = true;
          addedAny = true;
          console.log(`[hf-queue] added hf key ${maskApiKey(key)} (total ${keys.length})`);
        } else {
          console.log(`[hf-queue] key already present ${maskApiKey(key)}; clearing queue item`);
        }

        await removeHfKeyById(item.id);
      }

      if (changed) {
        saveConfig(config);
      }
      if (addedAny && typeof onProviderKeyAdded === 'function') {
        await onProviderKeyAdded({ provider: 'huggingface' });
      }
    } catch (err) {
      console.error('[hf-queue] poll failed:', {
        error: err?.message || err,
        code: err?.code,
        status: err?.status,
        stack: err?.stack,
        debugInfo: err?.debugInfo,
      });
    }
  }

  function scheduleGroqUsageSave() {
    if (groqUsageSaveTimer) return;
    groqUsageSaveTimer = setTimeout(() => {
      groqUsageSaveTimer = null;
      if (!groqUsageDirty) return;
      groqUsageDirty = false;
      saveConfig(config);
    }, 1500);
    groqUsageSaveTimer.unref?.();
  }

  function dropGroqManagedKey(keyRaw = '') {
    const key = String(keyRaw || '').trim();
    if (!key) return { removed: false, remaining: 0 };
    const keys = Array.isArray(config.groqApiKeys) ? config.groqApiKeys : [];
    if (!keys.includes(key)) {
      return { removed: false, remaining: keys.length, masked: maskApiKey(key) };
    }

    config.groqApiKeys = keys.filter((k) => k !== key);
    const usageStore = ensureGroqUsageStore();
    delete usageStore[key];

    groqDepletedCounts.delete(key);
    groqDepletedCreatorNotified.delete(key);
    groqRestrictedCreatorNotified.delete(key);
    groqUnmanagedRateLimit.delete(key);
    groqRateLimitedCreatorNotifiedUntil.delete(key);
    saveConfig(config);

    return {
      removed: true,
      remaining: config.groqApiKeys.length,
      masked: maskApiKey(key),
    };
  }

  function dropHfManagedKey(keyRaw = '') {
    const key = String(keyRaw || '').trim();
    if (!key) return { removed: false, remaining: 0 };
    const keys = Array.isArray(config.hfApiKeys) ? config.hfApiKeys : [];
    if (!keys.includes(key)) {
      return { removed: false, remaining: keys.length, masked: maskApiKey(key) };
    }

    config.hfApiKeys = keys.filter((k) => k !== key);
    const usageStore = ensureHfUsageStore();
    delete usageStore[key];
    hfUnmanagedRateLimit.delete(key);
    hfRateLimitedCreatorNotifiedUntil.delete(key);
    saveConfig(config);
    return {
      removed: true,
      remaining: config.hfApiKeys.length,
      masked: maskApiKey(key),
    };
  }

  async function handleGroqRestrictedKey({ keyRaw = '', guild, context = 'ai-chat' } = {}) {
    const key = String(keyRaw || '').trim();
    const now = Date.now();
    groqProviderRestrictedUntilAt = Math.max(groqProviderRestrictedUntilAt, now + GROQ_RESTRICTED_COOLDOWN_MS);
    if (config) {
      config.groqProviderRestrictedUntilAt = groqProviderRestrictedUntilAt;
      saveConfig(config);
    }
    const masked = key ? maskApiKey(key) : '';
    const dropped = key ? dropGroqManagedKey(key) : { removed: false };
    if (dropped.removed) {
      console.error(`Removed restricted Groq key ${masked} (${context}); halted Groq provider inference for 1 hour`);
    } else {
      console.error(`Encountered restricted Groq key ${masked || 'unknown'} (${context}); halted Groq provider inference for 1 hour`);
    }
    if (key && groqRestrictedCreatorNotified.has(key)) return;
    const notified = await notifyCreatorLowCredits(client, {
      guild,
      keyMasked: masked,
      keyRaw: key,
      reason: 'restricted',
      provider: 'groq',
    });
    if (notified && key) {
      groqRestrictedCreatorNotified.add(key);
    } else {
      console.error(`Restricted-key DM alert not delivered for Groq key ${masked}; will retry.`);
    }
  }

  function markGroqInferenceUsage(keyRaw = '', { kind = 'chat', ok = true, error = '' } = {}) {
    const key = String(keyRaw || '').trim();
    if (!key) return;

    const record = ensureGroqUsageRecord(key);
    if (!record) return;

    const now = Date.now();
    record.total += 1;
    record.lastUsedAt = now;

    if (kind === 'chat') record.chat += 1;
    if (kind === 'imageCaption') record.imageCaption += 1;
    if (kind === 'imageOcr') record.imageOcr += 1;

    if (ok) {
      record.success += 1;
      record.lastSuccessAt = now;
      if (record.blockedUntilAt && record.blockedUntilAt <= now) {
        record.blockedUntilAt = 0;
        record.lastRetryAfterMs = 0;
      }
    } else {
      record.failed += 1;
      record.lastFailureAt = now;
      const errText = String(error || '').trim();
      if (errText) record.lastError = errText.slice(0, 220);
    }

    groqUsageDirty = true;
    scheduleGroqUsageSave();
  }

  function markGroqKeyRateLimited(keyRaw = '', err, { guild = null } = {}) {
    const key = String(keyRaw || '').trim();
    if (!key) return;
    const now = Date.now();
    const retryAfterMs = Math.max(resolveGroqRetryAfterMs(err), GROQ_RATE_LIMIT_FALLBACK_MS);
    const blockedUntilAt = now + retryAfterMs;
    const record = ensureGroqUsageRecord(key);
    if (!record) return;
    record.last429At = now;
    record.lastRetryAfterMs = retryAfterMs;
    record.blockedUntilAt = blockedUntilAt;
    groqUnmanagedRateLimit.set(key, { blockedUntilAt, retryAfterMs, last429At: now });
    groqUsageDirty = true;
    scheduleGroqUsageSave();

    const previousNotifiedUntil = Number(groqRateLimitedCreatorNotifiedUntil.get(key) || 0);
    if (blockedUntilAt > previousNotifiedUntil) {
      groqRateLimitedCreatorNotifiedUntil.set(key, blockedUntilAt);
    }
    if (previousNotifiedUntil > now) return;
    if (typeof notifyCreatorLowCredits !== 'function') return;

    const masked = maskApiKey(key);
    Promise.resolve(
      notifyCreatorLowCredits(client, {
        guild,
        keyMasked: masked,
        keyRaw: key,
        reason: 'rate_limited',
        provider: 'groq',
      })
    ).then((notified) => {
      if (!notified) {
        groqRateLimitedCreatorNotifiedUntil.delete(key);
      }
    }).catch((notifyErr) => {
      groqRateLimitedCreatorNotifiedUntil.delete(key);
      console.error(`Rate-limit DM alert failed for Groq key ${masked}:`, notifyErr?.message || notifyErr);
    });
  }

  function clearGroqKeyRateLimitIfExpired(keyRaw = '') {
    const key = String(keyRaw || '').trim();
    if (!key) return;
    const now = Date.now();
    const record = ensureGroqUsageRecord(key);
    if (record?.blockedUntilAt && record.blockedUntilAt <= now) {
      record.blockedUntilAt = 0;
      record.lastRetryAfterMs = 0;
      groqRateLimitedCreatorNotifiedUntil.delete(key);
      groqUsageDirty = true;
      scheduleGroqUsageSave();
    }
    const unmanaged = groqUnmanagedRateLimit.get(key);
    if (unmanaged?.blockedUntilAt && unmanaged.blockedUntilAt <= now) {
      groqUnmanagedRateLimit.delete(key);
      groqRateLimitedCreatorNotifiedUntil.delete(key);
    }
  }

  function isGroqKeyAvailableNow(keyRaw = '', now = Date.now()) {
    if (groqProviderRestrictedUntilAt > now) return false;
    const key = String(keyRaw || '').trim();
    if (!key) return false;
    const stats = readGroqUsageStats(key);
    if (stats.blockedUntilAt) return stats.blockedUntilAt <= now;
    const unmanaged = groqUnmanagedRateLimit.get(key);
    if (!unmanaged?.blockedUntilAt) return true;
    return unmanaged.blockedUntilAt <= now;
  }

  function getGroqKeyPoolWithAvailability(keys = []) {
    const now = Date.now();
    if (groqProviderRestrictedUntilAt > now) {
      const cooling = keys
        .map((k) => String(k || '').trim())
        .filter(Boolean)
        .map((k) => ({ key: k, blockedUntilAt: groqProviderRestrictedUntilAt }));
      return { available: [], cooling };
    }
    const available = [];
    const cooling = [];
    for (const key of keys) {
      const k = String(key || '').trim();
      if (!k) continue;
      clearGroqKeyRateLimitIfExpired(k);
      const statsBlockedUntilAt = Number(readGroqUsageStats(k).blockedUntilAt) || 0;
      const mapBlockedUntilAt = Number(groqUnmanagedRateLimit.get(k)?.blockedUntilAt) || 0;
      const blockedUntilAt = Math.max(statsBlockedUntilAt, mapBlockedUntilAt);
      if (!blockedUntilAt || isGroqKeyAvailableNow(k, now)) {
        available.push(k);
      } else {
        cooling.push({ key: k, blockedUntilAt });
      }
    }
    cooling.sort((a, b) => a.blockedUntilAt - b.blockedUntilAt);
    return { available, cooling };
  }

  function buildAllGroqKeysCoolingError(cooling = []) {
    const now = Date.now();
    const isRestricted = groqProviderRestrictedUntilAt > now;
    const first = Array.isArray(cooling) && cooling.length > 0 ? cooling[0] : null;
    const retryAfterMs = isRestricted
      ? Math.max(0, groqProviderRestrictedUntilAt - now)
      : (first ? Math.max(0, Number(first.blockedUntilAt || 0) - now) : GROQ_RATE_LIMIT_FALLBACK_MS);
    const err = new Error(
      isRestricted
        ? 'Groq provider inference is paused for 1 hour due to access restrictions'
        : 'All Groq keys are temporarily rate-limited'
    );
    err.code = isRestricted ? 'GROQ_PROVIDER_RESTRICTED' : 'GROQ_KEYS_RATE_LIMITED';
    err.status = isRestricted ? 403 : 429;
    err.retryAfterMs = retryAfterMs;
    err.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
    return err;
  }

  function formatUsageTimestamp(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return 'never';
    const unixSeconds = Math.floor(n / 1000);
    if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return 'never';
    return `<t:${unixSeconds}:R>`;
  }

  function formatAvailabilityTimestamp(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return '';
    const unixSeconds = Math.floor(n / 1000);
    if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return '';
    return `<t:${unixSeconds}:R>`;
  }

  function formatGroqKeyAvailability(stats = {}) {
    const now = Date.now();
    if (groqProviderRestrictedUntilAt > now) {
      const ts = formatAvailabilityTimestamp(groqProviderRestrictedUntilAt);
      return ts ? `provider restricted until ${ts}` : 'provider restricted';
    }
    const blockedUntilAt = Number(stats?.blockedUntilAt || 0);
    if (!blockedUntilAt) return 'ready';
    if (blockedUntilAt <= now) return 'ready';
    const ts = formatAvailabilityTimestamp(blockedUntilAt);
    return ts ? `rate-limited until ${ts}` : 'rate-limited';
  }


  function ensureHfUsageStore() {
    if (!config.hfKeyUsage || typeof config.hfKeyUsage !== 'object' || Array.isArray(config.hfKeyUsage)) {
      config.hfKeyUsage = {};
    }
    return config.hfKeyUsage;
  }

  function readHfUsageStats(keyRaw = '') {
    const key = String(keyRaw || '').trim();
    const raw = ensureHfUsageStore()?.[key];
    return {
      total: normalizeUsageCount(raw?.total),
      success: normalizeUsageCount(raw?.success),
      failed: normalizeUsageCount(raw?.failed),
      chat: normalizeUsageCount(raw?.chat),
      imageCaption: normalizeUsageCount(raw?.imageCaption),
      imageOcr: normalizeUsageCount(raw?.imageOcr),
      lastUsedAt: normalizeUsageCount(raw?.lastUsedAt),
      lastSuccessAt: normalizeUsageCount(raw?.lastSuccessAt),
      lastFailureAt: normalizeUsageCount(raw?.lastFailureAt),
      lastError: String(raw?.lastError || '').trim(),
      blockedUntilAt: normalizeUsageCount(raw?.blockedUntilAt),
      last429At: normalizeUsageCount(raw?.last429At),
      lastRetryAfterMs: normalizeUsageCount(raw?.lastRetryAfterMs),
    };
  }

  function ensureHfUsageRecord(keyRaw = '') {
    const key = String(keyRaw || '').trim();
    if (!key) return null;
    const store = ensureHfUsageStore();
    const current = readHfUsageStats(key);
    store[key] = current;
    return store[key];
  }

  function scheduleHfUsageSave() {
    if (hfUsageSaveTimer) return;
    hfUsageSaveTimer = setTimeout(() => {
      hfUsageSaveTimer = null;
      if (!hfUsageDirty) return;
      hfUsageDirty = false;
      saveConfig(config);
    }, 1500);
    hfUsageSaveTimer.unref?.();
  }

  function markHfInferenceUsage(keyRaw = '', { kind = 'chat', ok = true, error = '' } = {}) {
    const key = String(keyRaw || '').trim();
    if (!key) return;

    const record = ensureHfUsageRecord(key);
    if (!record) return;

    const now = Date.now();
    record.total += 1;
    record.lastUsedAt = now;
    if (kind === 'chat') record.chat += 1;
    if (kind === 'imageCaption') record.imageCaption += 1;
    if (kind === 'imageOcr') record.imageOcr += 1;

    if (ok) {
      record.success += 1;
      record.lastSuccessAt = now;
      if (record.blockedUntilAt && record.blockedUntilAt <= now) {
        record.blockedUntilAt = 0;
        record.lastRetryAfterMs = 0;
      }
    } else {
      record.failed += 1;
      record.lastFailureAt = now;
      const errText = String(error || '').trim();
      if (errText) record.lastError = errText.slice(0, 220);
    }

    hfUsageDirty = true;
    scheduleHfUsageSave();
  }

  function resolveRetryAfterMs(err) {
    const direct = Number(err?.retryAfterMs);
    if (Number.isFinite(direct) && direct > 0) return Math.floor(direct);
    return parseRetryAfterMsFromText(err?.body || err?.message || '');
  }

  function isHfDepletedError(err) {
    const text = `${String(err?.message || '')}\n${String(err?.body || '')}`.toLowerCase();
    return text.includes('depleted');
  }

  function markHfKeyRateLimited(keyRaw = '', err, { guild = null } = {}) {
    const key = String(keyRaw || '').trim();
    if (!key) return;
    const now = Date.now();
    const retryAfterMs = Math.max(resolveRetryAfterMs(err), GROQ_RATE_LIMIT_FALLBACK_MS);
    const blockedUntilAt = now + retryAfterMs;
    const record = ensureHfUsageRecord(key);
    if (!record) return;
    record.last429At = now;
    record.lastRetryAfterMs = retryAfterMs;
    record.blockedUntilAt = blockedUntilAt;
    hfUnmanagedRateLimit.set(key, { blockedUntilAt, retryAfterMs, last429At: now });
    hfUsageDirty = true;
    scheduleHfUsageSave();

    const previousNotifiedUntil = Number(hfRateLimitedCreatorNotifiedUntil.get(key) || 0);
    if (blockedUntilAt > previousNotifiedUntil) {
      hfRateLimitedCreatorNotifiedUntil.set(key, blockedUntilAt);
    }
    if (previousNotifiedUntil > now) return;
    if (typeof notifyCreatorLowCredits !== 'function') return;

    const masked = maskApiKey(key);
    Promise.resolve(
      notifyCreatorLowCredits(client, {
        guild,
        keyMasked: masked,
        keyRaw: key,
        reason: 'rate_limited',
        provider: 'huggingface',
      })
    ).then((notified) => {
      if (!notified) {
        hfRateLimitedCreatorNotifiedUntil.delete(key);
      }
    }).catch((notifyErr) => {
      hfRateLimitedCreatorNotifiedUntil.delete(key);
      console.error(`Rate-limit DM alert failed for HF key ${masked}:`, notifyErr?.message || notifyErr);
    });
  }

  function clearHfKeyRateLimitIfExpired(keyRaw = '') {
    const key = String(keyRaw || '').trim();
    if (!key) return;
    const now = Date.now();
    const record = ensureHfUsageRecord(key);
    if (record?.blockedUntilAt && record.blockedUntilAt <= now) {
      record.blockedUntilAt = 0;
      record.lastRetryAfterMs = 0;
      hfRateLimitedCreatorNotifiedUntil.delete(key);
      hfUsageDirty = true;
      scheduleHfUsageSave();
    }
    const unmanaged = hfUnmanagedRateLimit.get(key);
    if (unmanaged?.blockedUntilAt && unmanaged.blockedUntilAt <= now) {
      hfUnmanagedRateLimit.delete(key);
      hfRateLimitedCreatorNotifiedUntil.delete(key);
    }
  }

  function isHfKeyAvailableNow(keyRaw = '', now = Date.now()) {
    const key = String(keyRaw || '').trim();
    if (!key) return false;
    const stats = readHfUsageStats(key);
    if (stats.blockedUntilAt) return stats.blockedUntilAt <= now;
    const unmanaged = hfUnmanagedRateLimit.get(key);
    if (!unmanaged?.blockedUntilAt) return true;
    return unmanaged.blockedUntilAt <= now;
  }

  function getHfKeyPoolWithAvailability(keys = []) {
    const now = Date.now();
    const available = [];
    const cooling = [];
    for (const key of keys) {
      const k = String(key || '').trim();
      if (!k) continue;
      clearHfKeyRateLimitIfExpired(k);
      const statsBlockedUntilAt = Number(readHfUsageStats(k).blockedUntilAt) || 0;
      const mapBlockedUntilAt = Number(hfUnmanagedRateLimit.get(k)?.blockedUntilAt) || 0;
      const blockedUntilAt = Math.max(statsBlockedUntilAt, mapBlockedUntilAt);
      if (!blockedUntilAt || isHfKeyAvailableNow(k, now)) {
        available.push(k);
      } else {
        cooling.push({ key: k, blockedUntilAt });
      }
    }
    cooling.sort((a, b) => a.blockedUntilAt - b.blockedUntilAt);
    return { available, cooling };
  }

  function buildAllHfKeysCoolingError(cooling = []) {
    const first = Array.isArray(cooling) && cooling.length > 0 ? cooling[0] : null;
    const retryAfterMs = first
      ? Math.max(0, Number(first.blockedUntilAt || 0) - Date.now())
      : GROQ_RATE_LIMIT_FALLBACK_MS;
    const err = new Error('All Hugging Face keys are temporarily rate-limited');
    err.code = 'HF_KEYS_RATE_LIMITED';
    err.status = 429;
    err.retryAfterMs = retryAfterMs;
    err.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
    return err;
  }

  function formatHfKeyAvailability(stats = {}) {
    const blockedUntilAt = Number(stats?.blockedUntilAt || 0);
    if (!blockedUntilAt) return 'ready';
    if (blockedUntilAt <= Date.now()) return 'ready';
    const ts = formatAvailabilityTimestamp(blockedUntilAt);
    return ts ? `rate-limited until ${ts}` : 'rate-limited';
  }

  function buildApiListPanelComponents({
    panelId,
    page,
    totalPages,
    providerOptions = null,
    selectedProvider = '',
    selectedStatus = 'ready',
    selectedSort = 'default',
  }) {
    const rows = [];

    if (StringSelectMenuBuilderDep && Array.isArray(providerOptions) && providerOptions.length > 0) {
      rows.push(
        new ActionRowBuilderDep().addComponents(
          new StringSelectMenuBuilderDep()
            .setCustomId(`apilistselect:${panelId}`)
            .setPlaceholder('Choose provider/status')
            .addOptions(providerOptions.map((option) => ({
              label: option.label,
              value: `${option.provider}:${option.status}`,
              description: option.description,
              default: option.provider === selectedProvider && option.status === selectedStatus,
            })))
        )
      );
      rows.push(
        new ActionRowBuilderDep().addComponents(
          new StringSelectMenuBuilderDep()
            .setCustomId(`apilistsort:${panelId}`)
            .setPlaceholder('Sort by...')
            .addOptions([
              { label: 'Original Order', value: 'default', description: 'Default sorting', default: selectedSort === 'default' },
              { label: 'Inference Usage (High to Low)', value: 'usage_desc', description: 'Sort by most usage', default: selectedSort === 'usage_desc' },
              { label: 'Inference Usage (Low to High)', value: 'usage_asc', description: 'Sort by least usage', default: selectedSort === 'usage_asc' },
              { label: 'Recently Used First', value: 'last_used_desc', description: 'Sort by most recently used', default: selectedSort === 'last_used_desc' },
              { label: 'Least Recently Used First', value: 'last_used_asc', description: 'Sort by least recently used', default: selectedSort === 'last_used_asc' }
            ])
        )
      );
    }

    if (totalPages <= 1) return rows;

    const prevPage = page > 1 ? page - 1 : 1;
    const nextPage = page < totalPages ? page + 1 : totalPages;

    rows.push(
      new ActionRowBuilderDep().addComponents(
        new ButtonBuilderDep()
          .setCustomId(`apilist:${panelId}:${prevPage}`)
          .setLabel('Prev')
          .setStyle(ButtonStyleDep?.Secondary || 2)
          .setDisabled(page <= 1),
        new ButtonBuilderDep()
          .setCustomId(`apilist:${panelId}:${nextPage}`)
          .setLabel('Next')
          .setStyle(ButtonStyleDep?.Secondary || 2)
          .setDisabled(page >= totalPages)
      )
    );
    return rows;
  }

  function buildApiListPagePayload({
    entries = [],
    page = 1,
    panelId,
    providerLabel = 'Groq',
    providerOptions = null,
    selectedProvider = '',
    selectedStatus = 'ready',
    selectedSort = 'default',
  }) {
    const total = entries.length;
    const totalPages = Math.max(1, Math.ceil(total / API_LIST_PAGE_SIZE));
    const safePage = Math.min(Math.max(Number(page) || 1, 1), totalPages);
    const start = (safePage - 1) * API_LIST_PAGE_SIZE;
    const pageEntries = entries.slice(start, start + API_LIST_PAGE_SIZE);

    const fields = pageEntries.map((entry, idx) => {
      const stats = entry?.stats || {
        total: Number(entry?.totalUsage ?? entry?.usage) || 0,
        success: Number(entry?.success) || 0,
        failed: Number(entry?.failed) || 0,
        chat: Number(entry?.chat) || 0,
        imageCaption: Number(entry?.imageCaption) || 0,
        imageOcr: Number(entry?.imageOcr) || 0,
      };
      const isRateLimited = selectedStatus === 'rl' || Number(entry?.blockedUntilAt || 0) > Date.now();
      const value = [
        `**Inference:** ${stats.total} (ok ${stats.success} | fail ${stats.failed})`,
        `**Chat:** ${stats.chat} | **Img Caption:** ${stats.imageCaption} | **Img OCR:** ${stats.imageOcr}`,
      ];
      if (isRateLimited) {
        value.push(`**Last Used:** ${entry?.lastUsed || 'never'}`);
        value.push(`**Availability:** ${entry?.availability || 'rate-limited'}`);
      }
      return {
        name: `${start + idx + 1}. **${entry?.masked || entry?.key || 'key'}**`,
        value: value.join('\n'),
        inline: false,
      };
    });

    return {
      embeds: [
        {
          color: 0x5865f2,
          title: `${providerLabel} API Keys - Inference Usage`,
          fields: fields.length
            ? fields
            : [{ name: 'No entries', value: 'No keys to display on this page.', inline: false }],
          footer: {
            text: `Page ${safePage}/${totalPages} | Total keys: ${total}`,
          },
          timestamp: new Date().toISOString(),
        },
      ],
      components: buildApiListPanelComponents({
        panelId,
        page: safePage,
        totalPages,
        providerOptions,
        selectedProvider,
        selectedStatus,
        selectedSort,
      }),
    };
  }

  function buildModelListPagePayload({
    entries = [],
    page = 1,
    panelId,
    providerLabel = 'Groq',
    source = 'none',
    stale = false,
    currentModels = [],
    setCommandHint = '',
    setCommandHintLabel = 'Select by number',
    emptyHint = 'No model list available yet.',
    deprecatedExcluded = false,
  }) {
    const total = entries.length;
    const totalPages = Math.max(1, Math.ceil(total / API_LIST_PAGE_SIZE));
    const safePage = Math.min(Math.max(Number(page) || 1, 1), totalPages);
    const start = (safePage - 1) * API_LIST_PAGE_SIZE;
    const pageEntries = entries.slice(start, start + API_LIST_PAGE_SIZE);
    const currentSet = new Set(
      (Array.isArray(currentModels) ? currentModels : [])
        .map((m) => String(m || '').trim().toLowerCase())
        .filter(Boolean)
    );

    const fields = pageEntries.map((entry, idx) => {
      const model = String(entry || '').trim();
      const isCurrent = currentSet.has(model.toLowerCase());
      return {
        name: `${start + idx + 1}. **${model}**`,
        value: isCurrent ? '**Current selection:** yes' : '**Current selection:** no',
        inline: false,
      };
    });

    const staleLabel = stale ? ' (stale)' : '';
    const sourceLabel = `Source: ${source}${staleLabel}`;
    const scopeLabel = deprecatedExcluded ? 'Deprecated models are excluded.' : '';

    return {
      embeds: [
        {
          color: 0x5865f2,
          title: `${providerLabel} Models`,
          description: [
            '----------------------------------------',
            sourceLabel,
            scopeLabel,
            setCommandHint ? `${setCommandHintLabel}: \`${setCommandHint}\`` : '',
            '----------------------------------------',
          ]
            .filter(Boolean)
            .join('\n'),
          fields: fields.length
            ? fields
            : [{ name: 'No entries', value: emptyHint, inline: false }],
          footer: {
            text: `Page ${safePage}/${totalPages} | Total models: ${total}`,
          },
          timestamp: new Date().toISOString(),
        },
      ],
      components: buildApiListPanelComponents({
        panelId,
        page: safePage,
        totalPages,
      }),
    };
  }

  function getGroqKeyPool() {
    const managed = Array.isArray(config.groqApiKeys) ? config.groqApiKeys.filter(Boolean) : [];
    const pool = managed.length > 0 ? managed : [GROQ_API_KEY];
    return pool.filter(Boolean);
  }

  function normalizeGroqModelId(value) {
    return String(value || '').trim();
  }


  function normalizeHfModelId(value) {
    const raw = String(value || '').trim();
    const match = raw.match(/^([^:\s]+):([A-Za-z0-9][A-Za-z0-9._-]*)$/);
    if (!match) return raw;
    return `${match[1]}:${match[2].toLowerCase()}`;
  }

  function readModelCache(cacheKey, normalize) {
    const cache = config[cacheKey] && typeof config[cacheKey] === 'object'
      ? config[cacheKey]
      : { fetchedAt: 0, models: [] };
    const fetchedAt = Number(cache.fetchedAt);
    const models = Array.isArray(cache.models)
      ? cache.models.map((m) => normalize(m)).filter(Boolean)
      : [];
    return {
      fetchedAt: Number.isFinite(fetchedAt) ? fetchedAt : 0,
      models,
    };
  }

  function writeModelCache(cacheKey, models = [], normalize) {
    const normalized = [...new Set(models.map((m) => normalize(m)).filter(Boolean))];
    config[cacheKey] = {
      fetchedAt: Date.now(),
      models: normalized,
    };
    saveConfig(config);
    return normalized;
  }

  function isLikelyGroqOcrCapableModel(modelId = '') {
    const model = String(modelId || '').toLowerCase();
    if (!model) return false;
    return /(vision|llama-4|gemma-3|qwen2\.5-vl|pixtral|llava)/i.test(model);
  }

  async function fetchAvailableGroqModelsFromApi({ forceRefresh = false, ocrOnly = false } = {}) {
    const cacheKey = ocrOnly ? 'groqOcrModelCache' : 'groqModelCache';
    const cache = readModelCache(cacheKey, normalizeGroqModelId);
    const isCacheFresh = Date.now() - cache.fetchedAt <= GROQ_MODEL_CACHE_TTL_MS;
    if (!forceRefresh && isCacheFresh && cache.models.length > 0) {
      return { models: cache.models, source: 'cache', stale: false };
    }

    const keyPool = getGroqKeyPool();
    const { available, cooling } = getGroqKeyPoolWithAvailability(keyPool);
    const keys = available;
    let lastErr = null;
    if (keys.length === 0 && cooling.length > 0) {
      lastErr = buildAllGroqKeysCoolingError(cooling);
    }
    for (const key of keys) {
      try {
        const models = await listGroqModels({ apiKey: key, includeDeprecated: false });
        clearGroqKeyRateLimitIfExpired(key);
        const ids = [...new Set(models.map((m) => normalizeGroqModelId(m.id)).filter(Boolean))];
        const selectedIds = ocrOnly
          ? ids.filter((id) => isLikelyGroqOcrCapableModel(id))
          : ids;
        const stored = writeModelCache(cacheKey, selectedIds, normalizeGroqModelId);
        return { models: stored, source: 'api', stale: false };
      } catch (e) {
        if (isGroqRateLimitError(e)) {
          markGroqKeyRateLimited(key, e);
        } else if (isGroqOrganizationRestrictedError(e) || isGroqServiceUnavailableError(e)) {
          await handleGroqRestrictedKey({ keyRaw: key, context: ocrOnly ? 'lsgqocrmodel' : 'lsgqmodel' });
        }
        lastErr = e;
      }
    }

    if (cache.models.length > 0) {
      return { models: cache.models, source: 'cache', stale: true, error: lastErr };
    }

    return { models: [], source: 'none', stale: true, error: lastErr };
  }

  async function fetchAvailableGroqModels({ forceRefresh = false } = {}) {
    return fetchAvailableGroqModelsFromApi({ forceRefresh, ocrOnly: false });
  }

  async function fetchAvailableGroqOcrModels({ forceRefresh = false } = {}) {
    return fetchAvailableGroqModelsFromApi({ forceRefresh, ocrOnly: true });
  }

  function resolveGroqChatModels() {
    if (Array.isArray(config.groqChatModels) && config.groqChatModels.length > 0) {
      return config.groqChatModels.map((m) => normalizeGroqModelId(m)).filter(Boolean);
    }
    const legacyModel = normalizeGroqModelId(config.groqChatModel);
    if (legacyModel) {
      return [legacyModel];
    }
    const runtimeModel = normalizeGroqModelId(RUNTIME_GROQ_CHAT_MODEL);
    if (runtimeModel) {
      return [runtimeModel];
    }
    const defaultModel = normalizeGroqModelId(DEFAULT_GROQ_MODEL);
    return defaultModel ? [defaultModel] : ['llama-3.3-70b-versatile'];
  }

  function resolveGroqOcrModels() {
    if (Array.isArray(config.groqOcrModels) && config.groqOcrModels.length > 0) {
      return config.groqOcrModels.map((m) => normalizeGroqModelId(m)).filter(Boolean);
    }
    const configuredLegacyModel = normalizeGroqModelId(config.groqOcrModel);
    if (configuredLegacyModel) {
      return [configuredLegacyModel];
    }
    const runtimeModel = normalizeGroqModelId(RUNTIME_GROQ_VISION_MODEL);
    if (runtimeModel) {
      return [runtimeModel];
    }
    const legacyModel = normalizeGroqModelId(DEFAULT_GROQ_VISION_MODEL || DEFAULT_GROQ_MODEL);
    return legacyModel ? [legacyModel] : [DEFAULT_GROQ_MODEL];
  }


  function getHfKeyPool() {
    const managed = Array.isArray(config.hfApiKeys) ? config.hfApiKeys.filter(Boolean) : [];
    const pool = managed.length > 0 ? managed : [HUGGINGFACE_API_KEY];
    return pool.filter(Boolean);
  }

  function mergeRequiredHfChatModels(models = []) {
    const required = Array.isArray(REQUIRED_HF_CHAT_MODELS) && REQUIRED_HF_CHAT_MODELS.length > 0
      ? REQUIRED_HF_CHAT_MODELS
      : resolveHfChatModels();
    const normalizedRequired = required.map((m) => normalizeHfModelId(m)).filter(Boolean);
    const normalizedModels = (Array.isArray(models) ? models : []).map((m) => normalizeHfModelId(m)).filter(Boolean);
    return [...new Set([...normalizedRequired, ...normalizedModels])];
  }

  function readCachedHfModels() {
    const { fetchedAt, models: cachedModels } = readModelCache('hfModelCache', normalizeHfModelId);
    const models = mergeRequiredHfChatModels(cachedModels);
    return {
      fetchedAt,
      models,
    };
  }

  function writeCachedHfModels(models = []) {
    const normalized = mergeRequiredHfChatModels(models);
    config.hfModelCache = {
      fetchedAt: Date.now(),
      models: normalized,
    };
    saveConfig(config);
    return normalized;
  }

  function readCachedHfOcrModels() {
    return readModelCache('hfOcrModelCache', normalizeHfModelId);
  }

  function writeCachedHfOcrModels(models = []) {
    return writeModelCache('hfOcrModelCache', models, normalizeHfModelId);
  }

  async function fetchAvailableHfModels({ forceRefresh = false } = {}) {
    const cache = readCachedHfModels();
    const isCacheFresh = Date.now() - cache.fetchedAt <= HF_MODEL_CACHE_TTL_MS;
    if (!forceRefresh && isCacheFresh && cache.models.length > 0) {
      return { models: cache.models, source: 'cache', stale: false };
    }

    const keyPool = getHfKeyPool();
    const { available, cooling } = getHfKeyPoolWithAvailability(keyPool);
    let lastErr = null;
    if (available.length === 0 && cooling.length > 0) {
      lastErr = buildAllHfKeysCoolingError(cooling);
    }
    for (const key of available) {
      try {
        const models = await listHuggingFaceModels({ apiKey: key, limit: 80, pipelineTag: 'text-generation' });
        clearHfKeyRateLimitIfExpired(key);
        const ids = [...new Set(models.map((m) => normalizeHfModelId(m)).filter(Boolean))];
        const stored = writeCachedHfModels(ids);
        return { models: stored, source: 'api', stale: false };
      } catch (e) {
        if (isHfDepletedError(e)) {
          markHfKeyRateLimited(key, e);
        }
        lastErr = e;
      }
    }

    if (cache.models.length > 0) {
      return { models: cache.models, source: 'cache', stale: true, error: lastErr };
    }
    return { models: [], source: 'none', stale: true, error: lastErr };
  }

  async function fetchAvailableHfOcrModels({ forceRefresh = false } = {}) {
    const cache = readCachedHfOcrModels();
    const isCacheFresh = Date.now() - cache.fetchedAt <= HF_MODEL_CACHE_TTL_MS;
    if (!forceRefresh && isCacheFresh && cache.models.length > 0) {
      return { models: cache.models, source: 'cache', stale: false };
    }

    const keyPool = getHfKeyPool();
    const { available, cooling } = getHfKeyPoolWithAvailability(keyPool);
    let lastErr = null;
    if (available.length === 0 && cooling.length > 0) {
      lastErr = buildAllHfKeysCoolingError(cooling);
    }

    for (const key of available) {
      for (const pipelineTag of ['image-text-to-text', 'image-to-text']) {
        try {
          const models = await listHuggingFaceModels({ apiKey: key, limit: 80, pipelineTag });
          clearHfKeyRateLimitIfExpired(key);
          const ids = [...new Set(models.map((m) => normalizeHfModelId(m)).filter(Boolean))];
          if (ids.length === 0) continue;
          const stored = writeCachedHfOcrModels(ids);
          return { models: stored, source: `api:${pipelineTag}`, stale: false };
        } catch (e) {
          if (isHfDepletedError(e)) {
            markHfKeyRateLimited(key, e);
            lastErr = e;
            break;
          }
          lastErr = e;
        }
      }
    }

    if (cache.models.length > 0) {
      return { models: cache.models, source: 'cache', stale: true, error: lastErr };
    }
    return { models: [], source: 'none', stale: true, error: lastErr };
  }

  function resolveHfChatModels() {
    if (Array.isArray(config.hfChatModels) && config.hfChatModels.length > 0) {
      return config.hfChatModels.map((m) => normalizeHfModelId(m)).filter(Boolean);
    }
    const legacyModel = normalizeHfModelId(config.hfChatModel);
    if (legacyModel) {
      return [legacyModel];
    }
    const runtimeModel = RUNTIME_HUGGINGFACE_CHAT_MODEL;
    if (runtimeModel) {
      return [normalizeHfModelId(runtimeModel)].filter(Boolean);
    }
    const defaultModel = normalizeHfModelId(DEFAULT_HF_MODEL);
    return defaultModel ? [defaultModel] : [DEFAULT_HF_MODEL];
  }

  function resolveHfOcrModels() {
    if (Array.isArray(config.hfOcrModels) && config.hfOcrModels.length > 0) {
      return config.hfOcrModels.map((m) => normalizeHfModelId(m)).filter(Boolean);
    }
    const configuredLegacyModel = normalizeHfModelId(config.hfOcrModel);
    if (configuredLegacyModel) {
      return [configuredLegacyModel];
    }
    const runtimeModel = normalizeHfModelId(RUNTIME_HUGGINGFACE_VISION_MODEL);
    if (runtimeModel) {
      return [runtimeModel];
    }
    const legacyModel = normalizeHfModelId(DEFAULT_HF_VISION_MODEL || DEFAULT_HF_MODEL);
    if (legacyModel) {
      return [legacyModel];
    }
    return legacyModel ? [legacyModel] : [DEFAULT_HF_MODEL];
  }

  function resolveInferenceProviders() {
    return normalizeInferenceProviderOrder(config.aiInferenceProviders);
  }

function applyGroqProvider(modelId) {
  const model = normalizeGroqModelId(modelId);
  if (!model) return null;
  config.groqChatModel = model;
  // Also update groqChatModels array for consistency
  config.groqChatModels = [model];
  saveConfig(config);
  return { model };
}

function applyGroqProviders(modelIds) {
  const models = (Array.isArray(modelIds) ? modelIds : [modelIds])
    .map((m) => normalizeGroqModelId(m))
    .filter(Boolean);
  if (models.length === 0) return null;
  // Set primary model for legacy compatibility
  config.groqChatModel = models[0];
  config.groqChatModels = models;
  saveConfig(config);
  return { models };
}

function applyGroqOcrProviders(modelIds) {
  const models = (Array.isArray(modelIds) ? modelIds : [modelIds])
    .map((m) => normalizeGroqModelId(m))
    .filter(Boolean);
  if (models.length === 0) return null;
  config.groqOcrModel = models[0];
  config.groqOcrModels = models;
  saveConfig(config);
  return { models };
}

function applyHfProviders(modelIds) {
  const models = (Array.isArray(modelIds) ? modelIds : [modelIds])
    .map((m) => normalizeHfModelId(m))
    .filter(Boolean);
  if (models.length === 0) return null;
  config.hfChatModel = models[0];
  config.hfChatModels = models;
  saveConfig(config);
  return { models };
}

function applyHfOcrProviders(modelIds) {
  const models = (Array.isArray(modelIds) ? modelIds : [modelIds])
    .map((m) => normalizeHfModelId(m))
    .filter(Boolean);
  if (models.length === 0) return null;
  config.hfOcrModel = models[0];
  config.hfOcrModels = models;
  saveConfig(config);
  return { models };
}

function ensureGeminiUsageStore() {
  if (!config.geminiKeyUsage || typeof config.geminiKeyUsage !== 'object' || Array.isArray(config.geminiKeyUsage)) {
    config.geminiKeyUsage = {};
  }
  return config.geminiKeyUsage;
}

function readGeminiUsageStats(keyRaw = '') {
  const key = String(keyRaw || '').trim();
  const raw = ensureGeminiUsageStore()?.[key];
  return {
    total: normalizeUsageCount(raw?.total),
    success: normalizeUsageCount(raw?.success),
    failed: normalizeUsageCount(raw?.failed),
    chat: normalizeUsageCount(raw?.chat),
    imageCaption: normalizeUsageCount(raw?.imageCaption),
    imageOcr: normalizeUsageCount(raw?.imageOcr),
    lastUsedAt: normalizeUsageCount(raw?.lastUsedAt),
    lastSuccessAt: normalizeUsageCount(raw?.lastSuccessAt),
    lastFailureAt: normalizeUsageCount(raw?.lastFailureAt),
    lastError: String(raw?.lastError || '').trim(),
    blockedUntilAt: normalizeUsageCount(raw?.blockedUntilAt),
    last429At: normalizeUsageCount(raw?.last429At),
    lastRetryAfterMs: normalizeUsageCount(raw?.lastRetryAfterMs),
  };
}

function ensureGeminiUsageRecord(keyRaw = '') {
  const key = String(keyRaw || '').trim();
  if (!key) return null;
  const store = ensureGeminiUsageStore();
  const current = readGeminiUsageStats(key);
  store[key] = current;
  return store[key];
}

function scheduleGeminiUsageSave() {
  if (geminiUsageSaveTimer) return;
  geminiUsageSaveTimer = setTimeout(() => {
    geminiUsageSaveTimer = null;
    if (!geminiUsageDirty) return;
    geminiUsageDirty = false;
    saveConfig(config);
  }, 1500);
  geminiUsageSaveTimer.unref?.();
}

function dropGeminiManagedKey(keyRaw = '') {
  const key = String(keyRaw || '').trim();
  if (!key) return { removed: false, remaining: 0 };
  const keys = Array.isArray(config.geminiApiKeys) ? config.geminiApiKeys : [];
  if (!keys.includes(key)) {
    return { removed: false, remaining: keys.length, masked: maskApiKey(key) };
  }
  config.geminiApiKeys = keys.filter((k) => k !== key);
  const usageStore = ensureGeminiUsageStore();
  delete usageStore[key];
  geminiUnmanagedRateLimit.delete(key);
  geminiRateLimitedCreatorNotifiedUntil.delete(key);
  saveConfig(config);
  return {
    removed: true,
    remaining: config.geminiApiKeys.length,
    masked: maskApiKey(key),
  };
}

function markGeminiInferenceUsage(keyRaw = '', { kind = 'chat', ok = true, error = '' } = {}) {
  const key = String(keyRaw || '').trim();
  if (!key) return;
  const record = ensureGeminiUsageRecord(key);
  if (!record) return;

  const now = Date.now();
  record.total += 1;
  record.lastUsedAt = now;
  if (kind === 'chat') record.chat += 1;

  if (ok) {
    record.success += 1;
    record.lastSuccessAt = now;
    if (record.blockedUntilAt && record.blockedUntilAt <= now) {
      record.blockedUntilAt = 0;
      record.lastRetryAfterMs = 0;
    }
  } else {
    record.failed += 1;
    record.lastFailureAt = now;
    const errText = String(error || '').trim();
    if (errText) record.lastError = errText.slice(0, 220);
  }

  geminiUsageDirty = true;
  scheduleGeminiUsageSave();
}

function markGeminiKeyRateLimited(keyRaw = '', err, { guild = null } = {}) {
  const key = String(keyRaw || '').trim();
  if (!key) return;
  const now = Date.now();
  const errorText = `${String(err?.body || '')} ${String(err?.message || '')}`;
  const isDailyQuotaExhausted =
    String(err?.status) === '429' &&
    /quota|RESOURCE_EXHAUSTED|insufficient_quota|billing|payment/i.test(errorText);
  const retryAfterMs = isDailyQuotaExhausted
    ? GEMINI_QUOTA_COOLDOWN_MS
    : Math.max(resolveRetryAfterMs(err), GROQ_RATE_LIMIT_FALLBACK_MS);
  const blockedUntilAt = now + retryAfterMs;
  const record = ensureGeminiUsageRecord(key);
  if (!record) return;
  record.last429At = now;
  record.lastRetryAfterMs = retryAfterMs;
  record.blockedUntilAt = blockedUntilAt;
  geminiUnmanagedRateLimit.set(key, { blockedUntilAt, retryAfterMs, last429At: now });
  geminiUsageDirty = true;
  scheduleGeminiUsageSave();

  const previousNotifiedUntil = Number(geminiRateLimitedCreatorNotifiedUntil.get(key) || 0);
  if (blockedUntilAt > previousNotifiedUntil) {
    geminiRateLimitedCreatorNotifiedUntil.set(key, blockedUntilAt);
  }
  if (previousNotifiedUntil > now) return;
  if (typeof notifyCreatorLowCredits !== 'function') return;

  const masked = maskApiKey(key);
  Promise.resolve(
    notifyCreatorLowCredits(client, {
      guild,
      keyMasked: masked,
      keyRaw: key,
      reason: 'rate_limited',
      provider: 'gemini',
    })
  ).then((notified) => {
    if (!notified) {
      geminiRateLimitedCreatorNotifiedUntil.delete(key);
    }
  }).catch((notifyErr) => {
    geminiRateLimitedCreatorNotifiedUntil.delete(key);
    console.error(`Rate-limit DM alert failed for Gemini key ${masked}:`, notifyErr?.message || notifyErr);
  });
}

function clearGeminiKeyRateLimitIfExpired(keyRaw = '') {
  const key = String(keyRaw || '').trim();
  if (!key) return;
  const now = Date.now();
  const record = ensureGeminiUsageRecord(key);
  if (record?.blockedUntilAt && record.blockedUntilAt <= now) {
    record.blockedUntilAt = 0;
    record.lastRetryAfterMs = 0;
    geminiRateLimitedCreatorNotifiedUntil.delete(key);
    geminiUsageDirty = true;
    scheduleGeminiUsageSave();
  }
  const unmanaged = geminiUnmanagedRateLimit.get(key);
  if (unmanaged?.blockedUntilAt && unmanaged.blockedUntilAt <= now) {
    geminiUnmanagedRateLimit.delete(key);
    geminiRateLimitedCreatorNotifiedUntil.delete(key);
  }
}

function isGeminiKeyAvailableNow(keyRaw = '', now = Date.now()) {
  const key = String(keyRaw || '').trim();
  if (!key) return false;
  const stats = readGeminiUsageStats(key);
  if (stats.blockedUntilAt) return stats.blockedUntilAt <= now;
  const unmanaged = geminiUnmanagedRateLimit.get(key);
  if (!unmanaged?.blockedUntilAt) return true;
  return unmanaged.blockedUntilAt <= now;
}

function getGeminiKeyPoolWithAvailability(keys = []) {
  const now = Date.now();
  const available = [];
  const cooling = [];
  const candidateKeys = Array.isArray(keys) && keys.length > 0
    ? keys
    : (Array.isArray(config.geminiApiKeys) && config.geminiApiKeys.length > 0 ? config.geminiApiKeys : [GEMINI_API_KEY].filter(Boolean));

  for (const key of candidateKeys) {
    const k = String(key || '').trim();
    if (!k) continue;
    clearGeminiKeyRateLimitIfExpired(k);
    const statsBlockedUntilAt = Number(readGeminiUsageStats(k).blockedUntilAt) || 0;
    const mapBlockedUntilAt = Number(geminiUnmanagedRateLimit.get(k)?.blockedUntilAt) || 0;
    const blockedUntilAt = Math.max(statsBlockedUntilAt, mapBlockedUntilAt);
    if (!blockedUntilAt || isGeminiKeyAvailableNow(k, now)) {
      available.push(k);
    } else {
      cooling.push({ key: k, blockedUntilAt });
    }
  }
  cooling.sort((a, b) => a.blockedUntilAt - b.blockedUntilAt);
  return { available, cooling };
}

function buildAllGeminiKeysCoolingError(cooling = []) {
  const first = Array.isArray(cooling) && cooling.length > 0 ? cooling[0] : null;
  const retryAfterMs = first
    ? Math.max(0, Number(first.blockedUntilAt || 0) - Date.now())
    : GROQ_RATE_LIMIT_FALLBACK_MS;
  const err = new Error('All Gemini keys are temporarily rate-limited');
  err.code = 'GEMINI_KEYS_RATE_LIMITED';
  err.status = 429;
  err.retryAfterMs = retryAfterMs;
  err.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  return err;
}

function formatGeminiKeyAvailability(stats = {}) {
  const blockedUntilAt = Number(stats?.blockedUntilAt || 0);
  if (!blockedUntilAt) return 'ready';
  if (blockedUntilAt <= Date.now()) return 'ready';
  const ts = formatAvailabilityTimestamp(blockedUntilAt);
  return ts ? `rate-limited until ${ts}` : 'rate-limited';
}

function normalizeGeminiModelId(modelId = '') {
  return String(modelId || '').trim();
}

function resolveGeminiChatModels() {
  if (Array.isArray(config.geminiChatModels) && config.geminiChatModels.length > 0) {
    return config.geminiChatModels.map(normalizeGeminiModelId).filter(Boolean);
  }
  if (config.geminiChatModel) {
    const normalized = normalizeGeminiModelId(config.geminiChatModel);
    if (normalized) return [normalized];
  }
  return [DEFAULT_GEMINI_MODEL];
}

async function fetchAvailableGeminiModels() {
  return {
    source: 'static',
    stale: false,
    models: [DEFAULT_GEMINI_MODEL],
    error: null,
  };
}

function applyGeminiProviders(modelIds) {
  const models = (Array.isArray(modelIds) ? modelIds : [modelIds])
    .map((m) => normalizeGeminiModelId(m))
    .filter(Boolean);
  if (models.length === 0) return null;
  config.geminiChatModel = models[0];
  config.geminiChatModels = models;
  saveConfig(config);
  return { models };
}

function applyPrimeProviders(providerIds) {
  const providersInput = (Array.isArray(providerIds) ? providerIds : [providerIds])
    .map((v) => String(v || '').trim().toLowerCase())
    .filter((v) => SUPPORTED_INFERENCE_PROVIDERS.includes(v));
  const deduped = [...new Set(providersInput)];
  if (deduped.length === 0) return null;

  const providers = normalizeInferenceProviderOrder(deduped);
  config.aiInferenceProviders = providers;
  saveConfig(config);
  return { providers };
}

  return {
    pollGroqKeyQueue,
    pollHfKeyQueue,
    ensureGroqUsageRecord,
    readGroqUsageStats,
    dropGroqManagedKey,
    clearGroqKeyRateLimitIfExpired,
    formatUsageTimestamp,
    formatGroqKeyAvailability,
    buildApiListPagePayload,
    buildModelListPagePayload,
    fetchAvailableGroqModels,
    resolveGroqChatModels,
    fetchAvailableGroqOcrModels,
    resolveGroqOcrModels,
    applyGroqProvider,
    applyGroqProviders,
    applyGroqOcrProviders,
    normalizeGroqModelId,
    ensureHfUsageRecord,
    dropHfManagedKey,
    clearHfKeyRateLimitIfExpired,
    readHfUsageStats,
    formatHfKeyAvailability,
    resolveHfChatModels,
    fetchAvailableHfModels,
    resolveHfOcrModels,
    fetchAvailableHfOcrModels,
    normalizeHfModelId,
    applyHfProviders,
    applyHfOcrProviders,
    ensureGeminiUsageRecord,
    dropGeminiManagedKey,
    clearGeminiKeyRateLimitIfExpired,
    readGeminiUsageStats,
    formatGeminiKeyAvailability,
    resolveGeminiChatModels,
    fetchAvailableGeminiModels,
    normalizeGeminiModelId,
    applyGeminiProviders,
    markGeminiInferenceUsage,
    markGeminiKeyRateLimited,
    getGeminiKeyPoolWithAvailability,
    buildAllGeminiKeysCoolingError,
    resolveInferenceProviders,
    applyPrimeProviders,
    markGroqInferenceUsage,
    markGroqKeyRateLimited,
    getGroqKeyPoolWithAvailability,
    buildAllGroqKeysCoolingError,
    handleGroqRestrictedKey,
    markHfInferenceUsage,
    markHfKeyRateLimited,
    getHfKeyPoolWithAvailability,
    buildAllHfKeysCoolingError,
  };
}

module.exports = {
  createInferenceProviderSubsystem,
};
