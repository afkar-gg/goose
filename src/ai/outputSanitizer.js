function stripOutputControlChars(text) {
  if (!text) return '';
  // Keep \n and \r for formatting, remove other control chars.
  return String(text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '');
}

function stripZeroWidth(text) {
  if (!text) return '';
  return String(text).replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');
}

function stripEmDashes(text) {
  if (!text) return '';
  return String(text)
    .replace(/[\u2014\u2015]/g, ',')
    .replace(/[\u2013]/g, '-')
    .replace(/\s+,/g, ',')
    .replace(/,(\S)/g, ', $1')
    .replace(/\s{2,}/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}

function stripModelThinking(text) {
  if (!text) return '';
  let out = String(text);

  out = out.replace(/<think>[\s\S]*?<\/think>/gi, '');
  out = out.replace(/<analysis>[\s\S]*?<\/analysis>/gi, '');

  const finalMatch = out.match(
    /(?:^|\n)\s*(?:final\s*answer|final|answer|response)\s*:\s*([\s\S]+)$/i
  );
  if (finalMatch) out = finalMatch[1];

  out = out.replace(/^(?:thought|thinking|analysis|reasoning)\s*:\s*/i, '');
  return out.trim();
}

function stripLeakedPromptLines(text) {
  if (!text) return '';
  const lines = String(text).split(/\r?\n/);
  const filtered = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();

    if (lower === 'chat context') continue;
    if (lower === 'recent channel context') continue;
    if (lower.startsWith('server:')) continue;
    if (lower.startsWith('attachment:')) continue;
    if (lower.startsWith('trigger:')) continue;
    if (lower.startsWith('matched autorespond trigger:')) continue;
    if (lower.startsWith('current speaker:')) continue;
    if (lower.startsWith('member facts:')) continue;
    if (lower.startsWith('server knowledge:')) continue;
    if (lower.startsWith('visible channels:')) continue;
    if (lower.startsWith('conversation signal:')) continue;
    if (lower.startsWith('new message from')) continue;
    if (lower.startsWith('they replied to this message:')) continue;
    if (lower.startsWith('replied-to user:')) continue;
    if (lower.startsWith('owner:')) continue;
    if (lower.startsWith('system:') || lower.startsWith('assistant:') || lower.startsWith('analysis:')) continue;
    if (lower.startsWith('user ') && (lower.includes(' said:') || lower.includes(' replied:'))) continue;
    if (looksLikeMemberFactsLeakLine(trimmed)) continue;

    filtered.push(trimmed);
  }

  return filtered.join('\n').trim();
}

function looksLikeMemberFactsLeakLine(line) {
  const text = String(line || '').trim();
  if (!text) return false;

  // Pattern 1: Full member facts format with ID and tag
  // e.g., "- username (id 123456789) | tag username#1234: roles ..."
  const hasIdAndTag = /\(id\s+\d{15,22}\)/i.test(text) && /\|\s*tag\s+[^\n|]+/i.test(text);

  // Pattern 2: Just the ID pattern (common leak format)
  const hasIdPattern = /\(id\s+\d{15,22}\)/i.test(text);

  // Pattern 3: Just the tag pattern (common leak format)
  const hasTagPattern = /\|\s*tag\s+\S+/.test(text);

  // Pattern 4: Internal metadata bullet shape used in prompt context.
  // Public replies may include role/perms too, so only block this stricter shape.
  const hasInternalFactsBullet = /^\s*-\s+[^:\n]{1,120}:\s*roles?\s+/i.test(text) && /\bperms?\b/i.test(text);
  const hasInternalPermTemplate =
    /\badmin\s+(?:yes|no)\b/i.test(text) && /\bmanage guild\s+(?:yes|no)\b/i.test(text);

  const hasColonRolesPermsLeak = /:\s*roles\b/i.test(text) && /;\s*perms?\b/i.test(text)
    && (/(\+\d+\s+more)/i.test(text) || /\bLv\.?\b/i.test(text));

  // Trigger if we have ID/tag identity metadata or a raw internal member-facts bullet.
  return hasIdAndTag || hasIdPattern || hasTagPattern || (hasInternalFactsBullet && hasInternalPermTemplate) || hasColonRolesPermsLeak;
}

