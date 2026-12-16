const {
  WEAO_BASE_URL,
  WEAO_USER_AGENT,
  WEAO_TIMEOUT_MS,
  WEAO_MAX_MATCHES,
} = require("./runtimeConfig");

const DIRECT_EXECUTOR_INTENT_RE = /\b(?:weao|executor|executors)\b/;
const WEAK_EXECUTOR_FACT_RE =
  /\b(?:sunc|clientmods?|client\s+modification|banwaves?)\b/;
const STATUS_QUALIFIER_RE =
  /\b(status|detected|undetected|updated|outdated|free|paid|banwave|clientmods?)\b/;
const STRONG_EXECUTOR_NAMES = [
  "solara",
  "hydrogen",
  "xeno",
  "velocity",
  "potassium",
  "sirhurt",
  "seliware",
  "macsploit",
  "vegax",
  "cryptic",
  "volt",
  "bunni",
  "opiumware",
  "nucleus",
  "synapse",
  "ronin",
  "photon",
  "matcha",
  "rbxcli",
  "madium",
];
const AMBIGUOUS_EXECUTOR_NAMES = ["wave", "delta", "codex", "severe"];
const EXECUTOR_NAME_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const executorNameCache = {
  names: new Set([...STRONG_EXECUTOR_NAMES, ...AMBIGUOUS_EXECUTOR_NAMES]),
  fetchedAt: 0,
};

