/**
 * Web search utilities — DuckDuckGo search, URL extraction, page fetching.
 */

const dns = require('node:dns/promises');
const net = require('node:net');

const {
  WEB_SEARCH_MAX_RESULTS,
  WEB_SEARCH_MAX_PAGES,
  WEB_SEARCH_MAX_PAGE_CHARS,
  WEB_URL_MAX_FETCHES,
  WEB_SEARCH_PROVIDER,
  WEB_SEARCH_API_KEY,
  WEB_SEARCH_COUNTRY,
  WEB_SEARCH_LOCALE,
} = require('../services/runtimeConfig');
const { computeRetryDelayMs } = require('./retry');
const { sleep } = require('./time');

const MAX_WEB_RESULTS = WEB_SEARCH_MAX_RESULTS;
const MAX_WEB_PAGES = WEB_SEARCH_MAX_PAGES;
const MAX_WEB_PAGE_CHARS = WEB_SEARCH_MAX_PAGE_CHARS;
const MAX_URL_FETCHES = WEB_URL_MAX_FETCHES;

const MAX_QUERY_CHARS = 400;

const SERPER_API_KEY =
  String(WEB_SEARCH_PROVIDER || '').toLowerCase() === 'serper' || WEB_SEARCH_API_KEY
    ? String(WEB_SEARCH_API_KEY || '').trim()
    : '';

const FETCH_RETRY_CONFIG = Object.freeze({
  maxAttempts: 2,
  baseDelayMs: 200,
  maxDelayMs: 600,
});

function logWebSearchEvent(event, details = {}) {
  console.error(`[web-search] ${event}`, details);
}

function isPrivateIpv4(ip) {
  const parts = String(ip || '').split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function isBlockedIp(ip) {
  const normalized = String(ip || '').trim().toLowerCase();
  const family = net.isIP(normalized);
  if (family === 4) return isPrivateIpv4(normalized);
  if (family === 6) {
    return (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb')
    );
  }
  return false;
}

function isBlockedHostname(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  return isBlockedIp(host);
}

function isBlockedWebUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
    return isBlockedHostname(url.hostname);
  } catch {
    return true;
  }
}

function hasBlockedLocalReference(text) {
  const raw = String(text || '').toLowerCase();
  if (/\blocalhost\b|\.local\b/.test(raw)) return true;
  if (/\b(?:0|10|127)\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(raw)) return true;
  if (/\b169\.254\.\d{1,3}\.\d{1,3}\b/.test(raw)) return true;
  if (/\b192\.168\.\d{1,3}\.\d{1,3}\b/.test(raw)) return true;
  if (/\b172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b/.test(raw)) return true;
  if (/(?:^|[^a-f0-9])(?:::1|fc[0-9a-f]{2}:|fd[0-9a-f]{2}:|fe8[0-9a-f]:|fe9[0-9a-f]:|fea[0-9a-f]:|feb[0-9a-f]:)/i.test(raw)) return true;
  return extractUrls(raw).some((url) => isBlockedWebUrl(url));
}

async function assertPublicFetchTarget(value) {
  if (isBlockedWebUrl(value)) throw new Error('Blocked local/private URL');
  const url = new URL(String(value || '').trim());
  const records = await dns.lookup(url.hostname, { all: true }).catch(() => []);
  if (records.some((record) => isBlockedIp(record.address))) {
    throw new Error('Blocked local/private URL target');
  }
}

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripHtmlTags(html) {
  if (!html) return '';
  let out = String(html);
  out = out.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  out = out.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  out = out.replace(/<\/(p|div|br|li|h[1-6])>/gi, '\n');
  out = out.replace(/<[^>]+>/g, ' ');
  out = out.replace(/\s+/g, ' ').trim();
  return decodeHtmlEntities(out);
}

/**
 * Best-effort extraction of a page's published/updated date from common
 * meta tags, used to give freshness signal alongside search results.
 * Returns an ISO-8601 string, or null if nothing usable was found.
 */