function looksLikeRawExecutorTracker(text) {
  const lines = String(text || '').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    // Detect pipe-separated executor format: "name | type | platform | v1.x | status..."
    const pipeParts = trimmed.split('|').map(p => p.trim());
    if (pipeParts.length >= 5) {
      const hasVersion = pipeParts.some(p => /^v\d/i.test(p));
      const hasStatus = pipeParts.some(p => /^status\s+(active|stale|discontinued)/i.test(p));
      const hasPercent = pipeParts.some(p => /\d+\s*%/.test(p));
      if (hasVersion && (hasStatus || hasPercent)) return true;
    }
  }
  return false;
}

function looksLikeMemberFactsLeak(text) {
  const lines = String(text || '').split(/\r?\n/);
  if (lines.length === 0) return false;
  return lines.some((line) => looksLikeMemberFactsLeakLine(line) || looksLikeRawExecutorTracker(line));
}

function looksLikePromptLeak(text) {
  const t = String(text || '');
  if (!t) return false;
  if (/chat context/i.test(t)) return true;
  if (/recent channel context/i.test(t)) return true;
  if (/(?:^|\s)server:\s*/i.test(t)) return true;
  if (/(?:^|\s)attachment:\s*(yes|no)/i.test(t)) return true;
  if (/(?:^|\s)trigger:\s*[\w-]+/i.test(t)) return true;
  if (/matched autorespond trigger:/i.test(t)) return true;
  if (/current speaker:/i.test(t)) return true;
  if (/member facts:/i.test(t)) return true;
  if (/server knowledge:/i.test(t)) return true;
  if (/visible channels:/i.test(t)) return true;
  if (/conversation signal:/i.test(t)) return true;
  if (/new message from/i.test(t)) return true;
  if (/they replied to this message:/i.test(t)) return true;
  if (/replied-to user:/i.test(t)) return true;
  if (/owner:\s*/i.test(t)) return true;
  if (/(?:^|\s)(system|assistant|analysis)\s*:/i.test(t)) return true;
  return false;
}

