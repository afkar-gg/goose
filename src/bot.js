const {
  Client,
  Options,
  GatewayIntentBits,
  Partials,
  PermissionsBitField,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
} = require("discord.js");

const {
  loadConfig,
  saveConfig,
  removeGuildData,
  getGuildConfig,
  maskApiKey,
  hasCreatorWhitelistAccess,
  hasUserAgreedTerms,
  recordUserTermsAgreement,
  pickRoast,
} = require("./services/configService");

const {
  geminiChatCompletion,
  DEFAULT_GEMINI_MODEL,
} = require("./services/geminiChatService");


const {
  hasBanPermission,
  hasModPermission,
  hasEmbedLinksPermission,
} = require("./utils/permissions");

const {
  defaultCommandAllowedMentions,
  toEmbedFieldValue,
} = require("./utils/discord");

const { normalizeInferenceProviderOrder } = require("./utils/providerOrder");
const {
  parseDurationToMs,
  parseDurationToSeconds,
  normalizeBanDeleteSeconds,
  formatDuration,
  buildCurrentDateTimeContext,
} = require("./utils/time");

const {
  buildModLogEmbed,
  sendLogEmbed,
  buildUserIdRevealComponents,
  logCommandErrorToGlobalLog,
  logErrorToGlobalLog,
} = require("./services/logService");

const { createResponseLeaderboardService } = require("./services/responseLeaderboardService");
const {
  groqChatCompletion,
  groqImageCaption,
  groqImageOcr,
  resolveGroqRetryAfterMs,
  isGroqRateLimitError,
  isGroqOrganizationRestrictedError: isGroqOrganizationRestrictedErrorImport,
  isGroqServiceUnavailableError: isGroqServiceUnavailableErrorImport,
} = require("./services/groqService");

const {
  huggingfaceChatCompletion,
  huggingfaceImageCaption,
  huggingfaceImageOcr,
  fetchAvailableHfModels,
  fetchAvailableHfOcrModels,
  resolveHfChatModels,
  resolveHfOcrModels,
} = require("./services/huggingfaceService");

const { neutralizeMentions } = require("./utils/sanitize");
const { createInferenceProviderSubsystem } = require("./services/inferenceProviderSubsystem");
const {
  peekGroqKey,
  peekGroqKeysBatch,
  removeGroqKeyById,
} = require("./services/groqKeyQueueService");
const {
  peekHfKey,
  peekHfKeysBatch,
  removeHfKeyById,
} = require("./services/hfKeyQueueService");
const {
  fetchAllExploits,
  refreshExecutorNameCache,
  isExecutorQuestionText,
  isExecutorStatusAnswerConfident,
  buildExecutorStatusFallbackText,
  buildExecutorTrackerSummary,
  isExecutorStatusFactRequestText,
} = require("./services/weaoService");

const { createReplyTargetTracker, sendAiReplyGuaranteed } = require("./ai/replySubsystem");
const { handleAiMessageTriggers } = require("./ai/aiMessageHandler");
const { createChatOrchestrator } = require("./ai/chatOrchestrator");
const { createAiChatHandler } = require("./ai/createAiChatHandler");
const { createAiServerLimitService } = require("./services/aiServerLimitService");
const {
  buildAiSystemPrompt,
  buildRawAiSystemPrompt,
  buildStrictSystemPrompt,
  buildLanguageLockSystemPrompt,
  computeDynamicTemperature,
} = require("./ai/aiPipeline");
const {
  extractWebSearchQuery,
  extractUrls,
  fetchWebPageText,
  performWebSearch,
} = require("./utils/webSearch");
const {
  registerSlashCommands,
  registerGuildSlashCommands,
  buildSlashCommands,
} = require("./discord/slashRegistry");

const {
  createMentionReviewSubsystem,
  detectDangerousMentions,
  allowedMentionsApproved,
  buildMentionReviewEmbedForScope,
  buildMentionReviewRow,
} = require("./discord/mentionReviewSubsystem");

const { createSayDraftSubsystem } = require("./discord/sayDraftSubsystem");
const { createReadyHandler } = require("./discord/readyLifecycle");
const {
  createMessageCreateHandler,
  parseChannelId,
  parseUserIdToken,
} = require("./discord/messageCreateHandler");

const { createInteractionCreateHandler } = require("./discord/interactionCreateHandler");
const { createAiInferenceHelper } = require("./services/aiInferenceHelper");
const { registerClientEvents } = require("./discord/registerClientEvents");
const { MODERATION_SLASH_COMMANDS } = require("./commands/moderationCommands");
const { handleModerationPrefixCommand } = require("./commands/moderationMessageCommands");
const { handleModerationSlashCommand } = require("./commands/moderationSlashCommands");
const { buildHelpText, buildHelpEmbeds, dmHelp } = require("./commands/helpCommand");
const { sendGuildJoinNotice, hasBeenWelcomed, markWelcomed } = require("./commands/guildJoinNotice");
const { recordGuildJoin } = require("./services/graphStatsService");
const { createAutoUpdateService } = require("./services/autoUpdateService");
const { createAiSlashCommand } = require("./commands/aiSlashCommand");
const { createSearchCommand } = require("./commands/searchCommand");
const { createMediaDescriber } = require("./ai/mediaDescriber");
const { createDefaultSkillRegistry } = require("./ai/skills");
const { runSkillLoop } = require("./ai/skills/skillRunner");
const { versionCooldown } = require("./commands/versionCommand");
const { pruneSummarizeCooldownStore } = require("./services/summarizeService");
const { createAdminBot, createAdminInteractionHandler } = require("./discord/adminBot");

const {
  shouldBuildMemberFactsContext,
  shouldIncludeAuthorFactsTarget,
  buildMemberFactsBlock,
  buildAuthorMemberFactsTarget,
  extractAskedMemberTargets,
  isMemberFactsRequestText,
  buildMemberFactsFallbackText,
  isMemberFactsAnswerConfident,
} = require("./ai/memberFacts");

const {
  sanitizeAiOutput,
  stripOutputControlChars,
  stripModelThinking,
  buildSanitizedFallbackText,
  collapseRepetitiveLines,
  looksLikeNoResponseNeeded,
} = require("./ai/outputSanitizer");

const {
  detectReplyLanguage,
  shouldRetryForLocaleMismatch,
  normalizeLocale,
  getLocalizedAttachmentNotice,
} = require("./ai/localeGuard");

const { createAttachmentContextBuilder } = require("./ai/attachmentContext");
const { geminiMediaAnalyze } = require("./services/geminiMediaService");

const { getExactQuickReply } = require("./ai/quickReplies");
const { computeAiChatTimeoutMs } = require("./ai/timeoutPolicy");
const { chunkLines } = require("./utils/text");
const {
  DISCORD_TOKEN: RUNTIME_DISCORD_TOKEN,
  GEMINI_API_KEY,
  ADMIN_BOT_TOKEN,
  CREATOR_USER_ID,
  EXEMPT_USER_ID,
  GROQ_KEY_QUEUE_TOKEN,
  HF_KEY_QUEUE_TOKEN,
  GROQ_KEY_QUEUE_POLL_MS,
  HF_KEY_QUEUE_POLL_MS,
  GROQ_API_KEY: RUNTIME_GROQ_API_KEY_CFG,
  HUGGINGFACE_API_KEY: RUNTIME_HUGGINGFACE_API_KEY_CFG,
  GROQ_CHAT_MODEL: RUNTIME_GROQ_CHAT_MODEL_CFG,
  HUGGINGFACE_CHAT_MODEL: RUNTIME_HUGGINGFACE_CHAT_MODEL_CFG,
  BOT_TIMEZONE: RUNTIME_BOT_TIMEZONE,
  AI_FALLBACK_REPLY_TEXT: RUNTIME_AI_FALLBACK_REPLY_TEXT,
  AI_FORCE_VISIBLE_REPLY: RUNTIME_AI_FORCE_VISIBLE_REPLY,
  AI_RATE_LIMIT_PER_MINUTE: RUNTIME_AI_RATE_LIMIT_PER_MINUTE,
  AI_RATE_LIMIT_PING_ONLY_PER_MINUTE: RUNTIME_AI_RATE_LIMIT_PING_ONLY_PER_MINUTE,
} = require("./services/runtimeConfig");