function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeExecutorName(value) {
  return normalizeText(value)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function executorNameVariants(title) {
  const normalized = normalizeExecutorName(title);
  if (!normalized) return [];
  const compact = normalized.replace(/\s+/g, "");
  return [...new Set([normalized, compact].filter((name) => name.length >= 2))];
}

function updateExecutorNameCache(exploits = []) {
  const names = new Set([
    ...STRONG_EXECUTOR_NAMES,
    ...AMBIGUOUS_EXECUTOR_NAMES,
  ]);
  for (const entry of Array.isArray(exploits) ? exploits : []) {
    for (const name of executorNameVariants(entry?.title)) {
      names.add(name);
    }
  }
  executorNameCache.names = names;
  executorNameCache.fetchedAt = Date.now();
  return getCachedExecutorNames();
}

function getCachedExecutorNames() {
  return [...executorNameCache.names].sort((a, b) => a.localeCompare(b));
}

function isExecutorNameCacheFresh(now = Date.now()) {
  const fetchedAt = Number(executorNameCache.fetchedAt || 0);
  return fetchedAt > 0 && now - fetchedAt <= EXECUTOR_NAME_CACHE_TTL_MS;
}

function getExecutorIntentNames() {
  return executorNameCache.names.size > 0
    ? getCachedExecutorNames()
    : [...STRONG_EXECUTOR_NAMES];
}

const { escapeRegex } = require('../utils/text');

function containsWholeWord(haystack, needle) {
  if (!haystack || !needle) return false;
  const re = new RegExp(`\\b${escapeRegex(needle)}\\b`, "i");
  return re.test(haystack);
}

function includesExecutorTerm(normalizedText, term) {
  const t = normalizeText(term);
  if (!normalizedText || !t) return false;
  // Phrases (with spaces) are matched as simple substrings after normalizeText collapses whitespace.
  if (t.includes(" ")) return normalizedText.includes(t);
  return containsWholeWord(normalizedText, t);
}

function queryIncludesExecutorName(normalizedText, name) {
  const normalizedName = normalizeExecutorName(name);
  if (!normalizedText || !normalizedName) return false;
  if (normalizedName.includes(" "))
    return normalizedText.includes(normalizedName);
  return containsWholeWord(normalizedText, normalizedName);
}

function extractYear(updatedDateText) {
  const text = String(updatedDateText || "");
  const match = text.match(/\b(20\d{2})\b/);
  if (!match) return null;
  const year = Number(match[1]);
  return Number.isFinite(year) ? year : null;
}

function isDiscontinuedByYear(updatedDateText) {
  const year = extractYear(updatedDateText);
  return Number.isFinite(year) && year <= 2025;
}

function normalizeExecutorType(extype, platform) {
  const type = normalizeText(extype);
  if (type === "wexecutor") return "windows internal";
  if (type === "wexternal") return "windows external";
  if (type === "aexecutor") return "android";
  if (type === "mexecutor") return "mac";
  if (type === "iexecutor") return "ios";
  if (type) return type;
  return normalizeText(platform) || "unknown";
}

function executorTypeRank(extype) {
  const type = normalizeText(extype);
  if (type === "wexecutor") return 0;
  if (type === "wexternal") return 1;
  return 2;
}

function isExecutorQuestion(text) {
  const q = normalizeText(text);
  if (!q) return false;
  if (DIRECT_EXECUTOR_INTENT_RE.test(q)) return true;
  if (/weao\.xyz/.test(q)) return true;
  if (
    /\b(?:status(?:\s+api)?|live\s+status)\b/.test(q) &&
    /\b(?:executor|executors|exploit|exploits)\b/.test(q)
  ) {
    return true;
  }

  const matchedNames = getExecutorIntentNames().filter((name) =>
    queryIncludesExecutorName(q, name),
  );
  if (matchedNames.some((name) => !AMBIGUOUS_EXECUTOR_NAMES.includes(name)))
    return true;

  const hasStatusQualifier = STATUS_QUALIFIER_RE.test(q);
  if (!hasStatusQualifier) return false;

  if (WEAK_EXECUTOR_FACT_RE.test(q)) return true;
  if (matchedNames.length > 0) return true;

  return false;
}

function pickBestUrl(entry) {
  const candidates = [
    entry?.websitelink,
    entry?.discordlink,
    entry?.purchaselink,
  ];
  for (const candidate of candidates) {
    const url = String(candidate || "").trim();
    if (url) return url;
  }
  return "";
}

function normalizeExploit(entry) {
  const updatedDate = String(entry?.updatedDate || "").trim();
  return {
    title: String(entry?.title || "").trim(),
    version: String(entry?.version || "").trim(),
    platform: String(entry?.platform || "").trim(),
    extype: String(entry?.extype || "")
      .trim()
      .toLowerCase(),
    updated: !!entry?.updateStatus,
    detected: !!entry?.detected,
    free: !!entry?.free,
    clientmods: !!entry?.clientmods,
    unc: Number.isFinite(Number(entry?.uncPercentage))
      ? Number(entry.uncPercentage)
      : null,
    sunc: Number.isFinite(Number(entry?.suncPercentage))
      ? Number(entry.suncPercentage)
      : null,
    updatedDate,
    discontinued: isDiscontinuedByYear(updatedDate),
    executorType: normalizeExecutorType(entry?.extype, entry?.platform),
    url: pickBestUrl(entry),
    discord: String(entry?.discordlink || "").trim(),
  };
}

async function fetchAllExploits() {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), WEAO_TIMEOUT_MS);
  try {
    const res = await fetch(`${WEAO_BASE_URL}/api/status/exploits`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": WEAO_USER_AGENT,
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const err = new Error(`WEAO HTTP ${res.status} ${body.slice(0, 220)}`);
      err.status = res.status;
      throw err;
    }

    const data = await res.json();
    if (!Array.isArray(data)) throw new Error("WEAO payload is not an array");

    const exploits = data.map(normalizeExploit).filter((row) => row.title);
    updateExecutorNameCache(exploits);
    return exploits;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function refreshExecutorNameCache({ force = false } = {}) {
  if (!force && isExecutorNameCacheFresh()) return getCachedExecutorNames();
  const exploits = await fetchAllExploits();
  return updateExecutorNameCache(exploits);
}

function scoreExploitDetails(exploit, queryText) {
  const q = normalizeText(queryText);
  if (!q) return { score: 0, nameScore: 0 };

  const title = normalizeText(exploit.title);
  let score = 0;
  let nameScore = 0;

  if (title) {
    const titleMatch = title.includes(" ")
      ? q.includes(title)
      : containsWholeWord(q, title);
    if (titleMatch) {
      score += 120;
      nameScore += 120;
    }
  }

  const titleTokens = title
    .split(/[^a-z0-9]+/)
    .filter((part) => part.length >= 4);
  for (const token of titleTokens) {
    if (containsWholeWord(q, token)) {
      score += 18;
      nameScore += 18;
    }
  }

  if (exploit.platform) {
    const platform = normalizeText(exploit.platform);
    const platformMatch = platform.includes(" ")
      ? q.includes(platform)
      : containsWholeWord(q, platform);
    if (platformMatch) score += 8;
  }

  if (containsWholeWord(q, "internal") && exploit.extype === "wexecutor")
    score += 20;
  if (containsWholeWord(q, "external") && exploit.extype === "wexternal")
    score += 20;
  if (containsWholeWord(q, "wexecutor") && exploit.extype === "wexecutor")
    score += 20;
  if (containsWholeWord(q, "wexternal") && exploit.extype === "wexternal")
    score += 20;
  if (containsWholeWord(q, "free") && exploit.free) score += 6;
  if (
    (containsWholeWord(q, "paid") || containsWholeWord(q, "premium")) &&
    !exploit.free
  )
    score += 6;
  if (containsWholeWord(q, "detected") && exploit.detected) score += 8;
  if (containsWholeWord(q, "undetected") && !exploit.detected) score += 8;
  if (containsWholeWord(q, "updated") && exploit.updated) score += 8;
  if (
    (containsWholeWord(q, "outdated") || q.includes("not updated")) &&
    !exploit.updated
  )
    score += 8;
  if (containsWholeWord(q, "unc") && exploit.unc != null) score += 4;
  if (containsWholeWord(q, "sunc") && exploit.sunc != null) score += 4;

  const wantsClientmods =
    includesExecutorTerm(q, "clientmods") ||
    includesExecutorTerm(q, "client mod");
  if (wantsClientmods && exploit.clientmods) score += 12;

  if (exploit.updated) score += 1;
  if (exploit.extype === "wexecutor") score += 0.3;
  return { score, nameScore };
}

function scoreExploit(exploit, queryText) {
  return scoreExploitDetails(exploit, queryText).score;
}

function hasUnknownSpecificExecutorQuery(queryText) {
  const q = normalizeText(queryText);
  if (!q) return false;
  if (!STATUS_QUALIFIER_RE.test(q) && !WEAK_EXECUTOR_FACT_RE.test(q))
    return false;
  if (
    getExecutorIntentNames().some((name) => queryIncludesExecutorName(q, name))
  )
    return false;

  const patterns = [
    /\b(?:is|are|was|were|does|do|can)\s+([a-z0-9][a-z0-9 ._-]{1,40}?)(?:\s+(?:executor|exploit))?\s+(?:detected|undetected|updated|outdated|safe|free|paid|status|unc|sunc|clientmods?)\b/i,
    /\b(?:unc|sunc|clientmods?|status|detected|undetected|updated|outdated)\s+(?:for|of|on)\s+([a-z0-9][a-z0-9 ._-]{1,40})\b/i,
  ];
  const generic = new Set([
    "executor",
    "executors",
    "exploit",
    "exploits",
    "weao",
    "tracker",
    "status",
    "detected",
    "undetected",
    "updated",
    "outdated",
    "free",
    "paid",
    "unc",
    "sunc",
    "clientmods",
    "client mods",
  ]);

  return patterns.some((re) => {
    const match = q.match(re);
    const candidate = normalizeExecutorName(match?.[1] || "");
    return candidate.length >= 2 && !generic.has(candidate);
  });
}

function formatEntry(entry, index) {
  const unc = entry.unc == null ? "n/a" : `${entry.unc}%`;
  const sunc = entry.sunc == null ? "n/a" : `${entry.sunc}%`;
  const platform = entry.platform || "Unknown";
  const version = entry.version || "n/a";
  const url = entry.url || entry.discord || "n/a";
  const lifecycle = entry.discontinued
    ? "discontinued"
    : entry.updated
      ? "active"
      : "stale";
  const clientmods = entry.clientmods ? "yes" : "no";

  return `${index + 1}. ${entry.title} | ${entry.executorType} | ${platform} | v${version} | status ${lifecycle} | updated ${entry.updated ? "yes" : "no"} | detected ${entry.detected ? "yes" : "no"} | clientmods ${clientmods} | ${entry.free ? "free" : "paid"} | UNC ${unc} | sUNC ${sunc} | ${entry.updatedDate || "n/a"} | ${url}`;
}

function buildExecutorTrackerSummary(
  exploits,
  queryText,
  maxMatches = WEAO_MAX_MATCHES,
) {
  const list = Array.isArray(exploits) ? exploits : [];
  if (!list.length) return "";

  const requestedPlatform = inferRequestedExecutorPlatform(queryText);
  const platformFiltered = requestedPlatform
    ? list.filter((entry) => matchesRequestedExecutorPlatform(entry, requestedPlatform))
    : list;
  const noPlatformMatch = Boolean(requestedPlatform) && platformFiltered.length === 0;

  const scored = platformFiltered
    .map((entry) => ({ entry, ...scoreExploitDetails(entry, queryText) }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const rankDiff =
        executorTypeRank(a.entry.extype) - executorTypeRank(b.entry.extype);
      if (rankDiff !== 0) return rankDiff;
      if (a.entry.updated !== b.entry.updated)
        return Number(b.entry.updated) - Number(a.entry.updated);
      return a.entry.title.localeCompare(b.entry.title);
    });

  const positive = scored.filter((row) => row.score > 0);
  const namePositive = scored.filter((row) => row.nameScore > 0);
  const unknownSpecific = hasUnknownSpecificExecutorQuery(queryText);
  const noMatch = noPlatformMatch || (unknownSpecific && namePositive.length === 0);
  const picked = noMatch
    ? []
    : (positive.length ? positive : scored)
        .slice(0, Math.max(1, maxMatches))
        .map((row) => row.entry);

  const totalWinInternal = list.filter(
    (entry) => entry.extype === "wexecutor",
  ).length;
  const totalWinExternal = list.filter(
    (entry) => entry.extype === "wexternal",
  ).length;
  const pickedWinInternal = picked.filter(
    (entry) => entry.extype === "wexecutor",
  ).length;
  const pickedWinExternal = picked.filter(
    (entry) => entry.extype === "wexternal",
  ).length;
  const pickedDiscontinued = picked.filter(
    (entry) => entry.discontinued,
  ).length;

  const lines = [
    "source: WEAO live tracker (only give relevant data to the user, still don't sound like a support docs)",
    `fetched_at_utc: ${new Date().toISOString()}`,
    "if the executor is discontinued: the updated year <= 2025",
    "windows_priority: internal (wexecutor) > external (wexternal)",
    "clientmods_note: if clientmods marked as yes = bypasses client modification bans (NOT banwaves)",
    `windows_split_total: internal ${totalWinInternal} | external ${totalWinExternal}`,
    `windows_split_results: internal ${pickedWinInternal} | external ${pickedWinExternal}`,
    `discontinued_in_results: ${pickedDiscontinued}`,
    `match_status: ${noMatch ? "no_match" : picked.length ? "matched" : "empty"}`,
    `results: ${picked.length}/${list.length}`,
    ...picked.map((entry, index) => formatEntry(entry, index)),
  ];

  return lines.join("\n").slice(0, 3600);
}

function extractExecutorTrackerEntryLines(executorTrackerBlock) {
  return String(executorTrackerBlock || "")
    .split(/\r?\n/g)
    .map((line) => String(line || "").trim())
    .filter((line) => /^\d+\.\s+/.test(line));
}

function inferRequestedExecutorPlatform(queryText = "") {
  const q = normalizeText(queryText);
  if (!q) return null;
  if (/\b(?:ios|iphone)\b/.test(q)) return "ios";
  if (/\bandroid\b/.test(q)) return "android";
  if (/\bmobile\b/.test(q)) return "mobile";
  if (/\bwindows internal\b|\binternal\b/.test(q)) return "wexecutor";
  if (/\bwindows external\b|\bexternal\b/.test(q)) return "wexternal";
  return null;
}

function matchesRequestedExecutorPlatform(entry, target) {
  if (!target) return true;
  const extype = normalizeText(entry?.extype || entry?.executorType || "");
  const platform = normalizeText(entry?.platform || entry?.device || "");

  if (target === "android") {
    return extype === "aexecutor" || /android/.test(platform) || /android/.test(extype);
  }
  if (target === "ios") {
    return extype === "iexecutor" || /ios/.test(platform) || /ios/.test(extype);
  }
  if (target === "mobile") {
    return (
      extype === "aexecutor" ||
      extype === "iexecutor" ||
      /android/.test(platform) ||
      /ios/.test(platform) ||
      /android/.test(extype) ||
      /ios/.test(extype)
    );
  }
  if (target === "wexecutor") {
    return extype === "wexecutor";
  }
  if (target === "wexternal") {
    return extype === "wexternal";
  }
  return true;
}

function executorTrackerQueryIsBroad(queryText = "") {
  const q = normalizeText(queryText);
  if (!q) return true;
  return /\b(all|list|tracker|weao|compare|comparison|overview|executors|exploits)\b/.test(
    q,
  );
}

function extractRelevantExecutorTrackerEntryLines(
  executorTrackerBlock,
  queryText = "",
) {
  const entryLines = extractExecutorTrackerEntryLines(executorTrackerBlock);
  const requestedPlatform = inferRequestedExecutorPlatform(queryText);

  if (requestedPlatform) {
    const filtered = entryLines.filter((line) => {
      const parts = line.replace(/^\d+\.\s*/, "").split("|").map((part) => part.trim());
      const entry = {
        extype: parts[1] || "",
        platform: parts[2] || "",
      };
      return matchesRequestedExecutorPlatform(entry, requestedPlatform);
    });
    if (filtered.length > 0) return filtered;
    return [];
  }

  if (entryLines.length <= 1 || executorTrackerQueryIsBroad(queryText))
    return entryLines;

  const q = normalizeText(queryText);
  const relevant = entryLines.filter((line) => {
    const match = line.match(/^\d+\.\s*([^|]+)\|/);
    const name = normalizeText(match?.[1] || "");
    return name && q.includes(name);
  });
  return relevant.length > 0 ? relevant : entryLines;
}

function extractRelevantExecutorTrackerEntryNames(
  executorTrackerBlock,
  queryText = "",
) {
  return extractRelevantExecutorTrackerEntryLines(
    executorTrackerBlock,
    queryText,
  )
    .map((line) => {
      const match = line.match(/^\d+\.\s*([^|]+)\|/);
      return String(match?.[1] || "").trim();
    })
    .filter(Boolean);
}

function executorTrackerRequestedFields(queryText = "") {
  const q = normalizeText(queryText);
  return {
    unc: /\bunc\b/.test(q),
    sunc: /\bsunc\b/.test(q),
    detected: /\b(detected|undetected|safe)\b/.test(q),
    updated: /\b(updated|outdated|stale|active|status)\b/.test(q),
    clientmods: /\b(clientmods?|client mods?|client modification)\b/.test(q),
    price: /\b(free|paid|price|cost)\b/.test(q),
    link: /\b(link|url|website|discord|download)\b/.test(q),
  };
}

function isExecutorStatusAnswerConfident(
  aiText,
  executorTrackerBlock,
  executorTrackerError = "",
  queryText = "",
) {
  const answer = normalizeText(aiText);
  if (!answer) return false;

  if (executorTrackerError) {
    return /\b(unable|cant|can't|cannot|error|down|unavailable|failed)\b/.test(
      answer,
    );
  }

  if (!executorTrackerBlock) return false;
  if (/match_status:\s*no_match/i.test(executorTrackerBlock)) {
    return /\b(no match|no matching|not found|couldnt find|couldn't find|no executor|not in weao|no live row)\b/.test(
      answer,
    );
  }

  const names = extractRelevantExecutorTrackerEntryNames(
    executorTrackerBlock,
    queryText,
  )
    .map((name) => normalizeText(name))
    .filter(Boolean);
  if (names.length === 0) return false;

  return names.every((name) => answer.includes(name));
}

function buildExecutorStatusFallbackText(
  executorTrackerBlock,
  executorTrackerError = "",
  queryText = "",
) {
  const safeError = String(executorTrackerError || "").trim();
  if (safeError)
    return `weao api errored rn so i cant verify live status yet (${safeError})`;

  if (!executorTrackerBlock || /match_status:\s*no_match/i.test(executorTrackerBlock)) {
    const requestedPlatform = inferRequestedExecutorPlatform(queryText);
    if (requestedPlatform === "mobile") {
      return "I don't see any live Android or iOS executor rows on WEAO right now.";
    }
    if (requestedPlatform === "android") {
      return "I don't see any live Android executor rows on WEAO right now.";
    }
    if (requestedPlatform === "ios") {
      return "I don't see any live iOS executor rows on WEAO right now.";
    }
    return "weao has live data, but i couldnt find a matching executor for that name";
  }

  const entryLines = extractRelevantExecutorTrackerEntryLines(
    executorTrackerBlock,
    queryText,
  );
  if (inferRequestedExecutorPlatform(queryText) && entryLines.length === 0) {
    const requestedPlatform = inferRequestedExecutorPlatform(queryText);
    if (requestedPlatform === "mobile") {
      return "I don't see any live Android or iOS executor rows on WEAO right now.";
    }
    if (requestedPlatform === "android") {
      return "I don't see any live Android executor rows on WEAO right now.";
    }
    if (requestedPlatform === "ios") {
      return "I don't see any live iOS executor rows on WEAO right now.";
    }
  }
  if (entryLines.length > 0) {
    const broadQuery = executorTrackerQueryIsBroad(queryText);
    const requested = executorTrackerRequestedFields(queryText);
    const summaries = entryLines
      .slice(0, broadQuery ? 5 : 1)
      .map((entryLine) => {
        const line = entryLine.replace(/^\d+\.\s*/, "").trim();
        const parts = line.split("|").map((p) => p.trim());
        const name = parts[0] || "Unknown";
        const type = parts[1] || "executor";
        const statusPart =
          parts.find((p) => p.toLowerCase().startsWith("status")) || "";
        const status = statusPart.split(/\s+/)[1] || "unknown";
        const detectedPart =
          parts.find((p) => p.toLowerCase().startsWith("detected")) || "";
        const detected = detectedPart.split(/\s+/)[1] || "unknown";
        const updatedPart =
          parts.find((p) => p.toLowerCase().startsWith("updated")) || "";
        const updated = updatedPart.split(/\s+/)[1] || "";
        const clientmodsPart =
          parts.find((p) => p.toLowerCase().startsWith("clientmods")) || "";
        const clientmods = clientmodsPart.split(/\s+/)[1] || "";
        const price = parts.find((p) => /^(free|paid)$/i.test(p)) || "";
        const uncPart = parts.find((p) => /^UNC\s+/i.test(p)) || "";
        const unc = uncPart ? uncPart.replace(/^UNC\s+/i, "UNC ") : "";
        const suncPart = parts.find((p) => /^sUNC\s+/i.test(p)) || "";
        const sunc = suncPart ? suncPart.replace(/^sUNC\s+/i, "sUNC ") : "";
        const url = parts.find((p) => p.startsWith("http")) || "";
        if (!broadQuery) {
          const fields = [];
          if (requested.unc && unc) fields.push(unc);
          if (requested.sunc && sunc) fields.push(sunc);
          if (requested.detected) fields.push(`detected ${detected}`);
          if (requested.updated)
            fields.push(
              `status ${status}${updated ? `, updated ${updated}` : ""}`,
            );
          if (requested.clientmods && clientmods)
            fields.push(`clientmods ${clientmods}`);
          if (requested.price && price) fields.push(price);
          if (requested.link && url) fields.push(url);
          if (fields.length > 0) return `${name}: ${fields.join(", ")}`;
        }
        return `${name}: ${type}, ${status}, detected ${detected}${unc ? `, ${unc}` : ""}${url ? ` (${url})` : ""}`;
      });

    return summaries.join(". ").slice(0, 900);
  }
  return "weao returned no live rows rn so i cant verify status yet";
}

module.exports = {
  WEAO_MAX_MATCHES,
  fetchAllExploits,
  refreshExecutorNameCache,
  updateExecutorNameCache,
  getCachedExecutorNames,
  isExecutorQuestion,
  isExecutorQuestionText: isExecutorQuestion,
  isExecutorStatusFactRequestText: isExecutorQuestion,
  scoreExploit,
  buildExecutorTrackerSummary,
  isExecutorStatusAnswerConfident,
  buildExecutorStatusFallbackText,
};