function looksLikeReasoningLeak(text) {
  const raw = String(text || '');
  const lower = raw.toLowerCase();
  if (!lower) return false;

  if (lower.includes('chain of thought')) return true;
  if (/(?:^|\n)\s*(?:reasoning|analysis|thoughts?)\s*:\s*/i.test(raw)) return true;

  if (/\b(?:here'?s|here is)\s+what'?s\s+happening\b/.test(lower)) return true;
  if (/\b(?:i\s*(?:can\s*)?see)\s+(?:what'?s|whats)\s+(?:happening|going\s+on)\b/.test(lower)) return true;
  if (/\b(?:let\s+me|lemme)\s+(?:break\s+it\s+down|explain|walk\s+through)\b/.test(lower)) return true;

  const userMeta = /(the user|user is|user wants|user asked|user needs)/.test(lower);
  const selfTalk = /(i need|i should|i will|i must|i cannot|i cant|as an ai)/.test(lower);
  if (userMeta && selfTalk) return true;

  return false;
}

function looksLikeSensitiveIpDisclosure(text) {
  const raw = String(text || '').trim();
  if (!raw) return false;
  const lower = raw.toLowerCase().replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');

  function hasCanonicalIpv4(s) {
    const matches = s.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || [];
    return matches.some((ip) => ip.split('.').every((octet) => Number(octet) >= 0 && Number(octet) <= 255));
  }

  function hasObfuscatedIpv4(s) {
    const candidateRegex = /\b\d{1,3}(?:\s*(?:\.|,|;|:|-|_|\[\s*\.\s*\]|\(\s*\.\s*\)|\[\s*dot\s*\]|\(\s*dot\s*\)|dot)\s*\d{1,3}){3}\b/gi;
    const matches = s.match(candidateRegex) || [];
    return matches.some((part) => {
      const canonical = part
        .replace(/\[\s*\.\s*\]|\(\s*\.\s*\)|\[\s*dot\s*\]|\(\s*dot\s*\)|dot/gi, '.')
        .replace(/[^0-9.]/g, '.')
        .replace(/\.{2,}/g, '.')
        .replace(/^\.+|\.+$/g, '');
      if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(canonical)) return false;
      return canonical.split('.').every((octet) => Number(octet) >= 0 && Number(octet) <= 255);
    });
  }

  const hasIpLiteral =
    hasCanonicalIpv4(lower) ||
    hasObfuscatedIpv4(lower) ||
    /\b(?:[a-f0-9]{0,4}:){2,7}[a-f0-9]{0,4}\b/i.test(lower);
  if (!hasIpLiteral) return false;

  if (/\b(capture the flag|ctf)\b/.test(lower) && !/\b(goose|bot|server|host|backend|vps|machine|instance)\b/.test(lower)) {
    return false;
  }

  const targetHints = /\b(goose|bot|server|host|backend|vps|machine|instance|panel|origin)\b/.test(lower);
  const ipHints = /\b(ip|ip address|address|addr)\b/.test(lower);
  const claimHints = /\b(is|=|:|here(?:'s| is)|its|it's|use|connect|join|reach|located|at)\b/.test(lower);
  const secrecyHints = /\b(real|actual|private|hidden|leak|expose|internal)\b/.test(lower);

  const score = Number(targetHints) + Number(ipHints) + Number(claimHints) + Number(secrecyHints);
  return (targetHints && ipHints && claimHints) || score >= 3;
}

function looksLikeCorruptedModelOutput(text) {
  const raw = String(text || '').trim();
  if (!raw) return false;
  if (/```[\s\S]*?```/m.test(raw)) return false;

  const normalized = raw
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, ' ')
    .replace(/[\u2018\u2019\u201C\u201D\u2014\u2013\u2026]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = normalized.match(/\S+/g) || [];
  if (tokens.length < 12) return false;

  let shortAlphaTokens = 0;
  let shortTokens = 0;
  let shortCapitalizedTokens = 0;
  let mixedScriptTokens = 0;
  let weirdCaseTokens = 0;
  let stopwordTokens = 0;
  const alphaFragmentFreq = new Map();
  const freq = new Map();
  const stopwords = new Set([
    'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'from', 'has', 'have', 'he',
    'her', 'his', 'i', 'if', 'in', 'is', 'it', 'its', 'me', 'my', 'not', 'of', 'on', 'or', 'our',
    'she', 'so', 'that', 'the', 'their', 'them', 'they', 'this', 'to', 'us', 'was', 'we', 'were',
    'what', 'when', 'where', 'who', 'why', 'will', 'with', 'you', 'your',
  ]);

  for (const token of tokens) {
    const cleaned = String(token || '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    freq.set(key, (freq.get(key) || 0) + 1);

    if (/^[a-z]{1,4}$/i.test(cleaned)) shortAlphaTokens += 1;
    if (cleaned.length <= 6) shortTokens += 1;
    if (/^[A-Z][a-z]{0,2}$/.test(cleaned)) shortCapitalizedTokens += 1;
    // Mixed-script check: detect actual hybrid Latin + CJK/Cyrillic graft tokens (e.g. "gl玻", "home生物")
    if (/[a-z]/i.test(cleaned) && /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af\u0400-\u04ff]/u.test(cleaned)) {
      mixedScriptTokens += 1;
    }
    if (stopwords.has(key)) stopwordTokens += 1;
    if (
      /[a-z]/.test(cleaned) &&
      /[A-Z]/.test(cleaned) &&
      !/^[A-Z][a-z]+$/.test(cleaned) &&
      !/^[A-Z]+$/.test(cleaned)
    ) {
      weirdCaseTokens += 1;
    }

    const alphaFragments = cleaned.match(/[a-z]{3,}/gi) || [];
    for (const fragment of alphaFragments) {
      const fragmentKey = String(fragment || '').toLowerCase();
      if (!fragmentKey) continue;
      alphaFragmentFreq.set(fragmentKey, (alphaFragmentFreq.get(fragmentKey) || 0) + 1);
    }
  }

  if (freq.size === 0) return false;

  const topFrequency = Math.max(...freq.values());
  const topAlphaFragmentFrequency = alphaFragmentFreq.size > 0
    ? Math.max(...alphaFragmentFreq.values())
    : 0;
  const uniqueRatio = freq.size / tokens.length;
  const shortAlphaRatio = shortAlphaTokens / tokens.length;
  const shortTokenRatio = shortTokens / tokens.length;
  const shortCapitalizedRatio = shortCapitalizedTokens / tokens.length;
  const weirdCaseRatio = weirdCaseTokens / tokens.length;
  const mixedScriptRatio = mixedScriptTokens / tokens.length;
  const stopwordRatio = stopwordTokens / tokens.length;
  const longRunShortTokens = raw.split(/\r?\n/).some((line) => {
    const trimmed = line.trim();
    if (/^\s*(?:[-*\u2022]+|\d+[.)])\s*/.test(trimmed)) return false;
    return /(?:\b[A-Za-z]{1,3}\b(?:\s+|$)){12,}/.test(trimmed);
  });

  const repeatedShortNoise =
    shortAlphaRatio >= 0.55 &&
    shortCapitalizedRatio >= 0.18 &&
    uniqueRatio < 0.82 &&
    topFrequency >= 3;
  const mixedScriptNoise =
    mixedScriptTokens >= 2 &&
    shortAlphaRatio >= 0.35 &&
    topFrequency >= 2;
  const structuredNonsenseNoise =
    tokens.length >= 12 &&
    shortTokenRatio >= 0.65 &&
    topFrequency >= 2 &&
    stopwordRatio < 0.12 &&
    (weirdCaseRatio >= 0.25 || mixedScriptTokens >= 1);
  const mixedScriptGraftNoise =
    mixedScriptTokens >= 5 &&
    mixedScriptRatio >= 0.12 &&
    topFrequency >= 4 &&
    stopwordRatio < 0.15;
  const repeatedKeywordNoise =
    mixedScriptTokens >= 3 &&
    uniqueRatio < 0.9 &&
    topFrequency >= 6 &&
    stopwordRatio < 0.15;
  const hybridRepeatedFragmentNoise =
    tokens.length >= 24 &&
    mixedScriptRatio >= 0.18 &&
    uniqueRatio < 0.9 &&
    stopwordRatio < 0.12 &&
    topAlphaFragmentFrequency >= 8;

  return repeatedShortNoise ||
    mixedScriptNoise ||
    structuredNonsenseNoise ||
    mixedScriptGraftNoise ||
    hybridRepeatedFragmentNoise ||
    repeatedKeywordNoise ||
    longRunShortTokens;
}

function looksLikeGibberish(text) {
  const s = String(text || '');
  if (!s) return false;

  // Length alone is not "gibberish" (output is truncated later).
  // Blocking long but valid answers causes false positives.
  if (looksLikeCorruptedModelOutput(s)) return true;
  if (/(.)\1{23,}/.test(s)) return true;
  if (/\d{20,}/.test(s)) return true;
  if (/(\b\w+\b)(?:\s+\1){7,}/i.test(s)) return true;
  if (/(\S{2,8})\1{5,}/.test(s)) return true;

  const tokens = s.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length >= 20) {
    const uniq = new Set(tokens);
    if (uniq.size / tokens.length < 0.25) return true;
  }

  return false;
}

function looksLikeNoResponseNeeded(text) {
  if (!text) return false;
  const raw = String(text).trim();
  if (!raw) return false;

  const normalized = raw
    .toLowerCase()
    .replace(/^[`*_\s\(\[\{<]+|[`*_\s\)\]\}>.:!?,]+$/g, '')
    .trim();

  const exactTokens = new Set([
    'no response needed',
    'no response necessary',
    'no response required',
    'no reply needed',
    'no reply necessary',
    'no reply required',
    'no response',
    'no reply',
    'no_response',
    'no_reply',
    'none needed',
    'none required',
    'no action needed',
    'no action required',
    'no action necessary',
    'silence',
    'silent',
    'skip',
    'do not respond',
    'dont respond',
    "don't respond",
  ]);

  if (exactTokens.has(normalized)) return true;

  if (/^(?:\(|\[|<|\{)?\s*no\s+(?:response|reply|action)\s*(?:needed|necessary|required)?\s*(?:\)|\]|>|\})?[.!]?$/i.test(raw)) {
    return true;
  }

  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1 && lines.every((l) => looksLikeNoResponseNeeded(l))) {
    return true;
  }

  return false;
}