const { isCreatorBypassUser } = require("./utils/creatorBypass");
const DEFAULT_PREFIX = "s.";
const DEFAULT_AI_RANDOM_TRIGGER_PERCENT = 0.5;
const MAX_AI_RANDOM_TRIGGER_PERCENT = 10;
const DEFAULT_AI_LOW_NOISE_THRESHOLD = 5;
const MAX_AI_LOW_NOISE_THRESHOLD = 25;
const API_LIST_PANEL_TTL_MS = 10 * 60 * 1000;
const BOT_TIMEZONE = RUNTIME_BOT_TIMEZONE || "Asia/Jakarta";
const FALLBACK_AI_REPLY_TEXT = RUNTIME_AI_FALLBACK_REPLY_TEXT || "i glitched lol say it again";
const AI_FORCE_VISIBLE_REPLY = RUNTIME_AI_FORCE_VISIBLE_REPLY ?? true;
const AI_RATE_LIMIT_PER_MINUTE = RUNTIME_AI_RATE_LIMIT_PER_MINUTE || 30;
const AI_RATE_LIMIT_PING_ONLY_PER_MINUTE = RUNTIME_AI_RATE_LIMIT_PING_ONLY_PER_MINUTE || 6;
const RUNTIME_GROQ_CHAT_MODEL = RUNTIME_GROQ_CHAT_MODEL_CFG || "";
const RUNTIME_HUGGINGFACE_CHAT_MODEL = RUNTIME_HUGGINGFACE_CHAT_MODEL_CFG || "";
const DISCORD_TOKEN = RUNTIME_DISCORD_TOKEN || process.env.DISCORD_TOKEN || "";
const RUNTIME_GROQ_API_KEY = RUNTIME_GROQ_API_KEY_CFG || process.env.GROQ_API_KEY || "";
const RUNTIME_HUGGINGFACE_API_KEY = RUNTIME_HUGGINGFACE_API_KEY_CFG || process.env.HUGGINGFACE_API_KEY || "";

function isCreator(userId) {
  return isCreatorBypassUser(userId, CREATOR_USER_ID);
}

function clampRandomTriggerPercent(value, fallback = DEFAULT_AI_RANDOM_TRIGGER_PERCENT) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return Math.max(0, Math.min(MAX_AI_RANDOM_TRIGGER_PERCENT, Number(fallback) || 0));
  }
  return Math.max(0, Math.min(MAX_AI_RANDOM_TRIGGER_PERCENT, parsed));
}

function formatPercent(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return "0%";
  return `${num.toFixed(1).replace(/\.0$/, "")}%`;
}

function getRandomTriggerPercentForGuild(guildCfg = {}) {
  const raw = guildCfg?.aiRandomTriggerPercent;
  if (raw === undefined || raw === null || raw === "") {
    return DEFAULT_AI_RANDOM_TRIGGER_PERCENT;
  }
  return clampRandomTriggerPercent(raw, DEFAULT_AI_RANDOM_TRIGGER_PERCENT);
}

function getRandomTriggerProbabilityForGuild(guildCfg = {}) {
  return getRandomTriggerPercentForGuild(guildCfg) / 100;
}

function clampLowNoiseThreshold(value, fallback = DEFAULT_AI_LOW_NOISE_THRESHOLD) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return Math.max(0, Math.min(MAX_AI_LOW_NOISE_THRESHOLD, Number(fallback) || 0));
  }
  return Math.max(0, Math.min(MAX_AI_LOW_NOISE_THRESHOLD, parsed));
}

function getLowNoiseThresholdForGuild(guildCfg = {}) {
  const raw = guildCfg?.aiBusyChannelThreshold;
  if (raw === undefined || raw === null || raw === '') {
    return DEFAULT_AI_LOW_NOISE_THRESHOLD;
  }
  return clampLowNoiseThreshold(raw, DEFAULT_AI_LOW_NOISE_THRESHOLD);
}

function withReplyPingAllowedMentions(allowedMentions = {}) {
  return {
    ...(allowedMentions && typeof allowedMentions === "object" ? allowedMentions : {}),
    repliedUser: true,
  };
}

function normalizeReplyPayload(payload = {}) {
  if (typeof payload === "string") {
    const safeContent = payload.length > 2000 ? `${payload.slice(0, 1997)}...` : payload;
    return {
      content: safeContent,
      allowedMentions: withReplyPingAllowedMentions(),
    };
  }
  const rawContent = payload?.content;
  const safeContent = typeof rawContent === "string" && rawContent.length > 2000
    ? `${rawContent.slice(0, 1997)}...`
    : rawContent;
  return {
    ...(payload && typeof payload === "object" ? payload : {}),
    content: safeContent,
    allowedMentions: withReplyPingAllowedMentions(payload?.allowedMentions),
  };
}

function allowedMentionsSafe() {
  return { parse: [] };
}

function allowedMentionsAiSafe() {
  return { parse: [] };
}

function allowedMentionsAiReplyPing() {
  return { parse: [], repliedUser: true };
}

function allowedMentionsCommandReply() {
  return defaultCommandAllowedMentions();
}

const NO_EMBED_PERM_MESSAGE = "I don't have permission to send embeds in this channel.";

