function parseDurationToMs(input) {
  // Supports: 30m, 24h, 7d, 7days, 1w, 90min, 2hrs, 1d12h, "1 day 2 hours", 1mo, 1y, etc.
  if (!input) return null;
  const raw = String(input).trim().toLowerCase();
  if (!raw) return null;

  // IMPORTANT: order matters (longer tokens first) so `90min` doesn't get parsed as `90m` + leftover `in`.
  // months must appear before minutes/m; years before weeks/w.
  const tokenRe = /(\d+(?:\.\d+)?)\s*(years|year|y|months|month|mo|weeks|week|w|days|day|d|hours|hour|hrs|hr|h|minutes|minute|mins|min|m|seconds|second|secs|sec|s)/g;

  let totalMs = 0;
  let matchCount = 0;
  let m;
  while ((m = tokenRe.exec(raw)) !== null) {
    matchCount += 1;
    const value = Number(m[1]);
    if (!Number.isFinite(value) || value < 0) return null;
    const unit = m[2];

    const mult =
      unit === 'y' || unit === 'year' || unit === 'years'
        ? 365 * 24 * 60 * 60 * 1000
        : unit === 'mo' || unit === 'month' || unit === 'months'
          ? 28 * 24 * 60 * 60 * 1000
          : unit === 'w' || unit === 'week' || unit === 'weeks'
            ? 7 * 24 * 60 * 60 * 1000
            : unit === 'd' || unit === 'day' || unit === 'days'
              ? 24 * 60 * 60 * 1000
              : unit === 'h' || unit === 'hr' || unit === 'hrs' || unit === 'hour' || unit === 'hours'
                ? 60 * 60 * 1000
                : unit === 'm' || unit === 'min' || unit === 'mins' || unit === 'minute' || unit === 'minutes'
                  ? 60 * 1000
                  : 1000;

    totalMs += value * mult;
  }

  if (matchCount === 0) return null;

  // Ensure the input contained only valid tokens (plus whitespace)
  const rest = raw
    .replace(new RegExp(tokenRe.source, 'g'), '')
    .replace(/\s+/g, '');
  if (rest.length > 0) return null;

  return Math.round(totalMs);
}

function parseDurationToSeconds(input) {
  const ms = parseDurationToMs(input);
  if (ms == null) return null;
  return Math.floor(ms / 1000);
}

function normalizeBanDeleteSeconds(seconds) {
  // Discord max is 7 days (604800 seconds)
  if (seconds == null) return null;
  if (seconds < 0) return null;
  if (seconds > 7 * 24 * 60 * 60) return null;
  return seconds;
}

function formatDuration(ms) {
  if (ms == null) return 'N/A';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 28) return `${d}d`;
  const mo = Math.floor(d / 28);
  if (mo < 13) return `${mo}mo`;
  const y = Math.floor(d / 365);
  return `${y}y`;
}

const TIMEZONE_ALIASES = {
  utc: 'UTC',
  indonesia: 'Asia/Jakarta',
  jakarta: 'Asia/Jakarta',
  indo: 'Asia/Jakarta',
  nepal: 'Asia/Kathmandu',
  kathmandu: 'Asia/Kathmandu',
  india: 'Asia/Kolkata',
  kolkata: 'Asia/Kolkata',
  singapore: 'Asia/Singapore',
  malaysia: 'Asia/Kuala_Lumpur',
  philippine: 'Asia/Manila',
  manila: 'Asia/Manila',
  usa: 'America/New_York',
  us: 'America/New_York',
  london: 'Europe/London',
  paris: 'Europe/Paris',
  japan: 'Asia/Tokyo',
  tokyo: 'Asia/Tokyo',
  korea: 'Asia/Seoul',
  seoul: 'Asia/Seoul',
  australia: 'Australia/Sydney',
  sydney: 'Australia/Sydney',
  germany: 'Europe/Berlin',
  berlin: 'Europe/Berlin',
  france: 'Europe/Paris',
  italy: 'Europe/Rome',
  rome: 'Europe/Rome',
  spain: 'Europe/Madrid',
  madrid: 'Europe/Madrid',
  brazil: 'America/Sao_Paulo',
  saopaulo: 'America/Sao_Paulo',
  canada: 'America/Toronto',
  toronto: 'America/Toronto',
  mexico: 'America/Mexico_City',
  mexicocity: 'America/Mexico_City',
  thailand: 'Asia/Bangkok',
  bangkok: 'Asia/Bangkok',
  vietnam: 'Asia/Ho_Chi_Minh',
  hanoi: 'Asia/Bangkok',
  hochi: 'Asia/Ho_Chi_Minh',
  pakistan: 'Asia/Karachi',
  karachi: 'Asia/Karachi',
  dubai: 'Asia/Dubai',
  uae: 'Asia/Dubai',
  qatar: 'Asia/Qatar',
  saudi: 'Asia/Riyadh',
  riyadh: 'Asia/Riyadh',
  egypt: 'Africa/Cairo',
  cairo: 'Africa/Cairo',
  southafrica: 'Africa/Johannesburg',
  johannesburg: 'Africa/Johannesburg',
  kenya: 'Africa/Nairobi',
  nairobi: 'Africa/Nairobi',
  nigeria: 'Africa/Lagos',
  lagos: 'Africa/Lagos',
  argentina: 'America/Argentina/Buenos_Aires',
  buenosaires: 'America/Argentina/Buenos_Aires',
  peru: 'America/Lima',
  lima: 'America/Lima',
  chile: 'America/Santiago',
  santiago: 'America/Santiago',
};