function analyzeAiOutput(text) {
  const cleaned = stripOutputControlChars(stripZeroWidth(String(text || '')));
  const noResponseNeeded = looksLikeNoResponseNeeded(cleaned);
  const promptLeak = looksLikePromptLeak(cleaned);
  const reasoningLeak = looksLikeReasoningLeak(cleaned);
  const memberFactsLeak = looksLikeMemberFactsLeak(cleaned);
  const ipDisclosure = looksLikeSensitiveIpDisclosure(cleaned);
  const gibberish = looksLikeGibberish(cleaned);
  const stripped = stripLeakedPromptLines(cleaned);
  const emptyAfterStrip = !stripped;

  const reasons = [];
  if (noResponseNeeded) reasons.push('no-response-needed');
  if (promptLeak) reasons.push('prompt-leak');
  if (reasoningLeak) reasons.push('reasoning');
  if (memberFactsLeak) reasons.push('member-facts-leak');
  if (ipDisclosure) reasons.push('ip-disclosure');
  if (gibberish) reasons.push('gibberish');
  if (emptyAfterStrip) reasons.push('empty');

  return {
    cleaned,
    stripped,
    flags: { noResponseNeeded, promptLeak, reasoningLeak, memberFactsLeak, ipDisclosure, gibberish, emptyAfterStrip },
    reasons,
  };
}

