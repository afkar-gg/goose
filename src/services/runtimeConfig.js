const fs = require('node:fs');
const path = require('node:path');

const CONFIG_PATH = path.join(__dirname, '../../config.json');

function loadConfig() {
  if (process.env.NODE_TEST_CONTEXT || !fs.existsSync(CONFIG_PATH)) {
    return {};
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (err) {
    throw new Error(`Failed to parse config.json: ${err?.message || err}`);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('config.json must contain a JSON object');
  }
  return parsed;
}

const RAW_CONFIG = loadConfig();

function readString(key, fallback = '') {
  const value = RAW_CONFIG[key] === undefined || RAW_CONFIG[key] === null
    ? process.env[key]
    : RAW_CONFIG[key];
  if (value === undefined || value === null) return fallback;
  const text = String(value).trim();
  return text === '' ? fallback : text;
}

function readNumber(key, fallback, { min, max } = {}) {
  const value = RAW_CONFIG[key] === undefined || RAW_CONFIG[key] === null
    ? process.env[key]
    : RAW_CONFIG[key];
  const parsed = Number(value);
  let result = Number.isFinite(parsed) ? parsed : fallback;
  if (Number.isFinite(min)) result = Math.max(min, result);
  if (Number.isFinite(max)) result = Math.min(max, result);
  return result;
}

function readBoolean(key, fallback = false) {
  const value = RAW_CONFIG[key] === undefined || RAW_CONFIG[key] === null
    ? process.env[key]
    : RAW_CONFIG[key];
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(lower)) return true;
    if (['0', 'false', 'no', 'off'].includes(lower)) return false;
  }
  return !!fallback;
}