const COUNTRY_TIMEZONE_MAP = {
  afghanistan: 'Asia/Kabul',
  albania: 'Europe/Tirane',
  algeria: 'Africa/Algiers',
  angola: 'Africa/Luanda',
  argentina: 'America/Argentina/Buenos_Aires',
  armenia: 'Asia/Yerevan',
  australia: 'Australia/Sydney',
  austria: 'Europe/Vienna',
  bahrain: 'Asia/Bahrain',
  bangladesh: 'Asia/Dhaka',
  belgium: 'Europe/Brussels',
  brazil: 'America/Sao_Paulo',
  canada: 'America/Toronto',
  china: 'Asia/Shanghai',
  colombia: 'America/Bogota',
  croatia: 'Europe/Zagreb',
  cyprus: 'Asia/Nicosia',
  czechrepublic: 'Europe/Prague',
  denmark: 'Europe/Copenhagen',
  egypt: 'Africa/Cairo',
  finland: 'Europe/Helsinki',
  france: 'Europe/Paris',
  germany: 'Europe/Berlin',
  greece: 'Europe/Athens',
  hongkong: 'Asia/Hong_Kong',
  hungary: 'Europe/Budapest',
  india: 'Asia/Kolkata',
  indonesia: 'Asia/Jakarta',
  iran: 'Asia/Tehran',
  iraq: 'Asia/Baghdad',
  ireland: 'Europe/Dublin',
  israel: 'Asia/Jerusalem',
  italy: 'Europe/Rome',
  japan: 'Asia/Tokyo',
  jordan: 'Asia/Amman',
  kenya: 'Africa/Nairobi',
  korea: 'Asia/Seoul',
  kuwait: 'Asia/Kuwait',
  malaysia: 'Asia/Kuala_Lumpur',
  mexico: 'America/Mexico_City',
  morocco: 'Africa/Casablanca',
  nepal: 'Asia/Kathmandu',
  netherlands: 'Europe/Amsterdam',
  newzealand: 'Pacific/Auckland',
  nigeria: 'Africa/Lagos',
  norway: 'Europe/Oslo',
  pakistan: 'Asia/Karachi',
  philippines: 'Asia/Manila',
  poland: 'Europe/Warsaw',
  portugal: 'Europe/Lisbon',
  qatar: 'Asia/Qatar',
  romania: 'Europe/Bucharest',
  russia: 'Europe/Moscow',
  saudiarabia: 'Asia/Riyadh',
  singapore: 'Asia/Singapore',
  southafrica: 'Africa/Johannesburg',
  spain: 'Europe/Madrid',
  sweden: 'Europe/Stockholm',
  switzerland: 'Europe/Zurich',
  taiwan: 'Asia/Taipei',
  thailand: 'Asia/Bangkok',
  turkey: 'Europe/Istanbul',
  uae: 'Asia/Dubai',
  uk: 'Europe/London',
  unitedkingdom: 'Europe/London',
  usa: 'America/New_York',
  unitedstates: 'America/New_York',
  vietnam: 'Asia/Ho_Chi_Minh',
  zimbabwe: 'Africa/Harare',
};