function extractPublishedDate(html) {
  if (!html) return null;
  const raw = String(html);
  const patterns = [
    /<meta[^>]+(?:property|name)=["']article:published_time["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+(?:property|name)=["']article:modified_time["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+name=["']date["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+name=["']pubdate["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+itemprop=["']datePublished["'][^>]+content=["']([^"']+)["']/i,
    /<time[^>]+datetime=["']([^"']+)["']/i,
  ];
  for (const re of patterns) {
    const match = raw.match(re);
    if (match && match[1]) {
      const parsed = new Date(match[1]);
      if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
    }
  }
  return null;
}

const POLITE_PREFIX_RE = /^\s*(?:please\s+|kindly\s+)?(?:(?:can|could|would|will)\s+you\s+)?(?:please\s+)?(?:go\s+|also\s+)?/i;

const COLON_SEARCH_PREFIX_RE = /^\s*(?:please\s+)?(?:search|web|lookup|look\s+up|google)\s*:\s*/i;

const STRONG_SEARCH_VERB_RE = /^(?:search(?:\s+(?:the\s+web|online|google|internet))?|browse|look\s*up|google|research|verify|fact[\s-]?check)\b\s*(?:on|for|about)?\s*(?:the\s+web|online|google|internet)?\s*[:\-]?\s*/i;

const RECENCY_RE = /\b(?:current(?:ly)?|latest|newest|recent|today|tonight|now|right\s+now|at\s+the\s+moment|these\s+days|this\s+(?:week|month|year)|so\s+far|up\s+to\s+date|real[\s-]?time|live|breaking|just\s+(?:released|came\s+out|launched|dropped|announced))\b/i;

const VOLATILE_NOUN_RE = /\b(?:price|prices|pricing|cost|costs|ccu|concurrent(?:s|ly)?|player[\s-]?count|players?\s+online|active\s+users?|analytics|stats|statistics|engagement|rank(?:ing|ings)?|score|scores|standing|standings|leaderboard|weather|temperature|forecast|exchange\s+rate|stock\s+price|market\s+cap|valuation|downloads?|subscriber[\s-]?count|follower[\s-]?count|release\s+date|patch\s+notes?|changelog|version|roadmap|schedule|earnings|revenue|marketplace\s+listing|server\s+count|latency|uptime|status|outage|incident|deaths?|casualt(?:y|ies)|population|headlines?|news\s+(?:about|on|for))\b/i;

const QUESTION_MARK_RE = /\?\s*$/;

const QUESTION_LEAD_RE = /^\s*(?:who|what|whats|what's|when|where|which|how\s+many|how\s+much|how|is|are|was|were|do|does|did|can|could|would|should|will)\b/i;

const NOISE_ONLY_RE = /^(?:hey|hi|hello|yo|sup|thanks|thank\s+you|ty|ok|okay|lol|haha|good\s+morning|good\s+night|gm|gn)\b[.!]?$/i;

// Volatile nouns are stale the moment they are written, so they fire without
// needing question phrasing. Weak verbs like "check" are excluded so that
// "check out this song" never becomes a paid search.
function extractWebSearchQuery(text) {
  const raw = String(text || '').trim();
  if (!raw) return '';

  const withoutPolite = raw.replace(POLITE_PREFIX_RE, '');

  const colon = withoutPolite.match(COLON_SEARCH_PREFIX_RE);
  if (colon && colon[0].trim()) {
    const rest = withoutPolite.slice(colon[0].length).trim();
    if (rest && !NOISE_ONLY_RE.test(rest)) return rest;
  }

  const strong = withoutPolite.match(STRONG_SEARCH_VERB_RE);
  if (strong && strong[0].trim()) {
    const rest = withoutPolite.slice(strong[0].length).trim();
    if (rest && !NOISE_ONLY_RE.test(rest)) return rest;
  }

  if (VOLATILE_NOUN_RE.test(raw)) return raw;
  if (RECENCY_RE.test(raw) && (QUESTION_MARK_RE.test(raw) || QUESTION_LEAD_RE.test(raw))) return raw;

  return '';
}

function extractUrls(text) {
  const t = String(text || '');
  const urls = [];
  const re = /\bhttps?:\/\/[^\s<>()]+/gi;
  let match;
  while ((match = re.exec(t)) && urls.length < MAX_URL_FETCHES) {
    const raw = match[0].replace(/[)\].,!?]+$/g, '');
    if (!isBlockedWebUrl(raw) && !urls.includes(raw)) urls.push(raw);
  }
  return urls;
}

function resolveDuckDuckGoUrl(href) {
  if (!href) return '';
  try {
    const url = new URL(href, 'https://duckduckgo.com');
    if (url.hostname.includes('duckduckgo.com') && url.pathname === '/l/') {
      const uddg = url.searchParams.get('uddg');
      if (uddg) return decodeURIComponent(uddg);
    }
    return href;
  } catch {
    return href;
  }
}

function normalizeDomain(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return String(rawUrl || '').toLowerCase();
  }
}

/**
 * Rank candidate results (results with a usable snippet first, ties broken
 * by original order) then dedupe so a single domain can't dominate the list.
 */
function rankAndDedupeResults(candidates, maxResults) {
  const ranked = candidates
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      // A dated source is worth more than an undated one, because the model
      // cannot tell the user how stale the answer is otherwise.
      const aDated = a.item.publishedAt || a.item.approxDate ? 1 : 0;
      const bDated = b.item.publishedAt || b.item.approxDate ? 1 : 0;
      if (aDated !== bDated) return bDated - aDated;
      const aHasSnippet = a.item.snippet ? 1 : 0;
      const bHasSnippet = b.item.snippet ? 1 : 0;
      if (aHasSnippet !== bHasSnippet) return bHasSnippet - aHasSnippet;
      return a.index - b.index;
    })
    .map(({ item }) => item);

  const deduped = [];
  const seenDomains = new Set();
  for (const item of ranked) {
    const domain = normalizeDomain(item.url);
    if (seenDomains.has(domain)) continue;
    seenDomains.add(domain);
    deduped.push(item);
    if (deduped.length >= maxResults) break;
  }
  return deduped;
}

async function fetchWithRetry(url, fetchOptions, { label, context = {} } = {}) {
  const { maxAttempts, baseDelayMs, maxDelayMs } = FETCH_RETRY_CONFIG;
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const res = await fetch(url, fetchOptions);
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        const delay = computeRetryDelayMs(err, attempt, { baseDelayMs, maxDelayMs });
        logWebSearchEvent(`${label}_retry`, {
          ...context,
          attempt,
          delayMs: delay,
          error: err?.message || String(err),
        });
        await sleep(delay);
        continue;
      }
      logWebSearchEvent(`${label}_failed`, {
        ...context,
        attempts: attempt,
        error: err?.message || String(err),
      });
    }
  }
  throw lastErr;
}