module.exports = {
  CONFIG_PATH,
  RAW_CONFIG,
  AI_INFERENCE_ONLY_PROVIDERS: readString('AI_INFERENCE_ONLY_PROVIDERS').split(',').map(name => name.trim().toLowerCase()),
  CREATOR_USER_ID: readString('CREATOR_USER_ID'),
  EXEMPT_USER_ID: readString('EXEMPT_USER_ID'),
  TERMS_URL: readString('TERMS_URL'),
  PRIVACY_URL: readString('PRIVACY_URL'),
  DISCORD_TOKEN: readString('DISCORD_TOKEN', ''),
  ADMIN_BOT_TOKEN: readString('ADMIN_BOT_TOKEN', ''),
  GROQ_API_KEY: readString('GROQ_API_KEY', ''),
  GROQ_CHAT_MODEL: readString('GROQ_CHAT_MODEL', ''),
  GROQ_VISION_MODEL: readString('GROQ_VISION_MODEL', ''),
  HUGGINGFACE_API_KEY: readString('HUGGINGFACE_API_KEY', ''),
  HUGGINGFACE_CHAT_MODEL: readString('HUGGINGFACE_CHAT_MODEL', ''),
  HUGGINGFACE_VISION_MODEL: readString('HUGGINGFACE_VISION_MODEL', ''),
  GEMINI_API_KEY: readString('GEMINI_API_KEY'),
  GEMINI_CHAT_MODEL: readString('GEMINI_CHAT_MODEL'),
  AI_CALL_TIMEOUT_MS: readNumber('AI_CALL_TIMEOUT_MS', 25_000, { min: 1_000 }),
  BOT_TIMEZONE: readString('BOT_TIMEZONE', 'Asia/Jakarta'),
  BOT_TIME_LOCALE: readString('BOT_TIME_LOCALE', 'en-US'),
  GROQ_KEY_QUEUE_BASE_URL: readString('GROQ_KEY_QUEUE_BASE_URL', 'http://127.0.0.1:3006').replace(/\/+$/, ''),
  GROQ_KEY_QUEUE_TOKEN: readString('GROQ_KEY_QUEUE_TOKEN', ''),
  GROQ_KEY_QUEUE_POLL_MS: readNumber('GROQ_KEY_QUEUE_POLL_MS', 10_000, { min: 5_000 }),
  HF_KEY_QUEUE_BASE_URL: readString('HF_KEY_QUEUE_BASE_URL', readString('GROQ_KEY_QUEUE_BASE_URL', 'http://127.0.0.1:3006')).replace(/\/+$/, ''),
  HF_KEY_QUEUE_TOKEN: readString('HF_KEY_QUEUE_TOKEN', ''),
  HF_KEY_QUEUE_POLL_MS: readNumber('HF_KEY_QUEUE_POLL_MS', readNumber('GROQ_KEY_QUEUE_POLL_MS', 10_000, { min: 5_000 }), { min: 5_000 }),
  WEAO_BASE_URL: readString('WEAO_BASE_URL', 'https://weao.xyz').replace(/\/+$/, ''),
  WEAO_USER_AGENT: readString('WEAO_USER_AGENT', 'WEAO-3PService'),
  WEAO_TIMEOUT_MS: readNumber('WEAO_TIMEOUT_MS', 8000, { min: 1500 }),
  WEAO_MAX_MATCHES: readNumber('WEAO_MAX_MATCHES', 8, { min: 1 }),
  ATTACHMENT_TEXT_MAX_BYTES: readNumber('ATTACHMENT_TEXT_MAX_BYTES', 40_000, { min: 1_000 }),
  ATTACHMENT_TEXT_MAX_CHARS: readNumber('ATTACHMENT_TEXT_MAX_CHARS', 4000, { min: 100 }),
  ATTACHMENT_TEXT_OUTPUT_MAX_CHARS: readNumber('ATTACHMENT_TEXT_OUTPUT_MAX_CHARS', 8000, { min: 200 }),
  ATTACHMENT_IMAGE_MAX_BYTES: readNumber('ATTACHMENT_IMAGE_MAX_BYTES', 4_000_000, { min: 10_000 }),
  ATTACHMENT_IMAGE_OCR_MAX_CHARS: readNumber('ATTACHMENT_IMAGE_OCR_MAX_CHARS', 1000, { min: 50 }),
  ATTACHMENT_IMAGE_ANALYSIS_TIMEOUT_MS: readNumber('ATTACHMENT_IMAGE_ANALYSIS_TIMEOUT_MS', 45_000, { min: 5_000 }),
  ATTACHMENT_MAX_COUNT: readNumber('ATTACHMENT_MAX_COUNT', 3, { min: 1 }),
  WEB_SEARCH_MAX_RESULTS: readNumber('WEB_SEARCH_MAX_RESULTS', 3, { min: 1 }),
  WEB_SEARCH_MAX_PAGES: readNumber('WEB_SEARCH_MAX_PAGES', 2, { min: 1 }),
  WEB_SEARCH_MAX_PAGE_CHARS: readNumber('WEB_SEARCH_MAX_PAGE_CHARS', 2200, { min: 200 }),
  WEB_URL_MAX_FETCHES: readNumber('WEB_URL_MAX_FETCHES', 2, { min: 1 }),
  WEB_SEARCH_PROVIDER: readString('WEB_SEARCH_PROVIDER', 'serper'),
  WEB_SEARCH_API_KEY: readString('WEB_SEARCH_API_KEY', ''),
  WEB_SEARCH_COUNTRY: readString('WEB_SEARCH_COUNTRY', ''),
  WEB_SEARCH_LOCALE: readString('WEB_SEARCH_LOCALE', ''),
  AI_RATE_LIMIT_PER_MINUTE: readNumber('AI_RATE_LIMIT_PER_MINUTE', 30, { min: 1 }),
  AI_RATE_LIMIT_PING_ONLY_PER_MINUTE: readNumber('AI_RATE_LIMIT_PING_ONLY_PER_MINUTE', 6, { min: 1 }),
  AI_REPLY_CHAIN_MAX_DEPTH: readNumber('AI_REPLY_CHAIN_MAX_DEPTH', 15, { min: 1 }),
  AI_RANDOM_CONTEXT_SCAN: readNumber('AI_RANDOM_CONTEXT_SCAN', 20, { min: 1 }),
  AI_RANDOM_CONTEXT_MIN_KEEP: readNumber('AI_RANDOM_CONTEXT_MIN_KEEP', 10, { min: 1 }),
  AI_RANDOM_CONTEXT_MAX_KEEP: readNumber('AI_RANDOM_CONTEXT_MAX_KEEP', 20, { min: 1 }),
  AI_VISIBLE_CHANNEL_MAX_NAMES: readNumber('AI_VISIBLE_CHANNEL_MAX_NAMES', 80, { min: 1 }),
  AI_REPLY_TRACKER_MAX_IDS: readNumber('AI_REPLY_TRACKER_MAX_IDS', 5000, { min: 100 }),
  AI_REPLY_TRACKER_TTL_MS: readNumber('AI_REPLY_TRACKER_TTL_MS', 21_600_000, { min: 60_000 }),
  AI_MEMBER_FACTS_CACHE_TTL_MS: readNumber('AI_MEMBER_FACTS_CACHE_TTL_MS', 120_000, { min: 5_000, max: 120_000 }),
  AI_MEMBER_FACTS_FORCE_REFRESH_ON_INTENT: readBoolean('AI_MEMBER_FACTS_FORCE_REFRESH_ON_INTENT', true),
  AI_MEMBER_FACTS_ALWAYS_INCLUDE_AUTHOR: readBoolean('AI_MEMBER_FACTS_ALWAYS_INCLUDE_AUTHOR', true),
  AI_THREAD_NEW_PARTICIPANT_SIGNAL: readBoolean('AI_THREAD_NEW_PARTICIPANT_SIGNAL', true),
  AI_FALLBACK_REPLY_TEXT: readString('AI_FALLBACK_REPLY_TEXT', 'i glitched lol say it again'),
  AI_FORCE_VISIBLE_REPLY: readBoolean('AI_FORCE_VISIBLE_REPLY', true),
  DAILY_LOG_SEND_TIME: readString('DAILY_LOG_SEND_TIME', '23:59'),
  MONETIZATION_ENABLED: readBoolean('MONETIZATION_ENABLED', false),
  BYOK_ENCRYPTION_KEY: readString('BYOK_ENCRYPTION_KEY', ''),
};