function detectTimeZoneRequest(text) {
  const raw = String(text || '').trim().toLowerCase();
  if (!raw) return null;
  const normalized = raw.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');

  const patterns = [
    /\bwhat time is it in\s+([a-z ]+)/i,
    /\bwhat\s+time\s+is\s+it\s+in\s+([a-z ]+)/i,
    /\bcurrent time\s+in\s+([a-z ]+)/i,
    /\btime\s+in\s+([a-z ]+)/i,
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (!match) continue;
    const label = String(match[1] || '').trim();
    if (!label) continue;
    const cleaned = label.replace(/\bcurrently\b|\bnow\b|\bplease\b/g, '').trim();
    const directKey = cleaned.replace(/\s+/g, ' ');
    const directTimeZone = TIMEZONE_ALIASES[directKey] || TIMEZONE_ALIASES[cleaned.split(' ')[0]] || COUNTRY_TIMEZONE_MAP[directKey] || COUNTRY_TIMEZONE_MAP[cleaned.split(' ')[0]];
    if (directTimeZone) return { timeZone: directTimeZone, label: cleaned, query: cleaned };
  }

  const aliasEntries = Object.keys({ ...TIMEZONE_ALIASES, ...COUNTRY_TIMEZONE_MAP }).sort((a, b) => b.length - a.length);
  for (const alias of aliasEntries) {
    if (normalized.includes(alias)) {
      return {
        timeZone: { ...TIMEZONE_ALIASES, ...COUNTRY_TIMEZONE_MAP }[alias],
        label: alias,
        query: alias,
      };
    }
  }

  return null;
}

function buildDirectTimeReply(text, locale = 'en-US') {
  const detected = detectTimeZoneRequest(text);
  if (!detected) return null;
  const context = buildCurrentDateTimeContext({ timeZone: detected.timeZone, locale });
  const zoneLabel = detected.label || detected.timeZone;
  return `It is ${context.timeOnly} in ${zoneLabel} (${detected.timeZone}).`;
}

function resolveTimeContextForPrompt(text, locale = 'en-US', fallbackTimeZone = 'UTC') {
  const detected = detectTimeZoneRequest(text);
  const targetTimeZone = detected?.timeZone || fallbackTimeZone;
  return buildCurrentDateTimeContext({ timeZone: targetTimeZone, locale });
}

function buildCurrentDateTimeContext({ timeZone = 'UTC', locale = 'en-US' } = {}) {
  const now = new Date();
  const fallbackZone = 'UTC';
  let zone = String(timeZone || '').trim() || fallbackZone;

  const baseDateOptions = {
    timeZone: zone,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: '2-digit',
  };

  const baseTimeOptions = {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  };

  let dateOnly;
  let timeOnly;
  try {
    dateOnly = new Intl.DateTimeFormat(locale, baseDateOptions).format(now);
    timeOnly = new Intl.DateTimeFormat(locale, baseTimeOptions).format(now);
  } catch {
    zone = fallbackZone;
    dateOnly = new Intl.DateTimeFormat(locale, { ...baseDateOptions, timeZone: zone }).format(now);
    timeOnly = new Intl.DateTimeFormat(locale, { ...baseTimeOptions, timeZone: zone }).format(now);
  }

  return {
    isoUtc: now.toISOString(),
    unixMs: now.getTime(),
    unixSeconds: Math.floor(now.getTime() / 1000),
    timeZone: zone,
    dateOnly,
    timeOnly,
    localText: `${dateOnly} ${timeOnly}`,
  };
}

function sleep(ms) {
  const delayMs = Number(ms);
  if (!Number.isFinite(delayMs) || delayMs <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, Math.floor(delayMs)));
}

function formatCpuTime(microseconds) {
  const ms = Number(microseconds || 0) / 1000;
  if (ms < 1000) {
    return `${ms.toFixed(1)} ms`;
  }
  const sec = ms / 1000;
  return `${sec.toFixed(1)} s`;
}

function getCpuUsagePercent(cpuUsage, uptimeSeconds) {
  const cpu = cpuUsage || process.cpuUsage();
  const uptime = Number(uptimeSeconds ?? process.uptime()) || 0;
  if (uptime <= 0) {
    return { userPercent: '0.0%', systemPercent: '0.0%', totalPercent: '0.0%', userNum: 0, systemNum: 0, totalNum: 0 };
  }
  const userSec = Number(cpu.user || 0) / 1_000_000;
  const systemSec = Number(cpu.system || 0) / 1_000_000;
  const userNum = (userSec / uptime) * 100;
  const systemNum = (systemSec / uptime) * 100;
  const totalNum = userNum + systemNum;
  return {
    userPercent: `${userNum.toFixed(1)}%`,
    systemPercent: `${systemNum.toFixed(1)}%`,
    totalPercent: `${totalNum.toFixed(1)}%`,
    userNum,
    systemNum,
    totalNum,
  };
}

module.exports = {
  parseDurationToMs,
  parseDurationToSeconds,
  normalizeBanDeleteSeconds,
  formatDuration,
  formatCpuTime,
  getCpuUsagePercent,
  buildCurrentDateTimeContext,
  detectTimeZoneRequest,
  buildDirectTimeReply,
  resolveTimeContextForPrompt,
  sleep,
};