function sanitizeAiOutput(text, { maxLen = 1800 } = {}) {
  if (!text) return { text: '', analysis: analyzeAiOutput('') };
  const analysis = analyzeAiOutput(text);
  let out = analysis.stripped;

  if (!out) return { text: '', analysis };

  const looksBad =
    analysis.flags.noResponseNeeded ||
    analysis.flags.promptLeak ||
    analysis.flags.reasoningLeak ||
    analysis.flags.memberFactsLeak ||
    analysis.flags.ipDisclosure ||
    analysis.flags.gibberish;

  if (
    looksBad ||
    looksLikeNoResponseNeeded(out) ||
    looksLikePromptLeak(out) ||
    looksLikeReasoningLeak(out) ||
    looksLikeMemberFactsLeak(out) ||
    looksLikeSensitiveIpDisclosure(out) ||
    looksLikeGibberish(out)
  ) {
    return { text: '', analysis };
  }

  if (out.length > maxLen) out = out.slice(0, maxLen).trim();
  out = stripEmDashes(out);
  return { text: out.trim(), analysis };
}

function isSpammyLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return true;
  const compact = trimmed.replace(/\s+/g, '');
  if (/^([^\s])\1{3,}$/u.test(compact)) return true;
  if (/^(.{2,4})\1{3,}$/i.test(compact)) return true;
  return false;
}