async function safeReply(message, payload) {
  if (!message || typeof message.reply !== "function") return null;
  let normalized = normalizeReplyPayload(payload);
  const me = message.guild?.members?.me || message.client?.user;
  if (normalized?.embeds && Array.isArray(normalized.embeds) && normalized.embeds.length > 0) {
    if (!hasEmbedLinksPermission(message.channel, me)) {
      const originalContent = normalized.content ? String(normalized.content) : '';
      normalized = {
        ...normalized,
        embeds: [],
        content: originalContent ? `${originalContent}\n\n*${NO_EMBED_PERM_MESSAGE}*` : NO_EMBED_PERM_MESSAGE,
      };
    }
  }
  try {
    return await message.reply(normalized);
  } catch (err) {
    if (err?.code === 50035 || err?.code === 50013) {
      try {
        if (err?.code === 50013 && normalized?.embeds && normalized.embeds.length > 0) {
          const originalContent = normalized.content ? String(normalized.content) : '';
          normalized = {
            ...normalized,
            embeds: [],
            content: originalContent ? `${originalContent}\n\n*${NO_EMBED_PERM_MESSAGE}*` : NO_EMBED_PERM_MESSAGE,
          };
        }
        return await message.channel?.send?.(normalized);
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function withTimeout(promise, timeoutMs, timeoutMessage = "Operation timed out") {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function summarizeErr(err) {
  if (!err) return "unknown error";
  return err?.message || String(err);
}

function hasMediaAttachment(message) {
  if (!message?.attachments || message.attachments.size === 0) return false;
  return message.attachments.some((att) => {
    const ct = String(att?.contentType || "").toLowerCase();
    return ct.startsWith("image/") || ct.startsWith("video/") || ct.startsWith("audio/");
  });
}

function isLikelyModerationCommandText(text = "") {
  const raw = String(text || "").trim().toLowerCase();
  if (!raw.startsWith(DEFAULT_PREFIX)) return false;
  const cmd = raw.slice(DEFAULT_PREFIX.length).split(/\s+/)[0];
  const modCmds = new Set([
    "setprefix", "setlogchannel", "honeypot", "attachments",
    "knowledge", "autorespond", "setrandomtrigger", "disable",
    "blacklist", "bl", "unblacklist", "airouting", "ar", "addapi",
    "lsapi", "rmgq", "rmhf", "rmcb", "setgq", "setcb", "sethf",
    "botupdate", "reload",
  ]);
  return modCmds.has(cmd);
}

function isUserAiBlacklisted(configOrUserId, guildCfgOrConfig = {}, userIdOrUndefined) {
  let config;
  let guildCfg;
  let userId;

  if (typeof configOrUserId === 'object' && configOrUserId !== null) {
    config = configOrUserId;
    guildCfg = (typeof guildCfgOrConfig === 'object' && guildCfgOrConfig !== null) ? guildCfgOrConfig : {};
    userId = userIdOrUndefined;
  } else {
    userId = configOrUserId;
    if (typeof userIdOrUndefined === 'object' && userIdOrUndefined !== null) {
      guildCfg = (typeof guildCfgOrConfig === 'object' && guildCfgOrConfig !== null) ? guildCfgOrConfig : {};
      config = userIdOrUndefined;
    } else {
      config = (typeof guildCfgOrConfig === 'object' && guildCfgOrConfig !== null) ? guildCfgOrConfig : {};
      guildCfg = {};
    }
  }

  const id = String(userId || '').trim();
  if (!id) return false;

  const now = Date.now();

  const checkList = (list, expiryMap) => {
    if (!Array.isArray(list) || list.length === 0) return false;
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (!entry) continue;
      let entryId;
      let entryExpiry = null;

      if (typeof entry === 'string') {
        entryId = entry.trim();
      } else if (typeof entry === 'object') {
        const rawId = entry.id !== undefined && entry.id !== null ? entry.id : entry.userId;
        entryId = typeof rawId === 'bigint' ? rawId.toString() : String(rawId || '').trim();
        const rawExp = entry.expiry !== undefined ? entry.expiry : entry.expiresAt;
        if (rawExp !== undefined && Number.isFinite(Number(rawExp))) {
          entryExpiry = Number(rawExp);
        }
      } else if (typeof entry === 'bigint') {
        entryId = entry.toString();
      } else {
        entryId = String(entry).trim();
      }

      if (entryId === id) {
        const rawExp = expiryMap?.[id] || entryExpiry || 0;
        const expiryTs = Number(rawExp || 0);
        if (!expiryTs || expiryTs > now) {
          return true;
        }
      }
    }
    return false;
  };

  if (checkList(config?.aiBlacklistUserIds, config?.aiBlacklistExpiry)) return true;
  if (checkList(config?.aiBlacklistedUsers, config?.aiBlacklistExpiry)) return true;
  if (checkList(guildCfg?.aiBlacklistUserIds, guildCfg?.aiBlacklistExpiry)) return true;
  if (checkList(guildCfg?.aiBlacklistedUsers, guildCfg?.aiBlacklistExpiry)) return true;

  return false;
}

function addToUserBucket(buckets, userId, now = Date.now(), optionsOrWindowMs = 60_000) {
  const id = String(userId || "").trim();
  if (!id) return { ok: true, count: 0, limit: 30, halfwayReached: false };

  const limit = typeof optionsOrWindowMs === "object" && optionsOrWindowMs !== null
    ? (Number(optionsOrWindowMs.limit) || 30)
    : 30;

  const windowMs = typeof optionsOrWindowMs === "object" && optionsOrWindowMs !== null
    ? (Number(optionsOrWindowMs.windowMs) || 60_000)
    : (Number(optionsOrWindowMs) || 60_000);

  const existing = buckets.get(id) || [];
  const valid = existing.filter((t) => now - t < windowMs);
  valid.push(now);
  buckets.set(id, valid);

  const count = valid.length;
  const ok = count <= limit;
  const halfwayReached = count === Math.floor(limit / 2);

  return {
    ok,
    count,
    limit,
    halfwayReached,
  };
}

function pruneRateLimitBuckets(buckets, maxAgeMs = 60_000) {
  if (!buckets || typeof buckets.entries !== 'function') return;
  const now = Date.now();
  for (const [userId, timestamps] of buckets.entries()) {
    if (!Array.isArray(timestamps)) {
      buckets.delete(userId);
      continue;
    }
    const valid = timestamps.filter((t) => now - t < maxAgeMs);
    if (valid.length === 0) {
      buckets.delete(userId);
    } else if (valid.length !== timestamps.length) {
      buckets.set(userId, valid);
    }
  }
}

function pruneProviderOutages(outages, maxAgeMs = 300_000) {
  if (!outages || typeof outages.entries !== 'function') return;
  const now = Date.now();
  for (const [guildId, entry] of outages.entries()) {
    if (!entry || typeof entry !== 'object') {
      outages.delete(guildId);
      continue;
    }
    const lastUpdated = Number(entry.lastUpdated || entry.updatedAt || 0);
    if (lastUpdated && now - lastUpdated > maxAgeMs) {
      outages.delete(guildId);
    }
  }
}

function isAbortedError(err) {
  return err?.name === "AbortError" || err?.code === "ABORT_ERR" || /aborted/i.test(err?.message || "");
}

function isGroqCreditDepletedError(err) {
  const body = String(err?.body || err?.message || "").toLowerCase();
  const status = Number(err?.status);
  return (
    status === 402 ||
    body.includes("insufficient_quota") ||
    body.includes("credit") ||
    body.includes("rate_limit_exceeded") ||
    body.includes("insufficient_credits") ||
    body.includes("quota_exceeded") ||
    body.includes("resource_exhausted") ||
    body.includes("billing") ||
    body.includes("balance") ||
    body.includes("payment_required")
  );
}

function isGroqOrganizationRestrictedError(err) {
  const body = String(err?.body || err?.message || "").toLowerCase();
  const status = Number(err?.status);
  return (
    body.includes("organization_restricted") ||
    body.includes("access_restricted") ||
    body.includes("access restricted") ||
    body.includes("account_restricted") ||
    body.includes("restricted_key") ||
    body.includes("key_restricted") ||
    (status === 400 && (body.includes("restricted") || body.includes("banned"))) ||
    (status === 403 && (body.includes("restricted") || body.includes("banned") || body.includes("organization")))
  );
}

function isGroqServiceUnavailableError(err) {
  const status = Number(err?.status);
  if (status !== 503) return false;
  const body = String(err?.body || err?.message || "").toLowerCase();
  if (body.includes("over capacity")) return false;
  return body.includes("service unavailable") || body.includes("groqstatus.com");
}

function resolveCreatorId(config) {
  return String(CREATOR_USER_ID || config?.creatorUserId || "");
}

function describeAlertGuild(guild) {
  if (!guild?.name && !guild?.id) return "";
  return guild?.id ? `${guild.name || "unknown"} (${guild.id})` : guild.name;
}

async function sendCreatorDm(client, config, content) {
  const creatorId = resolveCreatorId(config);
  if (!client?.users?.fetch || !creatorId) return false;
  try {
    const user = await client.users.fetch(creatorId).catch(() => null);
    if (!user) return false;
    const target = user.dmChannel || (typeof user.createDM === "function" ? await user.createDM().catch(() => null) : null) || user;
    if (typeof target?.send !== "function") return false;
    const sent = await target
      .send({ content: String(content || "").slice(0, 2000), allowedMentions: { parse: [] } })
      .catch((err) => {
        console.error("Creator DM alert failed");
        return null;
      });
    return !!sent;
  } catch (e) {
    console.error("Creator DM alert crashed:", e?.message || e);
    return false;
  }
}

function splitAlertArgs(client, configOrPayload, maybePayload, payloadKeys) {
  const looksLikePayload = configOrPayload && payloadKeys.some((key) => configOrPayload[key] !== undefined);
  if (looksLikePayload) return { config: client?.__config || null, payload: configOrPayload };
  return { config: configOrPayload, payload: maybePayload || {} };
}

async function dmCreatorAlert(client, configOrPayload, maybePayload = {}) {
  const { config, payload } = splitAlertArgs(client, configOrPayload, maybePayload, ["text", "guild"]);
  const where = describeAlertGuild(payload?.guild);
  const lines = [
    `**Goose alert:** ${String(payload?.text || "").trim() || "(no details)"}`,
    where ? `Server: ${where}` : "",
    `Time: <t:${Math.floor(Date.now() / 1000)}:F>`,
  ].filter(Boolean);
  return sendCreatorDm(client, config, lines.join("\n"));
}

async function notifyAiRateLimitHalfway(client, configOrPayload, maybePayload = {}) {
  const { config, payload } = splitAlertArgs(client, configOrPayload, maybePayload, ["message"]);
  const { message, count, limit } = payload || {};
  if (!message?.guild) return false;
  const channelText = message.channel?.id ? ` in channel ${message.channel.id}` : "";
  const text = `AI rate limit halfway: ${message.author?.tag || "user"} (${message.author?.id}) reached ${count}/${limit}${channelText}`;
  return dmCreatorAlert(client, config, { guild: message.guild, text });
}

const CREATOR_ALERT_REASONS = {
  depleted: "ran out of credits",
  rate_limited: "is rate limited",
  rate_limit: "is rate limited",
  restricted: "was restricted by the provider",
  insufficient_permissions: "has insufficient permissions",
};

async function notifyCreatorLowCredits(client, configOrPayload, maybePayload = {}) {
  const { config, payload } = splitAlertArgs(client, configOrPayload, maybePayload, [
    "keyMasked", "keyRaw", "guild", "reason", "provider",
  ]);
  const { guild, keyMasked, reason = "depleted", provider = "" } = payload || {};
  const where = describeAlertGuild(guild);
  const lines = [
    `**API key alert:** ${provider ? `${provider} ` : ""}key ${CREATOR_ALERT_REASONS[reason] || reason}`,
    keyMasked ? `Key: \`${keyMasked}\`` : "",
    where ? `Server: ${where}` : "",
    `Time: <t:${Math.floor(Date.now() / 1000)}:F>`,
  ].filter(Boolean);
  const delivered = await sendCreatorDm(client, config, lines.join("\n"));
  if (!delivered) console.error("Creator API key alert could not be delivered by DM.");
  return delivered;
}

function stripControlChars(text) {
  if (!text) return "";
  return String(text).replace(/[\u0000-\u001F\u007F-\u009F]/g, "").trim();
}

function createBot() {
  const TOKEN = DISCORD_TOKEN;
  if (!TOKEN) {
    throw new Error("Set DISCORD_TOKEN in the environment, .env or config.json.");
  }

  const GROQ_API_KEY = RUNTIME_GROQ_API_KEY;
  const HUGGINGFACE_API_KEY = RUNTIME_HUGGINGFACE_API_KEY;

  const config = loadConfig();
  if (!config.groqKeyUsage || typeof config.groqKeyUsage !== "object" || Array.isArray(config.groqKeyUsage)) {
    config.groqKeyUsage = {};
    saveConfig(config);
  }
  if (!config.hfKeyUsage || typeof config.hfKeyUsage !== "object" || Array.isArray(config.hfKeyUsage)) {
    config.hfKeyUsage = {};
    saveConfig(config);
  }

  function parseListIndex(raw) {
    const n = parseInt(String(raw || '').trim(), 10);
    return Number.isFinite(n) && n > 0 ? n : -1;
  }

  const normalizedProviders = normalizeInferenceProviderOrder(config.aiInferenceProviders);
  if (JSON.stringify(config.aiInferenceProviders) !== JSON.stringify(normalizedProviders)) {
    config.aiInferenceProviders = normalizedProviders;
    saveConfig(config);
  }

  const aiLimits = createAiServerLimitService({ config, saveConfig });
  aiLimits.ensureLimits();

  const client = new Client({
    makeCache: Options.cacheWithLimits({
      MessageManager: 0,
      PresenceManager: 0,
      GuildMemberManager: { maxSize: 0, keepOverLimit: member => member.id === member.client.user?.id },
    }),
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.DirectMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildPresences,
    ],
    partials: [Partials.Channel],
  });
  client.__config = config;
  const dashboard = require("./services/presenceDashboard").createPresenceDashboard(config);
  client.presenceDashboard = dashboard;
  client.on("presenceUpdate", (_, presence) => dashboard.update(presence));
  const presenceTimer = setInterval(dashboard.prune, 10_000);
  presenceTimer.unref();

  const responseLeaderboard = createResponseLeaderboardService({
    client,
    config,
    saveConfig,
    timeZone: BOT_TIMEZONE,
  });

  const providerOutagesByGuild = new Map();
  const aiInFlight = new Map();
  const aiRateLimitBuckets = new Map();
  const pendingApiListPanels = new Map();
  const pendingServerInventoryPanels = new Map();
  const groqRestrictedCreatorNotified = new Set();
  const groqDepletedCounts = new Map();
  const groqDepletedCreatorNotified = new Set();

  function getProviderOutageEntry(guildId) {
    const id = String(guildId || "").trim();
    if (!id) return null;
    const existing = providerOutagesByGuild.get(id);
    if (existing) return existing;
    const entry = { replyCount: 0, channelIds: new Set(), lastUpdated: Date.now() };
    providerOutagesByGuild.set(id, entry);
    return entry;
  }

  async function recordProviderOutageReply(message, { content = FALLBACK_AI_REPLY_TEXT } = {}) {
    const replyText = String(content || "").trim() || FALLBACK_AI_REPLY_TEXT;
    if (!message?.guild?.id) {
      return safeReply(message, { content: replyText, allowedMentions: allowedMentionsAiSafe() });
    }
    const entry = getProviderOutageEntry(message.guild.id);
    if (!entry || entry.replyCount >= 3) return null;
    const channelId = String(message.channel?.id || "").trim();
    if (channelId) entry.channelIds.add(channelId);
    entry.replyCount += 1;
    entry.lastUpdated = Date.now();
    return safeReply(message, { content: replyText, allowedMentions: allowedMentionsAiSafe() });
  }

  async function notifyProviderOutageRecovered({ provider = "" } = {}) {}

  function resetProviderOutageReplies(guildId) {
    const id = String(guildId || "").trim();
    if (!id) return;
    providerOutagesByGuild.delete(id);
  }

  let presenceIndex = 0;
  function setNextPresence() {
    if (!client.user) return;
    if (config?.maintenanceEnabled) {
      client.user.setPresence({
        activities: [{
          name: `Maintenance: ${String(config.maintenanceMessage || 'Updating').trim()}`,
          type: 0,
        }],
        status: 'dnd',
      });
      return;
    }

    const guildCount = client.guilds?.cache?.size || 0;
    const defaultPrefix = config?.prefix || 's.';
    const customStatus = typeof config?.botCustomStatus === 'string'
      ? config.botCustomStatus.trim()
      : "there's only one person who coded me, the other one were fake";

    const rotatingActivities = [
      {
        name: `${guildCount} Servers`,
        type: 3, // ActivityType.Watching
      },
      {
        name: "Goose",
        type: 3, // ActivityType.Watching
      },
      {
        name: `${defaultPrefix}help`,
        type: 2, // ActivityType.Listening
      },
    ];

    const currentActivity = rotatingActivities[presenceIndex % rotatingActivities.length];
    presenceIndex = (presenceIndex + 1) % rotatingActivities.length;

    const activities = [];
    if (customStatus) {
      activities.push({
        name: 'Custom Status',
        state: customStatus,
        type: 4, // ActivityType.Custom
      });
    }
    if (currentActivity) {
      activities.push(currentActivity);
    }

    client.user.setPresence({
      activities,
      status: 'online',
    });
  }

  const replyTargetTracker = createReplyTargetTracker();

  function trackBotMessage(sentMessage, meta = {}) {
    if (!sentMessage?.id) return;
    replyTargetTracker.markBotMessageSent(sentMessage.id, meta);
  }

  async function safeReplyTracked(message, payload, meta = {}) {
    const sent = await safeReply(message, payload);
    if (sent) trackBotMessage(sent, meta);
    return sent;
  }

  async function fetchReferenceMessage(message) {
    const ref = message?.reference;
    if (!ref?.messageId) return null;
    try {
      const channel = ref.channelId === message.channelId
        ? message.channel
        : await client.channels.fetch(ref.channelId).catch(() => null);
      if (!channel?.messages?.fetch) return null;
      return await channel.messages.fetch(ref.messageId).catch(() => null);
    } catch {
      return null;
    }
  }

  const MAX_REPLY_CHAIN_DEPTH = 5;

  function formatMessageForContext(m) {
    const tag = m?.author?.tag || m?.author?.username || "";
    const body = String(m?.content || "");
    if (!body.trim() && m?.attachments?.size > 0) {
      return tag ? `${tag}: [attachment]`.trim() : "[attachment]";
    }
    return tag ? `${tag}: ${body}`.trim() : body;
  }

  async function fetchReplyChain(message, maxDepth = MAX_REPLY_CHAIN_DEPTH) {
    const chain = [];
    let current = message;
    for (let hop = 0; hop < maxDepth; hop += 1) {
      const ref = current?.reference;
      if (!ref?.messageId) break;
      let parent = null;
      try {
        const currentChanId = current?.channelId || current?.channel?.id || message?.channelId || message?.channel?.id;
        const targetChanId = ref.channelId || currentChanId;
        const channel =
          (!ref.channelId || targetChanId === currentChanId)
            ? (current.channel || message.channel)
            : ((await client.channels.fetch(targetChanId).catch(() => null)) || current.channel || message.channel);
        if (!channel?.messages?.fetch) break;
        parent = await channel.messages.fetch(ref.messageId).catch(() => null);
      } catch {
        break;
      }
      if (!parent) break;
      chain.push({
        id: parent.id,
        channelId: parent.channelId || channel?.id,
        author: parent.author
          ? {
              id: String(parent.author.id || ""),
              tag: parent.author.tag || parent.author.username || "unknown",
              bot: !!parent.author.bot,
            }
          : null,
        member: parent.member
          ? {
              displayName: parent.member.displayName || parent.author?.globalName || parent.author?.username || "",
            }
          : null,
        content: String(parent.content || ""),
        attachments: { size: parent.attachments?.size || 0 },
        stickers: { size: parent.stickers?.size || 0 },
        embeds: Array.isArray(parent.embeds) ? parent.embeds : [],
      });
      current = parent;
    }
    return chain;
  }

  async function processExpiredTempBans() {}

  async function getGuildInviteUrl(guild) {
    if (!guild) return null;
    try {
      const channels = await guild.channels.fetch().catch(() => null);
      const textChannel = channels?.find((c) => c?.isTextBased?.() && c?.permissionsFor?.(guild.members.me)?.has('CreateInstantInvite'));
      if (textChannel) {
        const invite = await textChannel.createInvite({ maxAge: 86400, maxUses: 1 }).catch(() => null);
        return invite?.url || null;
      }
    } catch {
      return null;
    }
    return null;
  }

  async function deliverServerInventory(optionsOrUser) {
    const targetUser = optionsOrUser?.send
      ? optionsOrUser
      : optionsOrUser?.requester || optionsOrUser?.user || optionsOrUser?.author || null;
    const includeInvites = Boolean(optionsOrUser?.includeInvites);
    const fallbackChannel = optionsOrUser?.fallbackChannel || null;

    if (!targetUser && !fallbackChannel) {
      return { ok: false, via: null };
    }

    const guildList = Array.from(client.guilds?.cache?.values() || []);
    if (guildList.length === 0) {
      if (targetUser?.send) {
        try {
          await targetUser.send({ content: 'No servers' });
          return { ok: true, via: 'dm' };
        } catch {}
      }
      return { ok: false, via: null };
    }

    const lines = [];
    for (const g of guildList) {
      let line = `• ${g.name} (${g.id}) - ${g.memberCount || 0} members`;
      if (includeInvites) {
        const inviteUrl = await getGuildInviteUrl(g).catch(() => null);
        if (inviteUrl) line += ` - ${inviteUrl}`;
      }
      lines.push(line);
    }

    const chunks = [];
    let current = '';
    for (const line of lines) {
      if (current.length + line.length + 1 > 1900) {
        if (current) chunks.push(current);
        current = line;
      } else {
        current = current ? `${current}\n${line}` : line;
      }
    }
    if (current) chunks.push(current);

    if (targetUser?.send) {
      try {
        for (const chunk of chunks) {
          await targetUser.send({ content: chunk });
        }
        return { ok: true, via: 'dm' };
      } catch {}
    }

    return { ok: false, via: null };
  }

  async function onGuildCreate(guild) {
    if (!guild) return;
    console.log(`[guild join] Joined ${guild.name} (${guild.id})`);
    const exitList = Array.isArray(config.exitGuildIds) ? config.exitGuildIds : [];
    if (exitList.includes(guild.id)) {
      console.log(`[guild join] Server ${guild.id} is in exit list, leaving...`);
      await guild.leave().catch(() => {});
      return;
    }

    if (hasBeenWelcomed(guild.id)) {
      console.log(`[guild join] ${guild.name} already welcomed, skipping notice`);
    } else {
      const notice = await sendGuildJoinNotice(guild);
      if (notice) markWelcomed(guild.id);
      recordGuildJoin();
      console.log(
        notice
          ? `[guild join] Posted setup notice in ${guild.name}`
          : `[guild join] No channel available for a setup notice in ${guild.name}`,
      );
    }

    await registerGuildSlashCommands({
      token: DISCORD_TOKEN,
      client,
      guildId: guild.id,
      commands: slashCommands,
    })
      .then((ok) => console.log(`[guild join] Guild commands registered in ${guild.name}: ${ok}`))
      .catch((err) => console.error(`[guild join] Guild command registration failed in ${guild.name}:`, err?.message || err));
  }

  const slashCommands = buildSlashCommands({ includeAdminCommands: !ADMIN_BOT_TOKEN });
  let onMessageCreate;
  let onInteractionCreate;
  let onAdminInteraction;
  let pruneAiSlashSessions = () => {};
  let forgetAiSessions;
  let onReady;
  let inferenceSubsystem;
  let pollGroqKeyQueue = () => {};
  let pollHfKeyQueue = () => {};

  function initSubsystems() {
    const { createMentionReviewSubsystem } = require("./discord/mentionReviewSubsystem");
    const { createSayDraftSubsystem } = require("./discord/sayDraftSubsystem");
    const { createInferenceProviderSubsystem } = require("./services/inferenceProviderSubsystem");
    const { createAiChatHandler } = require("./ai/createAiChatHandler");
    const { createChatOrchestrator } = require("./ai/chatOrchestrator");
    const { createAiInferenceHelper } = require("./services/aiInferenceHelper");
    const { createMessageCreateHandler } = require("./discord/messageCreateHandler");
    const { createInteractionCreateHandler } = require("./discord/interactionCreateHandler");

    const mentionReviewSubsystem = createMentionReviewSubsystem({
      client,
      config,
      getGuildConfig,
      saveConfig,
      toEmbedFieldValue,
      buildModLogEmbed,
      sendLogEmbed,
      safeReply,
      allowedMentionsSafe,
      allowedMentionsAiReplyPing,
      allowedMentionsApproved,
      detectDangerousMentions,
      hasModPermission,
      CREATOR_USER_ID,
      buildMentionReviewRow,
      buildMentionReviewEmbedForScope,
    });

    const sayDraftSubsystem = createSayDraftSubsystem({
      client,
      config,
      saveConfig,
      toEmbedFieldValue,
      buildModLogEmbed,
      sendLogEmbed,
      safeReply,
      allowedMentionsSafe,
      sendWithMentionReview: mentionReviewSubsystem.sendWithMentionReview,
    });

    const sendWithMentionReview = mentionReviewSubsystem.sendWithMentionReview;

    inferenceSubsystem = createInferenceProviderSubsystem({
      config,
      saveConfig,
      client,
      ActionRowBuilder,
      ButtonBuilder,
      ButtonStyle,
      StringSelectMenuBuilder,
      GROQ_API_KEY: GROQ_API_KEY,
        HUGGINGFACE_API_KEY: HUGGINGFACE_API_KEY,
      RUNTIME_GROQ_CHAT_MODEL,
        RUNTIME_HUGGINGFACE_CHAT_MODEL,
      GROQ_RATE_LIMIT_FALLBACK_MS: 30_000,
      resolveGroqRetryAfterMs,
      isGroqRateLimitError,
      isGroqOrganizationRestrictedError: isGroqOrganizationRestrictedErrorImport || isGroqOrganizationRestrictedError,
      isGroqServiceUnavailableError: isGroqServiceUnavailableErrorImport || isGroqServiceUnavailableError,
      parseRetryAfterMsFromText: () => 0,
      maskApiKey,
      notifyCreatorLowCredits: (cOrP, maybeP) =>
        notifyCreatorLowCredits(client, config, maybeP !== undefined ? maybeP : cOrP),
      groqRestrictedCreatorNotified,
      groqDepletedCounts,
      groqDepletedCreatorNotified,
      peekGroqKey,
      peekGroqKeysBatch,
      removeGroqKeyById,
      peekHfKey,
      peekHfKeysBatch,
      removeHfKeyById,
    });

    pollGroqKeyQueue = inferenceSubsystem.pollGroqKeyQueue;
    pollHfKeyQueue = inferenceSubsystem.pollHfKeyQueue;

    const {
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
      formatRetryAfterHuman,
    } = inferenceSubsystem;

    const handleAiChat = createAiChatHandler({
      config,
      client,
      aiInFlight,
      aiLimits,
      aiRateLimitBuckets,
      addToUserBucket,
      allowedMentionsAiReplyPing,
      allowedMentionsAiSafe,
      allowedMentionsSafe,
      allowedMentionsApproved: allowedMentionsSafe,
      allowedMentionsCommandReply,
      buildAiMentionTargetMap: () => new Map(),
      buildAiSystemPrompt,
      buildAuthorMemberFactsTarget,
      buildExecutorStatusFallbackText,
      buildLanguageLockSystemPrompt,
      buildMemberFactsBlock,
      buildMemberFactsFallbackText,
      buildModLogEmbed,
      buildRawAiSystemPrompt,
      buildSanitizedFallbackText,
      buildStrictSystemPrompt,
      buildVisibleChannelsBlock: () => '',
      buildAttachmentContext: createAttachmentContextBuilder({
        extractCustomEmojiTokens: () => [],
        extractUnicodeEmojiTokens: () => [],
      }),
        clearGroqKeyRateLimitIfExpired,
      clearHfKeyRateLimitIfExpired,
      clearGeminiKeyRateLimitIfExpired,
      collapseRepetitiveLines,
      computeAiChatTimeoutMs,
      computeDynamicTemperature,
      convertKnownUsernamesToMentions: (text) => ({ text, userIds: [] }),
      detectDangerousMentions,
      detectReplyLanguage,
        dropGeminiManagedKey,
      dropGroqManagedKey,
      dropHfManagedKey,
        ensureGroqUsageRecord,
      ensureHfUsageRecord,
      ensureGeminiUsageRecord,
      extractAskedMemberTargets,
      extractUrls,
      extractWebSearchQuery,
      fetchAllExploits,
      buildExecutorTrackerSummary,
      fetchWebPageText,
      fetchReplyChain,
      formatMemberFactsLine: () => '',
      formatMessageForContext,
      formatRetryAfterHuman,
      formatUsageTimestamp,
        getExactQuickReply,
      getGroqKeyPoolWithAvailability,
      getHfKeyPoolWithAvailability,
      getGeminiKeyPoolWithAvailability,
      getGuildConfig,
      getLocalizedAttachmentNotice,
      groqChatCompletion,
      groqImageCaption,
      groqImageOcr,
        huggingfaceChatCompletion,
      huggingfaceImageCaption,
      huggingfaceImageOcr,
      geminiChatCompletion,
      geminiMediaAnalyze,
      buildAllGroqKeysCoolingError,
        buildAllHfKeysCoolingError,
      buildAllGeminiKeysCoolingError,
      getRandomTriggerPercentForGuild,
      getRandomTriggerProbabilityForGuild,
      getLowNoiseThresholdForGuild,
      clampLowNoiseThreshold,
      DEFAULT_AI_LOW_NOISE_THRESHOLD,
      MAX_AI_LOW_NOISE_THRESHOLD,
      handleGroqRestrictedKey,
      hasCreatorWhitelistAccess,
      hasMediaAttachment,
      hasModPermission,
      isAbortedError,
      isCreator,
      isExecutorQuestionText,
      isExecutorStatusAnswerConfident,
      isExecutorStatusFactRequestText,
      isGroqCreditDepletedError,
      isGroqOrganizationRestrictedError,
      isGroqRateLimitError,
      isGroqServiceUnavailableError,
      looksLikeNoResponseNeeded,
      isLikelyModerationCommandText,
      isMemberFactsAnswerConfident,
      isMemberFactsRequestText,
      isUserAiBlacklisted,
          markGeminiInferenceUsage,
      markGeminiKeyRateLimited,
      markGroqInferenceUsage,
      markGroqKeyRateLimited,
      markHfInferenceUsage,
      markHfKeyRateLimited,
      normalizeAiStyle: (text) => String(text || '').trim(),
      normalizeInferenceProviderOrder,
      normalizeLocale,
      notifyAiRateLimitHalfway: (payload) => notifyAiRateLimitHalfway(client, config, payload),
      notifyCreatorLowCredits: (cOrP, maybeP) =>
        notifyCreatorLowCredits(client, config, maybeP !== undefined ? maybeP : cOrP),
      peekGroqKeysBatch,
      peekHfKeysBatch,
      performWebSearch,
      groqDepletedCounts,
      groqDepletedCreatorNotified,
        readGroqUsageStats,
      readHfUsageStats,
      readGeminiUsageStats,
      replyTargetTracker,
        resolveGroqChatModels,
      resolveGroqOcrModels,
      resolveHfChatModels,
      resolveHfOcrModels,
      resolveGeminiChatModels,
      resolveInferenceProviders,
      DEFAULT_GEMINI_MODEL,
      GEMINI_API_KEY,
      GROQ_API_KEY: GROQ_API_KEY,
        HUGGINGFACE_API_KEY: HUGGINGFACE_API_KEY,
      DEFAULT_PREFIX,
      FALLBACK_AI_REPLY_TEXT,
      AI_FORCE_VISIBLE_REPLY,
      AI_RATE_LIMIT_PER_MINUTE,
      AI_RATE_LIMIT_PING_ONLY_PER_MINUTE,
      BOT_TIMEZONE,
      CREATOR_USER_ID,
      recordProviderOutageReply,
      safeReply,
      safeReplyTracked,
      sanitizeAiOutput,
      selectAdaptiveFallbackContext: () => [],
      sendAiReplyGuaranteed,
      sendLogEmbed,
      sendWithMentionReview,
      shouldBuildMemberFactsContext,
      shouldIncludeAuthorFactsTarget,
      shouldRetryForLocaleMismatch,
      startTyping: (channel) => {
        if (typeof channel?.sendTyping === 'function') {
          channel.sendTyping().catch(() => {});
        }
        return () => {};
      },
      stripControlChars,
      stripModelThinking,
      stripOutputControlChars,
      summarizeErr,
      toEmbedFieldValue,
      trackBotMessage,
      withTimeout,
      recordAiResponse: responseLeaderboard.recordResponse,
      logErrorToGlobalLog,
    });

    const runAiChat = createChatOrchestrator({
      execute: handleAiChat,
      onError: async (err, { message } = {}) => {
        console.error("[handleAiChat] unhandled error");
        logErrorToGlobalLog({ client, config, error: err, context: "ai-chat-unhandled", source: "aiChat" }).catch(() => {});
        if (AI_FORCE_VISIBLE_REPLY && message) {
          await safeReplyTracked(
            message,
            {
              content: FALLBACK_AI_REPLY_TEXT,
              allowedMentions: allowedMentionsSafe(),
            },
            "ai-unhandled-fallback",
          );
        }
      },
    });

    const { callAiInference } = createAiInferenceHelper({
      config,
      GROQ_API_KEY,
        HUGGINGFACE_API_KEY,
      GEMINI_API_KEY,
      DEFAULT_GEMINI_MODEL,
      getGroqKeyPoolWithAvailability,
        getHfKeyPoolWithAvailability,
      getGeminiKeyPoolWithAvailability,
      geminiChatCompletion,
      peekGroqKeysBatch,
      peekHfKeysBatch,
      resolveGroqChatModels,
        resolveHfChatModels,
      resolveGeminiChatModels,
      resolveInferenceProviders,
      RUNTIME_GROQ_CHAT_MODEL,
        RUNTIME_HUGGINGFACE_CHAT_MODEL,
    });

    onMessageCreate = createMessageCreateHandler({
      client,
      trackBotMessage,
      getGuildConfig,
      config,
      DEFAULT_PREFIX,
      EXEMPT_USER_ID,
      buildModLogEmbed,
      toEmbedFieldValue,
      sendLogEmbed,
      getExactQuickReply,
      safeReplyTracked,
      allowedMentionsSafe: allowedMentionsCommandReply,
      handleAiMessageTriggers,
      runAiChat,
      callAiInference,
      replyTargetTracker,
      fetchReferenceMessage,
      detectDangerousMentions,
      hasMediaAttachment,
      getRandomTriggerProbabilityForGuild,
      isLikelyModerationCommandText,
      isUserAiBlacklisted,
      aiRateLimitBuckets,
      addToUserBucket,
      hasModPermission,
      AI_RATE_LIMIT_PER_MINUTE,
      AI_RATE_LIMIT_PING_ONLY_PER_MINUTE,
      hasCreatorWhitelistAccess,
      pickRoast,
      safeReply,
      parseUserIdToken,
      allowedMentionsAiSafe,
      neutralizeMentions,
      saveConfig,
      dmHelp,
      buildHelpText,
      buildHelpEmbeds,
      CREATOR_USER_ID,
      resolveInferenceProviders,
      maskApiKey,
      ensureGroqUsageRecord,
      groqRestrictedCreatorNotified,
      parseListIndex,
      dropGroqManagedKey,
      chunkLines,
      clearGroqKeyRateLimitIfExpired,
      readGroqUsageStats,
      formatUsageTimestamp,
      formatGroqKeyAvailability,
      pendingApiListPanels,
      buildApiListPagePayload,
      fetchAvailableGroqModels,
      isGroqRateLimitError,
      formatRetryAfterHuman,
      resolveGroqRetryAfterMs,
      buildModelListPagePayload,
      resolveGroqChatModels,
      fetchAvailableGroqOcrModels,
      resolveGroqOcrModels,
      applyGroqProviders,
      applyGroqOcrProviders,
      normalizeGroqModelId,
                        ensureHfUsageRecord,
      markGroqInferenceUsage,
      ensureGeminiUsageRecord,
      clearGeminiKeyRateLimitIfExpired,
      dropGeminiManagedKey,
      readGeminiUsageStats,
      formatGeminiKeyAvailability,
        markHfInferenceUsage,
      markGeminiInferenceUsage,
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
      deliverServerInventory,
      getGuildInviteUrl,
      sayDraftSubsystem,
      handleModerationPrefixCommand,
      hasBanPermission,
      parseDurationToMs,
      parseDurationToSeconds,
      normalizeBanDeleteSeconds,
      formatDuration,
      getRandomTriggerPercentForGuild,
      clampRandomTriggerPercent,
      getLowNoiseThresholdForGuild,
      clampLowNoiseThreshold,
      formatPercent,
      DEFAULT_AI_RANDOM_TRIGGER_PERCENT,
      DEFAULT_AI_LOW_NOISE_THRESHOLD,
      MAX_AI_RANDOM_TRIGGER_PERCENT,
      MAX_AI_LOW_NOISE_THRESHOLD,
      PermissionsBitField,
      parseChannelId,
      allowedMentionsCommandReply,
      notifyProviderOutageRecovered,
      notifyAiRateLimitHalfway: (payload) => notifyAiRateLimitHalfway(client, config, payload),
      recordProviderOutageReply,
      resetProviderOutageReplies,
      setNextPresence,
      responseLeaderboard,
      autoUpdateService,
      logCommandErrorToGlobalLog,
      logErrorToGlobalLog,
      pendingServerInventoryPanels,
    });

    const executeLegacySlashCommand = async ({ interaction, commandName, args }) => {
      const fromMainClient = interaction.client === client;
      const guild = interaction.guildId
        ? (fromMainClient && interaction.guild) || await client.guilds.fetch(interaction.guildId).catch(() => null)
        : null;
      const channel = fromMainClient
        ? interaction.channel
        : (interaction.channelId ? await client.channels.fetch(interaction.channelId).catch(() => null) : null);
      const withEdit = (sent, edit) => {
        if (sent) sent.edit = edit;
        return sent;
      };
      const reply = async (payload) => {
        const normalized = typeof payload === 'string' ? { content: payload } : { ...(payload || {}) };
        if (interaction.replied) {
          const sent = await interaction.followUp(normalized).catch(() => null);
          return withEdit(sent, (next) => interaction.webhook.editMessage(sent.id, next));
        }
        if (interaction.deferred) {
          const sent = await interaction.editReply(normalized).catch(() => null);
          return withEdit(sent, (next) => interaction.editReply(next));
        }
        const sent = await interaction.reply({ ...normalized, fetchReply: true }).catch(() => null);
        return withEdit(sent, (next) => interaction.editReply(next));
      };
      const message = {
        isSlashCommand: true,
        content: `/${commandName}${args ? ` ${args}` : ''}`,
        author: interaction.user,
        member: guild ? interaction.member : null,
        guild,
        guildId: guild?.id || null,
        channel,
        client,
        id: interaction.id,
        url: '',
        createdTimestamp: interaction.createdTimestamp,
        mentions: {
          channels: { first: () => null },
          users: { first: () => null },
          roles: { first: () => null },
        },
        reply,
        delete: async () => {},
      };
      await onMessageCreate(message);
    };

    const geminiRoutedForChat = () => {
      const routing = config.aiCircumstanceRouting || {};
      const picks = [routing.shortProvider, routing.shortSecondaryProvider, routing.longProvider, routing.longSecondaryProvider]
        .map((provider) => String(provider || '').toLowerCase())
        .filter(Boolean);
      return routing.enabled === false || picks.length === 0 || picks.includes('gemini');
    };

    const describeAttachments = createMediaDescriber({
      getReadyKeys: (provider) => {
        if (provider === 'groq') return getGroqKeyPoolWithAvailability(config.groqApiKeys || []).available || [];
        if (provider === 'huggingface') return getHfKeyPoolWithAvailability(config.hfApiKeys || []).available || [];
        const geminiKeys = config.geminiApiKeys || [];
        return getGeminiKeyPoolWithAvailability(geminiKeys).available || [];
      },
      isGeminiAllowed: geminiRoutedForChat,
      geminiMediaAnalyze,
      groqImageCaption,
      huggingfaceImageCaption,
    });

    const interactionSkillRegistry = createDefaultSkillRegistry();
    const callAiWithSkills = async ({ skillContext = {}, messages, ...options }) => {
      const interaction = skillContext.interaction;
      const guild = interaction?.client === client && interaction?.guild ? interaction.guild : null;
      const guildCfg = guild ? getGuildConfig(config, guild.id) : null;
      const result = await runSkillLoop({
        messages,
        chatCompletionFn: (opts) => callAiInference({ ...options, ...opts }),
        skillRegistry: interactionSkillRegistry,
        context: {
          client,
          guild,
          channel: guild ? interaction.channel : null,
          member: guild ? interaction.member : null,
          author: skillContext.author,
          webSearchEnabled: guildCfg ? guildCfg.webSearchEnabled !== false : true,
        },
      });
      return result.text;
    };

    const searchCommand = createSearchCommand({
      performWebSearch,
      callAiInference,
      sanitizeOutput: (text) => sanitizeAiOutput(text).text || text,
      checkRateLimit: (userId) => addToUserBucket(aiRateLimitBuckets, userId, Date.now(), {
        limit: AI_RATE_LIMIT_PER_MINUTE,
      }).ok,
      isSearchDisabled: (interaction) => {
        if (interaction.client !== client || !interaction.guild) return false;
        return getGuildConfig(config, interaction.guild.id).webSearchEnabled === false;
      },
    });

    const aiSlashCommand = createAiSlashCommand({
      callAiInference: callAiWithSkills,
      describeAttachments,
      buildSystemPrompt: () => [
        buildAiSystemPrompt({
          botName: client.user?.username || 'Goose',
          botDisplayName: client.user?.globalName || client.user?.username || 'Goose',
          botUsernameTag: client.user?.tag,
          currentDateTime: buildCurrentDateTimeContext({ timeZone: BOT_TIMEZONE }),
        }),
        'This conversation happens through the /ai command or the Ask-Goose app. You cannot see the chat around it, only the messages in this conversation.',
      ].join('\n\n'),
      sanitizeOutput: (text) => sanitizeAiOutput(text).text || text,
      checkRateLimit: (userId) => addToUserBucket(aiRateLimitBuckets, userId, Date.now(), {
        limit: AI_RATE_LIMIT_PER_MINUTE,
      }).ok,
      routeFor: (wordCount) => {
        const routing = config.aiCircumstanceRouting || {};
        if (routing.enabled === false) return {};
        const isLong = wordCount >= (Number(routing.wordThreshold) || 125);
        return {
          preferredProvider: isLong ? routing.longProvider : routing.shortProvider,
          secondaryProvider: isLong ? routing.longSecondaryProvider : routing.shortSecondaryProvider,
        };
      },
    });
    pruneAiSlashSessions = () => aiSlashCommand.prune();
    forgetAiSessions = aiSlashCommand.forgetGuild;

    onInteractionCreate = createInteractionCreateHandler({
      pendingApiListPanels,
      pendingServerInventoryPanels,
      API_LIST_PANEL_TTL_MS,
      buildModelListPagePayload,
      buildApiListPagePayload,
      mentionReviewSubsystem,
      sayDraftSubsystem,
      getGuildConfig,
      config,
      DEFAULT_PREFIX,
      MODERATION_SLASH_COMMANDS,
      client,
      buildHelpText,
      buildHelpEmbeds,
      dmHelp,
      handleModerationSlashCommand,
      hasBanPermission,
      hasModPermission,
      parseDurationToMs,
      parseDurationToSeconds,
      normalizeBanDeleteSeconds,
      formatDuration,
      getRandomTriggerPercentForGuild,
      clampRandomTriggerPercent,
      formatPercent,
      MAX_AI_RANDOM_TRIGGER_PERCENT,
      EXEMPT_USER_ID,
      saveConfig,
      buildModLogEmbed,
      sendLogEmbed,
      buildUserIdRevealComponents,
      PermissionsBitField,
      hasCreatorWhitelistAccess,
      hasUserAgreedTerms,
      recordUserTermsAgreement,
      pickRoast,
      neutralizeMentions,
      allowedMentionsAiSafe,
      parseUserIdToken,
      CREATOR_USER_ID,
      sendWithMentionReview,
      allowedMentionsSafe: allowedMentionsCommandReply,
      toEmbedFieldValue,
      isUserAiBlacklisted,
      callAiInference,
      aiLimits,
      aiSlashCommand,
      searchCommand,
      logCommandErrorToGlobalLog,
      logErrorToGlobalLog,
    });

    onAdminInteraction = createAdminInteractionHandler({
      config,
      hasCreatorWhitelistAccess,
      executeLegacySlashCommand,
      onInteractionCreate,
    });
  }

  const autoUpdateService = createAutoUpdateService({
    onReload: async () => {
      initSubsystems();
    },
  });

  initSubsystems();

  onReady = createReadyHandler({
    client,
    aiInFlight,
    safeReply,
    allowedMentionsSafe,
    setNextPresence,
    pendingApiListPanels,
    pendingServerInventoryPanels,
    API_LIST_PANEL_TTL_MS,
    GROQ_KEY_QUEUE_POLL_MS,
    HF_KEY_QUEUE_POLL_MS,
    pollGroqKeyQueue: GROQ_KEY_QUEUE_TOKEN && ((opts) => pollGroqKeyQueue(opts)),
    pollHfKeyQueue: HF_KEY_QUEUE_TOKEN && ((opts) => pollHfKeyQueue(opts)),
    refreshExecutorNameCache,
    replyTargetTracker,
    pruneMemberFactsCache: () => {},
    pruneBlacklistExpiry: () => {},
    pruneProviderOutages: () => pruneProviderOutages(providerOutagesByGuild),
    pruneRateLimitBuckets: () => pruneRateLimitBuckets(aiRateLimitBuckets),
    pruneCooldowns: () => {
      versionCooldown.prune();
      pruneAiSlashSessions();
      pruneSummarizeCooldownStore();
    },
    registerSlashCommands,
    TOKEN,
    slashCommands,
    processExpiredTempBans,
    startResponseLeaderboard: responseLeaderboard.start,
  });

  registerClientEvents({
    client,
    onError: (err) => {
      console.error("[discord client error]");
      logErrorToGlobalLog({ client, config, error: err, context: "discord client error", source: "client" }).catch(() => {});
    },
    onReady,
    onMessageCreate: (msg) => onMessageCreate(msg),
    onInteractionCreate: (interaction) => onAdminInteraction(interaction),
    onGuildCreate,
    onGuildDelete(guild) {
      if (!guild?.id) return;
      dashboard.forgetGuild(guild.id);
      forgetAiSessions(guild.id);
      require("./services/aiDebugStateService").clearServerAiDebug(guild.id);
      markWelcomed(guild.id, false);
      removeGuildData(config, guild.id);
    },
  });

  function addGroqApiKey(keyRaw = "") {
    const key = String(keyRaw || "").trim();
    if (!/^gsk_[a-zA-Z0-9_-]{16,}$/.test(key)) {
      return { ok: false, error: "invalid groq key format" };
    }
    const keys = Array.isArray(config.groqApiKeys) ? config.groqApiKeys : [];
    if (keys.includes(key)) {
      return {
        ok: true,
        added: false,
        masked: maskApiKey(key),
        total: keys.length,
      };
    }
    keys.push(key);
    config.groqApiKeys = keys;
    inferenceSubsystem?.ensureGroqUsageRecord?.(key);
    groqRestrictedCreatorNotified.delete(key);
    saveConfig(config);
    return {
      ok: true,
      added: true,
      masked: maskApiKey(key),
      total: keys.length,
    };
  }

  const adminBot = createAdminBot({
    token: ADMIN_BOT_TOKEN,
    onInteraction: (interaction) => onAdminInteraction(interaction),
  });

  async function start() {
    await client.login(TOKEN);
    if (adminBot) {
      await adminBot.start().catch((err) => {
        console.error('[admin bot] Login failed');
      });
    }
  }

  return { start, client, adminBot, addGroqApiKey, autoUpdateService };
}

module.exports = {
  createBot,
  _private: {
    normalizeReplyPayload,
    withReplyPingAllowedMentions,
    allowedMentionsCommandReply,
    isMemberFactsAnswerConfident,
    isExecutorStatusAnswerConfident,
    buildExecutorStatusFallbackText,
    buildHelpText,
    buildHelpEmbeds,
    addToUserBucket,
    pruneRateLimitBuckets,
    pruneProviderOutages,
    isUserAiBlacklisted,
    notifyCreatorLowCredits,
    dmCreatorAlert,
    notifyAiRateLimitHalfway,
  },
};