async function fetchWebPageText(url, opts = {}) {
  const emptyResult = opts.withMeta ? { text: '', publishedAt: null } : '';
  if (!url) return emptyResult;

  await assertPublicFetchTarget(url);

  const res = await fetchWithRetry(
    url,
    {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'text/html,application/xhtml+xml',
      },
    },
    { label: 'fetch', context: { url } },
  );

  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  const isText =
    contentType.includes('text/html') ||
    contentType.includes('text/plain') ||
    contentType.includes('application/json') ||
    contentType.includes('application/xml') ||
    contentType.includes('text/xml');
  if (!isText) return emptyResult;

  const html = await res.text();
  const text = stripHtmlTags(html).slice(0, MAX_WEB_PAGE_CHARS);
  if (opts.withMeta) {
    return { text, publishedAt: extractPublishedDate(html) };
  }
  return text;
}

function normalizeSerperDate(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  return null;
}

function normalizeSerperApproxDate(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) return `Approx. ${parsed.toUTCString()}`;
  return raw;
}

async function searchWithSerper(query, apiKey = SERPER_API_KEY) {
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('Serper API key is not configured');

  const body = { q: query, num: MAX_WEB_RESULTS * 2 };
  if (WEB_SEARCH_COUNTRY) body.gl = WEB_SEARCH_COUNTRY;
  if (WEB_SEARCH_LOCALE) body.hl = WEB_SEARCH_LOCALE;

  const res = await fetchWithRetry(
    'https://google.serper.dev/search',
    {
      method: 'POST',
      headers: {
        'X-API-KEY': key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    { label: 'serper', context: { query } },
  );

  const data = await res.json();
  const candidates = [];

  const newsRes = await fetchWithRetry(
    'https://google.serper.dev/news',
    {
      method: 'POST',
      headers: {
        'X-API-KEY': key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    { label: 'serper_news', context: { query } },
  ).catch((err) => {
    logWebSearchEvent('serper_news_failed', { query, error: err?.message || String(err) });
    return null;
  });

  const newsData = newsRes ? await newsRes.json().catch(() => null) : null;
  for (const item of Array.isArray(newsData?.news) ? newsData.news : []) {
    const url = String(item?.link || '').trim();
    if (!url || isBlockedWebUrl(url)) continue;
    candidates.push({
      title: decodeHtmlEntities(stripHtmlTags(item?.title || 'Untitled')),
      url,
      snippet: decodeHtmlEntities(stripHtmlTags(item?.snippet || '')),
      content: '',
      publishedAt: normalizeSerperDate(item?.date),
      source: String(item?.source || ''),
      approxDate: normalizeSerperApproxDate(item?.date),
      isNews: true,
    });
  }

  const kg = data?.knowledgeGraph;
  if (kg && (kg.description || kg.title)) {
    const url = String(kg.descriptionLink || '').trim();
    const snippetParts = [kg.description, kg.type ? `Type: ${kg.type}` : ''];
    if (kg.attributes && typeof kg.attributes === 'object') {
      for (const [k, v] of Object.entries(kg.attributes)) {
        if (v === undefined || v === null || v === '') continue;
        snippetParts.push(`${k}: ${Array.isArray(v) ? v.join(', ') : v}`);
      }
    }
    const snippet = snippetParts.filter(Boolean).join(' | ');
    if (!url || !isBlockedWebUrl(url)) {
      candidates.push({
        title: String(kg.title || 'Knowledge graph'),
        url: url || '',
        snippet,
        content: snippet,
        publishedAt: null,
        source: kg.descriptionSource ? String(kg.descriptionSource) : '',
        approxDate: '',
      });
    }
  }

  for (const item of Array.isArray(data?.organic) ? data.organic : []) {
    const url = String(item?.link || '').trim();
    if (!url || isBlockedWebUrl(url)) continue;
    candidates.push({
      title: decodeHtmlEntities(stripHtmlTags(item?.title || 'Untitled')),
      url,
      snippet: decodeHtmlEntities(stripHtmlTags(item?.snippet || '')),
      content: '',
      publishedAt: normalizeSerperDate(item?.date),
      source: '',
      approxDate: normalizeSerperApproxDate(item?.date),
    });
  }

  for (const item of Array.isArray(data?.news) ? data.news : []) {
    const url = String(item?.link || '').trim();
    if (!url || isBlockedWebUrl(url)) continue;
    candidates.push({
      title: decodeHtmlEntities(stripHtmlTags(item?.title || 'Untitled')),
      url,
      snippet: decodeHtmlEntities(stripHtmlTags(item?.snippet || '')),
      content: '',
      publishedAt: null,
      source: String(item?.source || ''),
      approxDate: String(item?.date || '').trim(),
    });
  }

  const ranked = rankAndDedupeResults(candidates, MAX_WEB_RESULTS);
  logWebSearchEvent('serper_complete', {
    query,
    candidateCount: candidates.length,
    resultCount: ranked.length,
    datedCount: ranked.filter((r) => r.publishedAt || r.approxDate).length,
  });

  return enrichWithPageText(ranked);
}

// Serper's /search organic hits carry no date field at all, so page text is the
// only reliable source of a publication date. Results past the fetch budget keep
// their snippet instead of being dropped, so the model still sees every hit.
async function enrichWithPageText(results) {
  const enriched = [];

  for (const r of results.slice(0, MAX_WEB_PAGES)) {
    try {
      const { text, publishedAt } = await fetchWebPageText(r.url, { withMeta: true });
      enriched.push({
        ...r,
        content: text || r.content || '',
        publishedAt: publishedAt || r.publishedAt || null,
      });
    } catch (err) {
      logWebSearchEvent('page_fetch_failed', { url: r.url, error: err?.message || String(err) });
      enriched.push({ ...r, publishedAt: r.publishedAt || null });
    }
  }

  for (const r of results.slice(MAX_WEB_PAGES)) {
    enriched.push({ ...r, content: '' });
  }

  return enriched;
}

async function performDuckDuckGoSearch(query) {
  const url = `https://duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const res = await fetchWithRetry(
    url,
    { headers: { 'User-Agent': 'Mozilla/5.0' } },
    { label: 'search', context: { query } },
  );
  const html = await res.text();

  const candidates = [];
  const candidateCap = MAX_WEB_RESULTS * 3;
  const linkRe = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRe = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<div[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/div>/i;

  let match;
  while ((match = linkRe.exec(html)) && candidates.length < candidateCap) {
    const href = resolveDuckDuckGoUrl(match[1]);
    const title = decodeHtmlEntities(stripHtmlTags(match[2]));
    const snippetMatch = html.slice(match.index).match(snippetRe);
    const snippet = snippetMatch ? decodeHtmlEntities(stripHtmlTags(snippetMatch[1] || snippetMatch[2])) : '';
    if (href && !isBlockedWebUrl(href)) candidates.push({ title, url: href, snippet });
  }

  const results = rankAndDedupeResults(candidates, MAX_WEB_RESULTS);

  const pages = await enrichWithPageText(results);

  logWebSearchEvent('search_complete', { query, resultCount: pages.length });

  return pages;
}

// Serper is preferred because it returns publication dates and does not break
// when a search engine changes its markup. DuckDuckGo scraping is the fallback
// for when no API key is configured.
async function performWebSearch(query) {
  if (!query) return [];
  if (hasBlockedLocalReference(query)) return [];

  const trimmed = String(query).trim().slice(0, MAX_QUERY_CHARS);

  let ranked = null;
  if (SERPER_API_KEY) {
    try {
      ranked = await searchWithSerper(trimmed);
    } catch (err) {
      logWebSearchEvent('serper_failed_falling_back', {
        query: trimmed,
        error: err?.message || String(err),
      });
      ranked = null;
    }
  }

  if (ranked && ranked.length > 0) {
    return ranked;
  }
  if (SERPER_API_KEY && ranked && ranked.length === 0) {
    logWebSearchEvent('serper_empty_no_fallback', { query: trimmed });
    return [];
  }

  return performDuckDuckGoSearch(trimmed);
}

module.exports = {
  decodeHtmlEntities,
  stripHtmlTags,
  extractWebSearchQuery,
  extractUrls,
  extractPublishedDate,
  isBlockedWebUrl,
  hasBlockedLocalReference,
  resolveDuckDuckGoUrl,
  fetchWebPageText,
  performWebSearch,
  performDuckDuckGoSearch,
  searchWithSerper,
};