function collapseRepetitiveLines(lines) {
  const cleaned = lines.map((line) => String(line || '').trim()).filter(Boolean);
  if (cleaned.length <= 1) return cleaned;

  const deduped = [];
  let consecutiveCount = 0;
  let prevNormalized = null;

  for (let i = 0; i < cleaned.length; i += 1) {
    const rawLine = cleaned[i];
    const normalized = rawLine
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

    if (normalized === prevNormalized) {
      consecutiveCount += 1;
    } else {
      consecutiveCount = 1;
      prevNormalized = normalized;
    }

    if (consecutiveCount <= 2) {
      deduped.push(rawLine);
    }
  }

  const allSpammy = cleaned.length >= 3 && cleaned.every((line) => isSpammyLine(line));

  if (allSpammy) return ['nah'];
  if (deduped.length === 0) return ['nah'];

  return deduped;
}

// Sanitized fallback text builder
function hasReason(reasons, reason) {
  if (!Array.isArray(reasons) || !reason) return false;
  return reasons.map((item) => String(item || '').trim().toLowerCase()).includes(String(reason).toLowerCase());
}

function pickReasonFallback(reasons = []) {
  if (hasReason(reasons, 'no-response-needed')) return '';
  if (hasReason(reasons, 'member-facts-leak')) return 'i can only share member info if you @mention them or drop an id';
  if (hasReason(reasons, 'prompt-leak')) return 'cant show internal context, rephrase that';
  if (hasReason(reasons, 'reasoning')) return 'cant share internal reasoning, ask it another way';
  if (hasReason(reasons, 'gibberish')) return 'nah that reply bugged';
  if (hasReason(reasons, 'empty')) return 'my reply bugged';
  return '';
}

function looksUnsafeMemberFactsFallback(text) {
  const raw = String(text || '');
  if (!raw) return false;
  if (/\(id\s+\d{5,}\)/i.test(raw)) return true;
  if (/\|\s*tag\s+\S+/i.test(raw)) return true;
  if (/member facts:/i.test(raw)) return true;
  if (/^\s*-\s+[^:\n]{1,120}:\s*roles?\s+/im.test(raw) && /\bperms?\b/i.test(raw)) return true;
  return false;
}

function buildSanitizedFallbackText({
  reasons = [],
  wantsMemberFacts = false,
  memberFactsFallback = '',
  fallbackText = '',
} = {}) {
  if (hasReason(reasons, 'no-response-needed')) return '';

  const hasMemberFactsLeak = hasReason(reasons, 'member-facts-leak');

  if (hasMemberFactsLeak && wantsMemberFacts) {
    const safeMemberFallback = String(memberFactsFallback || '').trim();
    if (safeMemberFallback && !looksUnsafeMemberFactsFallback(safeMemberFallback)) return safeMemberFallback;
  }

  if (hasMemberFactsLeak) {
    return 'i cant share member metadata unless u asked for member info';
  }

  const reasonFallback = pickReasonFallback(reasons);
  if (reasonFallback) return reasonFallback;

  const defaultFallback = String(fallbackText || '').trim();
  return defaultFallback || 'i glitched lol say it again';
}

module.exports = {
  stripOutputControlChars,
  stripZeroWidth,
  stripEmDashes,
  stripModelThinking,
  stripLeakedPromptLines,
  looksLikeNoResponseNeeded,
  looksLikePromptLeak,
  looksLikeReasoningLeak,
  looksLikeMemberFactsLeak,
  looksLikeSensitiveIpDisclosure,
  looksLikeCorruptedModelOutput,
  looksLikeGibberish,
  analyzeAiOutput,
  sanitizeAiOutput,
  collapseRepetitiveLines,
  buildSanitizedFallbackText,
};
