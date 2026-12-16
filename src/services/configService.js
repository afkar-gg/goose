const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  normalizeAutoRespondMessages,
  syncAutoRespondConfig,
} = require('../utils/autorespond');
const { normalizeInferenceProviderOrder: normalizeInferenceProviderOrderBase } = require('../utils/providerOrder');

const DATA_DIR = require('./dataDir');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

const DEFAULT_PREFIX = 's.';
const DEFAULT_AI_RANDOM_TRIGGER_PERCENT = 2;
const MAX_AI_RANDOM_TRIGGER_PERCENT = 10;
const DEFAULT_AI_LOW_NOISE_THRESHOLD = 5;
const MAX_AI_LOW_NOISE_THRESHOLD = 25;
const DEFAULT_OCR_TEMPERATURE = 0.1;
const DEFAULT_BOT_CUSTOM_STATUS = "there's only one person who coded me, the other one were fake";
const { CREATOR_USER_ID } = require('./runtimeConfig');
const { isCreatorBypassUser } = require('../utils/creatorBypass');
const { DEFAULT_GEMINI_MODEL } = require('./geminiChatService');
const AI_INFERENCE_PROVIDER_IDS = ['gemini', 'groq', 'huggingface'];

function clampPercent(value, fallback = DEFAULT_AI_RANDOM_TRIGGER_PERCENT) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return Math.max(0, Math.min(MAX_AI_RANDOM_TRIGGER_PERCENT, Number(fallback) || 0));
  return Math.max(0, Math.min(MAX_AI_RANDOM_TRIGGER_PERCENT, parsed));
}

function clampOcrTemperature(value, fallback = DEFAULT_OCR_TEMPERATURE) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(2, parsed));
}

function clampLowNoiseThreshold(value, fallback = DEFAULT_AI_LOW_NOISE_THRESHOLD) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return Math.max(0, Math.min(MAX_AI_LOW_NOISE_THRESHOLD, Number(fallback) || 0));
  return Math.max(0, Math.min(MAX_AI_LOW_NOISE_THRESHOLD, parsed));
}

function normalizeInferenceProviderOrder(input) {
  return normalizeInferenceProviderOrderBase(input, AI_INFERENCE_PROVIDER_IDS);
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function atomicWriteJsonSync(filePath, data) {
  ensureDataDir();
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
  const serialized = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      fs.copyFileSync(tmpPath, filePath);
      fs.unlinkSync(tmpPath);
    } catch {
      fs.writeFileSync(filePath, serialized, 'utf8');
      try { fs.unlinkSync(tmpPath); } catch {}
    }
  }
}

function normalizeBlacklistContainer(target) {
  if (!target || typeof target !== 'object') return target;

  const currentList = Array.isArray(target.aiBlacklistUserIds) ? target.aiBlacklistUserIds : [];
  const legacyList = Array.isArray(target.aiBlacklistedUsers) ? target.aiBlacklistedUsers : [];

  if (!target.aiBlacklistReasons || typeof target.aiBlacklistReasons !== 'object' || Array.isArray(target.aiBlacklistReasons)) {
    target.aiBlacklistReasons = {};
  }
  if (!target.aiBlacklistExpiry || typeof target.aiBlacklistExpiry !== 'object' || Array.isArray(target.aiBlacklistExpiry)) {
    target.aiBlacklistExpiry = {};
  }

  const seen = new Set();
  const normalizedIds = [];

  const processItem = (item) => {
    if (item === null || item === undefined) return;
    let id = null;
    let itemReason = null;
    let itemExpiry = null;

    if (typeof item === 'object' && !Array.isArray(item)) {
      const rawId = item.id !== undefined && item.id !== null ? item.id : item.userId;
      if (rawId !== undefined && rawId !== null) {
        id = typeof rawId === 'bigint' ? rawId.toString() : String(rawId).trim();
      }
      if (item.reason !== undefined && item.reason !== null) {
        const trimmedReason = String(item.reason).trim();
        if (trimmedReason) itemReason = trimmedReason;
      }
      const rawExp = item.expiry !== undefined && item.expiry !== null ? item.expiry : item.expiresAt;
      if (rawExp !== undefined && rawExp !== null) {
        const numExp = Number(rawExp);
        if (Number.isFinite(numExp) && numExp > 0) {
          itemExpiry = numExp;
        }
      }
    } else if (typeof item === 'bigint') {
      id = item.toString();
    } else if (typeof item === 'string' || typeof item === 'number') {
      id = String(item).trim();
    } else {
      return;
    }

    if (!id || !/^\d{6,21}$/.test(id)) return;

    if (!seen.has(id)) {
      seen.add(id);
      normalizedIds.push(id);
    }
    if (itemReason && !target.aiBlacklistReasons[id]) {
      target.aiBlacklistReasons[id] = itemReason;
    }
    if (itemExpiry && !target.aiBlacklistExpiry[id]) {
      target.aiBlacklistExpiry[id] = itemExpiry;
    }
  };

  for (const item of legacyList) processItem(item);
  for (const item of currentList) processItem(item);

  target.aiBlacklistUserIds = normalizedIds;
  delete target.aiBlacklistedUsers;

  // Prune orphaned and invalid entries in aiBlacklistReasons and aiBlacklistExpiry
  for (const key of Object.keys(target.aiBlacklistReasons)) {
    if (!seen.has(key)) {
      delete target.aiBlacklistReasons[key];
    }
  }
  for (const key of Object.keys(target.aiBlacklistExpiry)) {
    const val = Number(target.aiBlacklistExpiry[key]);
    if (!seen.has(key) || !Number.isFinite(val) || val <= 0) {
      delete target.aiBlacklistExpiry[key];
    } else {
      target.aiBlacklistExpiry[key] = val;
    }
  }

  return target;
}

function normalizeBlacklistConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') {
    cfg = {};
  }

  normalizeBlacklistContainer(cfg);

  if (cfg.guilds && typeof cfg.guilds === 'object') {
    for (const guildCfg of Object.values(cfg.guilds)) {
      if (guildCfg && typeof guildCfg === 'object') {
        normalizeBlacklistContainer(guildCfg);
      }
    }
  }

  return cfg;
}

function loadConfig() {
  ensureDataDir();
  let changed = false;
  if (!fs.existsSync(CONFIG_PATH)) {
    const initial = {
      guilds: {},
      geminiApiKeys: [],
      geminiKeyUsage: {},
      geminiChatModel: DEFAULT_GEMINI_MODEL,
      geminiChatModels: [DEFAULT_GEMINI_MODEL],
      geminiModelCache: { fetchedAt: 0, models: [DEFAULT_GEMINI_MODEL] },
      groqApiKeys: [],
      groqKeyUsage: {},
      groqChatModel: '',
      groqChatModels: [],
      groqModelCache: { fetchedAt: 0, models: [] },
      groqOcrModel: '',
      groqOcrModels: [],
      groqOcrModelCache: { fetchedAt: 0, models: [] },
      hfApiKeys: [],
      hfKeyUsage: {},
      hfChatModel: '',
      hfChatModels: [],
      hfModelCache: { fetchedAt: 0, models: [] },
      hfOcrModel: '',
      hfOcrModels: [],
      hfOcrModelCache: { fetchedAt: 0, models: [] },
      aiInferenceProviders: ['groq', 'huggingface', 'gemini'],
      aiCircumstanceRouting: {
        enabled: true,
        longProvider: 'groq',
        longSecondaryProvider: 'huggingface',
        shortProvider: 'gemini',
        shortSecondaryProvider: 'groq',
        summarizeProvider: 'groq',
        summarizeSecondaryProvider: 'huggingface',
        translateProvider: 'huggingface',
        translateSecondaryProvider: 'groq',
        wordThreshold: 125,
      },
      globalAiLogChannelId: null,
      globalModActionsLogChannelId: null,
      aiBlacklistUserIds: [],
      aiBlacklistReasons: {},
      aiBlacklistExpiry: {},
      creatorWhitelistUserIds: [],
      termsAgreedUserIds: [],
      maintenanceEnabled: false,
      maintenanceMessage: '',
      botCustomStatus: DEFAULT_BOT_CUSTOM_STATUS,
      exitGuildIds: [],
      allowAttachments: false,
      responseLeaderboard: null,
      responseLeaderboards: [],
      responseLeaderboardStats: {},
      ocrTemperature: DEFAULT_OCR_TEMPERATURE,
      aiServerLimits: {
        defaultLimit: 500,
        resetPeriodMs: 86400000,
        unlimitedGuildIds: [],
        usage: {},
      },
    };
    atomicWriteJsonSync(CONFIG_PATH, initial);
    return initial;
  }

  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (err) {
    const e = new Error(`Failed to parse ${CONFIG_PATH}; refusing to overwrite existing bot state. Fix or restore the JSON file before restarting.`);
    e.cause = err;
    throw e;
  }

  // Root-level fields
  if (!cfg || typeof cfg !== 'object') cfg = { guilds: {} };
  if (!cfg.guilds || typeof cfg.guilds !== 'object') {
    cfg.guilds = {};
  }

  if (!Array.isArray(cfg.geminiApiKeys)) {
    cfg.geminiApiKeys = [];
    changed = true;
  }
  if (!cfg.geminiKeyUsage || typeof cfg.geminiKeyUsage !== 'object' || Array.isArray(cfg.geminiKeyUsage)) {
    cfg.geminiKeyUsage = {};
    changed = true;
  }
  if (typeof cfg.geminiChatModel !== 'string' || !cfg.geminiChatModel) {
    cfg.geminiChatModel = DEFAULT_GEMINI_MODEL;
    changed = true;
  }
  if (!Array.isArray(cfg.geminiChatModels) || cfg.geminiChatModels.length === 0) {
    cfg.geminiChatModels = [cfg.geminiChatModel || DEFAULT_GEMINI_MODEL];
    changed = true;
  }
  if (!cfg.geminiModelCache || typeof cfg.geminiModelCache !== 'object' || Array.isArray(cfg.geminiModelCache)) {
    cfg.geminiModelCache = { fetchedAt: 0, models: [DEFAULT_GEMINI_MODEL] };
    changed = true;
  }

  if (!Array.isArray(cfg.groqApiKeys)) {
    cfg.groqApiKeys = [];
    changed = true;
  }
  if (!cfg.groqKeyUsage || typeof cfg.groqKeyUsage !== 'object' || Array.isArray(cfg.groqKeyUsage)) {
    cfg.groqKeyUsage = {};
    changed = true;
  }
  if (typeof cfg.groqChatModel !== 'string') {
    cfg.groqChatModel = '';
    changed = true;
  }
  // Support multiple models with fallback (primary first, then alternatives)
  if (!Array.isArray(cfg.groqChatModels) || cfg.groqChatModels.length === 0) {
    // Migrate from single model to array if groqChatModel is set
    cfg.groqChatModels = cfg.groqChatModel ? [cfg.groqChatModel] : [];
    changed = true;
  }
  if (!cfg.groqModelCache || typeof cfg.groqModelCache !== 'object' || Array.isArray(cfg.groqModelCache)) {
    cfg.groqModelCache = { fetchedAt: 0, models: [] };
    changed = true;
  } else {
    if (!Array.isArray(cfg.groqModelCache.models)) {
      cfg.groqModelCache.models = [];
      changed = true;
    }
    const fetchedAt = Number(cfg.groqModelCache.fetchedAt);
    if (!Number.isFinite(fetchedAt) || fetchedAt < 0) {
      cfg.groqModelCache.fetchedAt = 0;
      changed = true;
    }
  }
  if (typeof cfg.groqOcrModel !== 'string') {
    cfg.groqOcrModel = '';
    changed = true;
  }
  if (!Array.isArray(cfg.groqOcrModels) || cfg.groqOcrModels.length === 0) {
    cfg.groqOcrModels = cfg.groqOcrModel ? [cfg.groqOcrModel] : [];
    changed = true;
  }
  if (!cfg.groqOcrModelCache || typeof cfg.groqOcrModelCache !== 'object' || Array.isArray(cfg.groqOcrModelCache)) {
    cfg.groqOcrModelCache = { fetchedAt: 0, models: [] };
    changed = true;
  } else {
    if (!Array.isArray(cfg.groqOcrModelCache.models)) {
      cfg.groqOcrModelCache.models = [];
      changed = true;
    }
    const fetchedAt = Number(cfg.groqOcrModelCache.fetchedAt);
    if (!Number.isFinite(fetchedAt) || fetchedAt < 0) {
      cfg.groqOcrModelCache.fetchedAt = 0;
      changed = true;
    }
  }

  if (!Array.isArray(cfg.hfApiKeys)) {
    cfg.hfApiKeys = [];
    changed = true;
  }
  if (!cfg.hfKeyUsage || typeof cfg.hfKeyUsage !== 'object' || Array.isArray(cfg.hfKeyUsage)) {
    cfg.hfKeyUsage = {};
    changed = true;
  }
  if (typeof cfg.hfChatModel !== 'string') {
    cfg.hfChatModel = '';
    changed = true;
  }
  if (!Array.isArray(cfg.hfChatModels) || cfg.hfChatModels.length === 0) {
    cfg.hfChatModels = cfg.hfChatModel ? [cfg.hfChatModel] : [];
    changed = true;
  }
  if (!cfg.hfModelCache || typeof cfg.hfModelCache !== 'object' || Array.isArray(cfg.hfModelCache)) {
    cfg.hfModelCache = { fetchedAt: 0, models: [] };
    changed = true;
  } else {
    if (!Array.isArray(cfg.hfModelCache.models)) {
      cfg.hfModelCache.models = [];
      changed = true;
    }
    const fetchedAt = Number(cfg.hfModelCache.fetchedAt);
    if (!Number.isFinite(fetchedAt) || fetchedAt < 0) {
      cfg.hfModelCache.fetchedAt = 0;
      changed = true;
    }
  }
  if (typeof cfg.hfOcrModel !== 'string') {
    cfg.hfOcrModel = '';
    changed = true;
  }
  if (!Array.isArray(cfg.hfOcrModels) || cfg.hfOcrModels.length === 0) {
    cfg.hfOcrModels = cfg.hfOcrModel ? [cfg.hfOcrModel] : [];
    changed = true;
  }
  if (!cfg.hfOcrModelCache || typeof cfg.hfOcrModelCache !== 'object' || Array.isArray(cfg.hfOcrModelCache)) {
    cfg.hfOcrModelCache = { fetchedAt: 0, models: [] };
    changed = true;
  } else {
    if (!Array.isArray(cfg.hfOcrModelCache.models)) {
      cfg.hfOcrModelCache.models = [];
      changed = true;
    }
    const fetchedAt = Number(cfg.hfOcrModelCache.fetchedAt);
    if (!Number.isFinite(fetchedAt) || fetchedAt < 0) {
      cfg.hfOcrModelCache.fetchedAt = 0;
      changed = true;
    }
  }

  const normalizedProviders = normalizeInferenceProviderOrder(cfg.aiInferenceProviders);
  if (JSON.stringify(cfg.aiInferenceProviders) !== JSON.stringify(normalizedProviders)) {
    cfg.aiInferenceProviders = normalizedProviders;
    changed = true;
  }

  if (!cfg.aiCircumstanceRouting || typeof cfg.aiCircumstanceRouting !== 'object' || Array.isArray(cfg.aiCircumstanceRouting)) {
    cfg.aiCircumstanceRouting = {
      enabled: true,
      longProvider: 'groq',
      longSecondaryProvider: 'huggingface',
      shortProvider: 'gemini',
      shortSecondaryProvider: 'groq',
      summarizeProvider: 'groq',
      summarizeSecondaryProvider: 'huggingface',
      translateProvider: 'huggingface',
      translateSecondaryProvider: 'groq',
      wordThreshold: 125,
    };
    changed = true;
  } else {
    if (typeof cfg.aiCircumstanceRouting.enabled !== 'boolean') {
      cfg.aiCircumstanceRouting.enabled = true;
      changed = true;
    }
    const longP = String(cfg.aiCircumstanceRouting.longProvider || '').toLowerCase();
    if (!AI_INFERENCE_PROVIDER_IDS.includes(longP)) {
      cfg.aiCircumstanceRouting.longProvider = 'groq';
      changed = true;
    }
    const longSec = String(cfg.aiCircumstanceRouting.longSecondaryProvider || '').toLowerCase();
    if (longSec && !AI_INFERENCE_PROVIDER_IDS.includes(longSec)) {
      cfg.aiCircumstanceRouting.longSecondaryProvider = '';
      changed = true;
    }
    const shortP = String(cfg.aiCircumstanceRouting.shortProvider || '').toLowerCase();
    if (!AI_INFERENCE_PROVIDER_IDS.includes(shortP)) {
      cfg.aiCircumstanceRouting.shortProvider = 'gemini';
      changed = true;
    }
    const shortSec = String(cfg.aiCircumstanceRouting.shortSecondaryProvider || '').toLowerCase();
    if (shortSec && !AI_INFERENCE_PROVIDER_IDS.includes(shortSec)) {
      cfg.aiCircumstanceRouting.shortSecondaryProvider = '';
      changed = true;
    }
    const sumP = String(cfg.aiCircumstanceRouting.summarizeProvider || '').toLowerCase();
    if (!AI_INFERENCE_PROVIDER_IDS.includes(sumP)) {
      cfg.aiCircumstanceRouting.summarizeProvider = 'groq';
      changed = true;
    }
    const sumSec = String(cfg.aiCircumstanceRouting.summarizeSecondaryProvider || '').toLowerCase();
    if (sumSec && !AI_INFERENCE_PROVIDER_IDS.includes(sumSec)) {
      cfg.aiCircumstanceRouting.summarizeSecondaryProvider = '';
      changed = true;
    }
    const transP = String(cfg.aiCircumstanceRouting.translateProvider || '').toLowerCase();
    if (!AI_INFERENCE_PROVIDER_IDS.includes(transP)) {
      cfg.aiCircumstanceRouting.translateProvider = 'huggingface';
      changed = true;
    }
    const transSec = String(cfg.aiCircumstanceRouting.translateSecondaryProvider || '').toLowerCase();
    if (transSec && !AI_INFERENCE_PROVIDER_IDS.includes(transSec)) {
      cfg.aiCircumstanceRouting.translateSecondaryProvider = '';
      changed = true;
    }
    const wt = Number(cfg.aiCircumstanceRouting.wordThreshold);
    if (!Number.isFinite(wt) || wt <= 0) {
      cfg.aiCircumstanceRouting.wordThreshold = 125;
      changed = true;
    }
  }

  if (!cfg.aiServerLimits || typeof cfg.aiServerLimits !== 'object' || Array.isArray(cfg.aiServerLimits)) {
    cfg.aiServerLimits = { defaultLimit: 500, resetPeriodMs: 86400000, unlimitedGuildIds: [], usage: {} };
    changed = true;
  }
  if (!Number.isFinite(Number(cfg.aiServerLimits.defaultLimit)) || Number(cfg.aiServerLimits.defaultLimit) < 0) {
    cfg.aiServerLimits.defaultLimit = 500;
    changed = true;
  }
  const resetPeriodMs = Number(cfg.aiServerLimits.resetPeriodMs);
  if (!Number.isFinite(resetPeriodMs) || resetPeriodMs <= 0) {
    cfg.aiServerLimits.resetPeriodMs = 86400000;
    changed = true;
  }
  if (!Array.isArray(cfg.aiServerLimits.unlimitedGuildIds)) {
    cfg.aiServerLimits.unlimitedGuildIds = [];
    changed = true;
  }
  if (!cfg.aiServerLimits.usage || typeof cfg.aiServerLimits.usage !== 'object' || Array.isArray(cfg.aiServerLimits.usage)) {
    cfg.aiServerLimits.usage = {};
    changed = true;
  }

  if (typeof cfg.globalAiLogChannelId === 'undefined') cfg.globalAiLogChannelId = cfg.globalLogChannelId || null;
  if (typeof cfg.globalModActionsLogChannelId === 'undefined') cfg.globalModActionsLogChannelId = cfg.globalLogChannelId || null;
  if (typeof cfg.globalErrorLogChannelId === 'undefined') cfg.globalErrorLogChannelId = cfg.globalLogChannelId || null;
  const hadLegacyBlacklist = Array.isArray(cfg.aiBlacklistedUsers);
  normalizeBlacklistConfig(cfg);
  if (hadLegacyBlacklist) {
    changed = true;
  }
  if (!Array.isArray(cfg.creatorWhitelistUserIds)) cfg.creatorWhitelistUserIds = [];
  if (!Array.isArray(cfg.termsAgreedUserIds)) {
    cfg.termsAgreedUserIds = [];
    changed = true;
  }
  if (typeof cfg.maintenanceEnabled !== 'boolean') {
    cfg.maintenanceEnabled = false;
    changed = true;
  }
  if (typeof cfg.maintenanceMessage !== 'string') {
    cfg.maintenanceMessage = '';
    changed = true;
  }
  if (typeof cfg.botCustomStatus !== 'string') {
    cfg.botCustomStatus = DEFAULT_BOT_CUSTOM_STATUS;
    changed = true;
  }
  if (!Array.isArray(cfg.exitGuildIds)) {
    cfg.exitGuildIds = [];
    changed = true;
  } else {
    const normalizedExitGuildIds = [...new Set(
      cfg.exitGuildIds
        .map((id) => String(id || '').trim())
        .filter((id) => /^\d{6,}$/.test(id))
    )].slice(0, 1000);
    if (JSON.stringify(normalizedExitGuildIds) !== JSON.stringify(cfg.exitGuildIds)) {
      cfg.exitGuildIds = normalizedExitGuildIds;
      changed = true;
    }
  }
  if (!Array.isArray(cfg.presenceOptOutUserIds)) {
    cfg.presenceOptOutUserIds = [];
    changed = true;
  } else {
    const normalizedOptOutIds = [...new Set(
      cfg.presenceOptOutUserIds
        .map((id) => String(id || '').trim())
        .filter((id) => /^\d{6,}$/.test(id))
    )].slice(0, 5000);
    if (JSON.stringify(normalizedOptOutIds) !== JSON.stringify(cfg.presenceOptOutUserIds)) {
      cfg.presenceOptOutUserIds = normalizedOptOutIds;
      changed = true;
    }
  }
  if (typeof cfg.allowAttachments === 'undefined') {
    // Migration from legacy per-guild toggle: if any guild had attachments on, keep behavior enabled globally.
    const guilds = Object.values(cfg.guilds || {});
    cfg.allowAttachments = guilds.some((g) => !!g && g.allowAttachments === true);
  }
  if (typeof cfg.responseLeaderboard === 'undefined') {
    cfg.responseLeaderboard = null;
    changed = true;
  } else if (
    cfg.responseLeaderboard !== null &&
    (!cfg.responseLeaderboard || typeof cfg.responseLeaderboard !== 'object' || Array.isArray(cfg.responseLeaderboard))
  ) {
    cfg.responseLeaderboard = null;
    changed = true;
  } else if (cfg.responseLeaderboard) {
    const normalizedLeaderboard = {
      guildId: String(cfg.responseLeaderboard.guildId || '').trim(),
      channelId: String(cfg.responseLeaderboard.channelId || '').trim(),
      messageId: String(cfg.responseLeaderboard.messageId || '').trim(),
    };
    const valid = /^\d{6,}$/.test(normalizedLeaderboard.guildId) &&
      /^\d{6,}$/.test(normalizedLeaderboard.channelId) &&
      /^\d{6,}$/.test(normalizedLeaderboard.messageId);
    if (!valid) {
      cfg.responseLeaderboard = null;
      changed = true;
    } else if (JSON.stringify(cfg.responseLeaderboard) !== JSON.stringify(normalizedLeaderboard)) {
      cfg.responseLeaderboard = normalizedLeaderboard;
      changed = true;
    }
  }
  if (!Array.isArray(cfg.responseLeaderboards)) {
    cfg.responseLeaderboards = [];
    changed = true;
  }
  if (cfg.responseLeaderboard?.guildId && cfg.responseLeaderboard?.channelId && cfg.responseLeaderboard?.messageId) {
    const hasLegacyLeaderboard = cfg.responseLeaderboards.some((entry) => (
      String(entry?.channelId || '') === String(cfg.responseLeaderboard.channelId || '')
    ));
    if (!hasLegacyLeaderboard) {
      cfg.responseLeaderboards.push(cfg.responseLeaderboard);
    }
    cfg.responseLeaderboard = null;
    changed = true;
  }
  if (Array.isArray(cfg.responseLeaderboards)) {
    const seenLeaderboardChannels = new Set();
    const normalizedLeaderboards = cfg.responseLeaderboards
      .map((entry) => ({
        guildId: String(entry?.guildId || '').trim(),
        channelId: String(entry?.channelId || '').trim(),
        messageId: String(entry?.messageId || '').trim(),
      }))
      .filter((entry) => {
        if (!/^\d{6,}$/.test(entry.guildId) ||
            !/^\d{6,}$/.test(entry.channelId) ||
            !/^\d{6,}$/.test(entry.messageId) ||
            seenLeaderboardChannels.has(entry.channelId)) {
          return false;
        }
        seenLeaderboardChannels.add(entry.channelId);
        return true;
      })
      .slice(0, 100);
    if (JSON.stringify(normalizedLeaderboards) !== JSON.stringify(cfg.responseLeaderboards)) {
      cfg.responseLeaderboards = normalizedLeaderboards;
      changed = true;
    }
  }
  if (!cfg.responseLeaderboardStats ||
      typeof cfg.responseLeaderboardStats !== 'object' ||
      Array.isArray(cfg.responseLeaderboardStats)) {
    cfg.responseLeaderboardStats = {};
    changed = true;
  } else {
    const normalizedStats = {};
    for (const [guildIdRaw, entry] of Object.entries(cfg.responseLeaderboardStats)) {
      const guildId = String(guildIdRaw || '').trim();
      if (!/^\d{6,}$/.test(guildId) || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const dayKey = /^\d{4}-\d{2}-\d{2}$/.test(String(entry.dayKey || ''))
        ? String(entry.dayKey)
        : '';
      normalizedStats[guildId] = {
        allTime: Math.max(0, Math.floor(Number(entry.allTime || 0))),
        dayKey,
        daily: Math.max(0, Math.floor(Number(entry.daily || 0))),
      };
    }
    if (JSON.stringify(normalizedStats) !== JSON.stringify(cfg.responseLeaderboardStats)) {
      cfg.responseLeaderboardStats = normalizedStats;
      changed = true;
    }
  }
  const normalizedOcrTemperature = clampOcrTemperature(cfg.ocrTemperature, DEFAULT_OCR_TEMPERATURE);
  if (cfg.ocrTemperature !== normalizedOcrTemperature) {
    cfg.ocrTemperature = normalizedOcrTemperature;
    changed = true;
  }

  for (const guildCfg of Object.values(cfg.guilds || {})) {
    if (!guildCfg || typeof guildCfg !== 'object') continue;
    if (typeof guildCfg.byok?.apiKey === 'string' && !guildCfg.byok.apiKey.startsWith('enc:')) {
      const { BYOK_ENCRYPTION_KEY } = require('./runtimeConfig');
      if (BYOK_ENCRYPTION_KEY) {
        guildCfg.byok.apiKey = encryptSecret(guildCfg.byok.apiKey, BYOK_ENCRYPTION_KEY);
      }
    }
    const rawRandomTriggerPercent = Number(guildCfg.aiRandomTriggerPercent);
    if (Number.isFinite(rawRandomTriggerPercent) && rawRandomTriggerPercent > MAX_AI_RANDOM_TRIGGER_PERCENT) {
      guildCfg.aiRandomTriggerPercent = DEFAULT_AI_RANDOM_TRIGGER_PERCENT;
      changed = true;
    }
    const rawLowNoiseThreshold = Number(guildCfg.aiBusyChannelThreshold);
    if (Number.isFinite(rawLowNoiseThreshold) && rawLowNoiseThreshold > MAX_AI_LOW_NOISE_THRESHOLD) {
      guildCfg.aiBusyChannelThreshold = DEFAULT_AI_LOW_NOISE_THRESHOLD;
      changed = true;
    }
    if (typeof guildCfg.weaoEnabled !== 'boolean') {
      guildCfg.weaoEnabled = false;
      changed = true;
    }
    if (typeof guildCfg.webSearchEnabled !== 'boolean') {
      guildCfg.webSearchEnabled = true;
      changed = true;
    }
  }

  // Persist normalized config.
  atomicWriteJsonSync(CONFIG_PATH, cfg);
  return cfg;
}

function removeGuildData(config, guildId) {
  delete config.guilds[guildId];
  delete config.responseLeaderboardStats?.[guildId];
  delete config.aiServerLimits?.usage?.[guildId];
  if (config.aiServerLimits?.unlimitedGuildIds) {
    config.aiServerLimits.unlimitedGuildIds = config.aiServerLimits.unlimitedGuildIds.filter(id => id !== guildId);
  }
  if (config.responseLeaderboard?.guildId === guildId) config.responseLeaderboard = null;
  config.responseLeaderboards = (config.responseLeaderboards || []).filter(entry => entry.guildId !== guildId);
  saveConfig(config);
}

function saveConfig(config) {
  atomicWriteJsonSync(CONFIG_PATH, config);
}

function getGuildConfig(configOrGuildId, guildId) {
  let config;
  let gId;
  if (typeof configOrGuildId === 'string') {
    config = loadConfig();
    gId = configOrGuildId;
  } else {
    config = configOrGuildId || loadConfig();
    gId = guildId;
  }
  if (!config.guilds) config.guilds = {};
  if (!config.guilds[gId]) {
    config.guilds[gId] = {
      prefix: DEFAULT_PREFIX,
      honeypots: [],
      logChannelId: null,
      aiDebugEnabled: false,
      tempBans: [],
      aiBlacklistUserIds: [],
      aiBlacklistReasons: {},
      aiBlacklistExpiry: {},
      aiRandomTriggerPercent: DEFAULT_AI_RANDOM_TRIGGER_PERCENT,
      aiBusyChannelThreshold: DEFAULT_AI_LOW_NOISE_THRESHOLD,
      knowledgeLines: [],
      autoRespondEnabled: false,
      autoRespondMessage: '',
      autoRespondMessages: [],
      autoRespondIgnoredUserIds: [],
      autoRespondIgnoredRoleIds: [],
      botReplyChannelIds: [],
      disabledCommands: [],
      weaoEnabled: false,
      webSearchEnabled: true,
    };
    saveConfig(config);
    return config.guilds[gId];
  }

  const g = config.guilds[gId];

  let changed = false;
  if (!g.prefix) {
    g.prefix = DEFAULT_PREFIX;
    changed = true;
  }
  if (typeof g.banChannelId !== 'undefined') {
    const bcId = g.banChannelId;
    delete g.banChannelId;
    if (bcId && !Array.isArray(g.honeypots)) {
      g.honeypots = [{ channelId: bcId, mode: 'softban', muteDuration: null }];
    }
    changed = true;
  }
  if ('honeypot' in g) {
    const old = g.honeypot;
    delete g.honeypot;
    if (old && typeof old === 'object' && !Array.isArray(g.honeypots)) {
      g.honeypots = [old];
      changed = true;
    }
  }
  if (!Array.isArray(g.honeypots)) {
    g.honeypots = [];
    changed = true;
  }
  if (typeof g.logChannelId === 'undefined') {
    g.logChannelId = null;
    changed = true;
  }
  if (typeof g.aiDebugEnabled !== 'boolean') {
    g.aiDebugEnabled = false;
    changed = true;
  }
  if (!Array.isArray(g.tempBans)) {
    g.tempBans = [];
    changed = true;
  }
  if (
    Array.isArray(g.aiBlacklistedUsers) ||
    !Array.isArray(g.aiBlacklistUserIds) ||
    !g.aiBlacklistReasons ||
    typeof g.aiBlacklistReasons !== 'object' ||
    !g.aiBlacklistExpiry ||
    typeof g.aiBlacklistExpiry !== 'object'
  ) {
    normalizeBlacklistContainer(g);
    changed = true;
  }
  if (!Array.isArray(g.knowledgeLines)) {
    g.knowledgeLines = [];
    changed = true;
  } else {
    const KNOWLEDGE_MAX_LINES = 25;
    const KNOWLEDGE_MAX_LINE_CHARS = 300;
    const KNOWLEDGE_MAX_TOTAL_CHARS = 3000;
    let normalizedKnowledge = g.knowledgeLines
      .map((line) => String(line || '').trim().slice(0, KNOWLEDGE_MAX_LINE_CHARS))
      .filter(Boolean);
    if (normalizedKnowledge.length > KNOWLEDGE_MAX_LINES) {
      normalizedKnowledge = normalizedKnowledge.slice(0, KNOWLEDGE_MAX_LINES);
    }
    let totalChars = normalizedKnowledge.join('\n').length;
    while (totalChars > KNOWLEDGE_MAX_TOTAL_CHARS && normalizedKnowledge.length > 0) {
      const removed = normalizedKnowledge.pop();
      totalChars -= removed.length + 1;
    }
    if (JSON.stringify(normalizedKnowledge) !== JSON.stringify(g.knowledgeLines)) {
      g.knowledgeLines = normalizedKnowledge;
      changed = true;
    }
  }
  if (typeof g.autoRespondEnabled !== 'boolean') {
    g.autoRespondEnabled = false;
    changed = true;
  }
  const normalizedAutoRespondMessages = normalizeAutoRespondMessages(
    g.autoRespondMessages,
    g.autoRespondMessage
  );
  if (
    JSON.stringify(normalizedAutoRespondMessages) !== JSON.stringify(g.autoRespondMessages) ||
    g.autoRespondMessage !== (normalizedAutoRespondMessages[0] || '')
  ) {
    syncAutoRespondConfig(g, normalizedAutoRespondMessages);
    changed = true;
  }
  if (normalizedAutoRespondMessages.length === 0 && g.autoRespondEnabled) {
    g.autoRespondEnabled = false;
    changed = true;
  }
  if (!Array.isArray(g.autoRespondIgnoredUserIds)) {
    g.autoRespondIgnoredUserIds = [];
    changed = true;
  } else {
    const normalizedIgnoredUserIds = [...new Set(
      g.autoRespondIgnoredUserIds
        .map((id) => String(id || '').trim())
        .filter((id) => /^\d{6,}$/.test(id))
    )].slice(0, 500);
    if (JSON.stringify(normalizedIgnoredUserIds) !== JSON.stringify(g.autoRespondIgnoredUserIds)) {
      g.autoRespondIgnoredUserIds = normalizedIgnoredUserIds;
      changed = true;
    }
  }
  if (!Array.isArray(g.autoRespondIgnoredRoleIds)) {
    g.autoRespondIgnoredRoleIds = [];
    changed = true;
  } else {
    const normalizedIgnoredRoleIds = [...new Set(
      g.autoRespondIgnoredRoleIds
        .map((id) => String(id || '').trim())
        .filter((id) => /^\d{6,}$/.test(id))
    )].slice(0, 500);
    if (JSON.stringify(normalizedIgnoredRoleIds) !== JSON.stringify(g.autoRespondIgnoredRoleIds)) {
      g.autoRespondIgnoredRoleIds = normalizedIgnoredRoleIds;
      changed = true;
    }
  }
  if (!Array.isArray(g.botReplyChannelIds)) {
    g.botReplyChannelIds = [];
    changed = true;
  } else {
    const normalizedBotReplyChannelIds = [...new Set(
      g.botReplyChannelIds
        .map((id) => String(id || '').trim())
        .filter((id) => /^\d{6,}$/.test(id))
    )].slice(0, 500);
    if (JSON.stringify(normalizedBotReplyChannelIds) !== JSON.stringify(g.botReplyChannelIds)) {
      g.botReplyChannelIds = normalizedBotReplyChannelIds;
      changed = true;
    }
  }
  if (!Array.isArray(g.disabledCommands)) {
    g.disabledCommands = [];
    changed = true;
  } else {
    const { normalizeDisabledCommands } = require('../commands/commandDisable');
    const normalizedDisabledCommands = normalizeDisabledCommands(g.disabledCommands);
    if (JSON.stringify(normalizedDisabledCommands) !== JSON.stringify(g.disabledCommands)) {
      g.disabledCommands = normalizedDisabledCommands;
      changed = true;
    }
  }
  const normalizedRandomTriggerPercent = clampPercent(
    Number(g.aiRandomTriggerPercent) > MAX_AI_RANDOM_TRIGGER_PERCENT
      ? DEFAULT_AI_RANDOM_TRIGGER_PERCENT
      : g.aiRandomTriggerPercent,
    DEFAULT_AI_RANDOM_TRIGGER_PERCENT
  );
  if (g.aiRandomTriggerPercent !== normalizedRandomTriggerPercent) {
    g.aiRandomTriggerPercent = normalizedRandomTriggerPercent;
    changed = true;
  }
  const normalizedLowNoiseThreshold = clampLowNoiseThreshold(
    Number(g.aiBusyChannelThreshold) > MAX_AI_LOW_NOISE_THRESHOLD
      ? DEFAULT_AI_LOW_NOISE_THRESHOLD
      : g.aiBusyChannelThreshold,
    DEFAULT_AI_LOW_NOISE_THRESHOLD
  );
  if (g.aiBusyChannelThreshold !== normalizedLowNoiseThreshold) {
    g.aiBusyChannelThreshold = normalizedLowNoiseThreshold;
    changed = true;
  }
  if (typeof g.weaoEnabled !== 'boolean') {
    g.weaoEnabled = false;
    changed = true;
  }
  if (typeof g.webSearchEnabled !== 'boolean') {
    g.webSearchEnabled = true;
    changed = true;
  }

  if (changed) saveConfig(config);
  return g;
}

function encryptSecret(text, secretKey) {
  if (!text) return '';
  if (!secretKey) return '';
  const key = crypto.createHash('sha256').update(String(secretKey)).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSecret(text, secretKey) {
  if (!text || typeof text !== 'string') return '';
  if (!text.startsWith('enc:')) return '';
  if (!secretKey) return '';
  try {
    const parts = text.split(':');
    if (parts.length !== 4) return '';
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const encrypted = Buffer.from(parts[3], 'hex');
    const key = crypto.createHash('sha256').update(String(secretKey)).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return decipher.update(encrypted, null, 'utf8') + decipher.final('utf8');
  } catch {
    return '';
  }
}

function maskApiKey(key = '') {
  const str = String(key || '').trim();
  if (!str) return 'none';
  if (str.length <= 8) return '****';
  return `${str.slice(0, 4)}...${str.slice(-4)}`;
}

function getGuildTier(guildId) {
  const g = getGuildConfig(guildId);
  const now = Date.now();
  if (g.tier === 'premium') return 'premium';
  if (g.voterExpiresAt && Number(g.voterExpiresAt) > now) return 'voter';
  return 'free';
}

function setGuildTier(guildId, tier, durationMs = 0) {
  const config = loadConfig();
  const g = getGuildConfig(config, guildId);
  const normalizedTier = ['free', 'voter', 'premium'].includes(tier) ? tier : 'free';
  g.tier = normalizedTier;
  if (normalizedTier === 'voter') {
    g.voterExpiresAt = Date.now() + (Number(durationMs) || 24 * 60 * 60 * 1000);
  } else if (normalizedTier === 'free') {
    g.voterExpiresAt = 0;
  }
  saveConfig(config);
  return getGuildTier(guildId);
}

function setGuildByokKey(guildId, provider, apiKey, config = loadConfig()) {
  const { BYOK_ENCRYPTION_KEY } = require('./runtimeConfig');
  if (!BYOK_ENCRYPTION_KEY) return false;
  const g = getGuildConfig(config, guildId);
  const p = String(provider || '').trim().toLowerCase();
  const k = String(apiKey || '').trim();
  if (!['groq', 'huggingface', 'gemini'].includes(p) || !k) return false;
  g.byok = {
    provider: p,
    apiKey: encryptSecret(k, BYOK_ENCRYPTION_KEY),
    updatedAt: Date.now(),
  };
  saveConfig(config);
  return true;
}

function removeGuildByokKey(guildId, config = loadConfig()) {
  const g = getGuildConfig(config, guildId);
  if (g.byok) {
    delete g.byok;
    saveConfig(config);
    return true;
  }
  return false;
}

function getGuildByokKey(guildId) {
  const { BYOK_ENCRYPTION_KEY } = require('./runtimeConfig');
  const config = loadConfig();
  const g = getGuildConfig(config, guildId);
  if (!g.byok || !g.byok.apiKey) return null;
  const rawKey = decryptSecret(g.byok.apiKey, BYOK_ENCRYPTION_KEY);
  if (!rawKey) return null;
  return {
    provider: g.byok.provider,
    apiKey: rawKey,
    maskedKey: maskApiKey(rawKey),
    updatedAt: g.byok.updatedAt || 0,
  };
}


const ROASTS = [
  "who invited my man blud 😭",
  "lil bro thinks he has perms 💀",
  "nice try lil bro",
  "WHO is this kid",
  "man can you stop trying to execute an admin command 💀",
  "💀💀💀💀",
  "you thought you did something huh",
  "not for you lil bro",
];

function pickRoast() {
  return ROASTS[Math.floor(Math.random() * ROASTS.length)];
}

function hasCreatorWhitelistAccess(cfg, userId) {
  const id = String(userId || '');
  if (!id) return false;
  if (isCreatorBypassUser(id, CREATOR_USER_ID)) return true;
  const list = Array.isArray(cfg?.creatorWhitelistUserIds) ? cfg.creatorWhitelistUserIds : [];
  return list.includes(id);
}

function hasUserAgreedTerms(cfg, userId) {
  const id = String(userId || '').trim();
  if (!id) return false;
  const list = Array.isArray(cfg?.termsAgreedUserIds) ? cfg.termsAgreedUserIds : [];
  return list.includes(id);
}

function recordUserTermsAgreement(cfg, userId) {
  const id = String(userId || '').trim();
  if (!id) return false;
  if (!cfg || typeof cfg !== 'object') return false;
  if (!Array.isArray(cfg.termsAgreedUserIds)) {
    cfg.termsAgreedUserIds = [];
  }
  if (!cfg.termsAgreedUserIds.includes(id)) {
    cfg.termsAgreedUserIds.push(id);
    saveConfig(cfg);
    return true;
  }
  return false;
}

function isUserPresenceOptedOut(configOrUserId, maybeUserId) {
  let cfg = configOrUserId;
  let userId = maybeUserId;
  if (typeof configOrUserId === 'string' && maybeUserId === undefined) {
    userId = configOrUserId;
    cfg = loadConfig();
  }
  const id = String(userId || '').trim();
  if (!id) return false;
  const list = Array.isArray(cfg?.presenceOptOutUserIds) ? cfg.presenceOptOutUserIds : [];
  return list.includes(id);
}

function setUserPresenceOptOut(cfg, userId, optedOut = true) {
  const id = String(userId || '').trim();
  if (!id || !/^\d{6,}$/.test(id)) return false;
  if (!cfg || typeof cfg !== 'object') return false;
  if (!Array.isArray(cfg.presenceOptOutUserIds)) {
    cfg.presenceOptOutUserIds = [];
  }
  const exists = cfg.presenceOptOutUserIds.includes(id);
  if (optedOut && !exists) {
    cfg.presenceOptOutUserIds.push(id);
    saveConfig(cfg);
    return true;
  }
  if (!optedOut && exists) {
    cfg.presenceOptOutUserIds = cfg.presenceOptOutUserIds.filter((item) => item !== id);
    saveConfig(cfg);
    return true;
  }
  return false;
}

module.exports = {
  DEFAULT_PREFIX,
  DEFAULT_AI_RANDOM_TRIGGER_PERCENT,
  MAX_AI_RANDOM_TRIGGER_PERCENT,
  DEFAULT_AI_LOW_NOISE_THRESHOLD,
  MAX_AI_LOW_NOISE_THRESHOLD,
  clampLowNoiseThreshold,
  DEFAULT_OCR_TEMPERATURE,
  DEFAULT_BOT_CUSTOM_STATUS,
  clampOcrTemperature,
  loadConfig,
  saveConfig,
  removeGuildData,
  getGuildConfig,
  normalizeBlacklistContainer,
  normalizeBlacklistConfig,
  CONFIG_PATH,
  encryptSecret,
  decryptSecret,
  maskApiKey,
  getGuildTier,
  setGuildTier,
  setGuildByokKey,
  removeGuildByokKey,
  getGuildByokKey,
  hasCreatorWhitelistAccess,
  hasUserAgreedTerms,
  recordUserTermsAgreement,
  isUserPresenceOptedOut,
  setUserPresenceOptOut,
  pickRoast,
  atomicWriteJsonSync,
};
