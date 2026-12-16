const { inferenceRequest } = require('./inferenceRequest');
const GEMINI_MEDIA_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_GEMINI_MEDIA_MODEL = 'gemini-3.6-flash';

function extractGeminiMediaText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((part) => (typeof part === 'string' ? part : String(part?.text || '')))
    .join('')
    .trim();
}

async function geminiMediaAnalyze({
  apiKey = '',
  media = [],
  prompt = '',
  model = DEFAULT_GEMINI_MEDIA_MODEL,
  temperature = 0.2,
  maxOutputTokens = 2048,
  timeoutMs = 60_000,
} = {}) {
  if (!apiKey) throw new Error('Missing Gemini API key');
  if (!/^(AQ\.|AIza)[a-zA-Z0-9_-]{20,}$/.test(apiKey)) throw new Error('Expected a Google Gemini API key');
  if (!model) throw new Error('Missing Gemini media model');

  const inlineParts = media
    .map((item) => {
      const mimeType = String(item?.mimeType || item?.mime_type || '').trim();
      const data = item?.base64 || item?.data;
      if (!mimeType || typeof data !== 'string' || !data) return null;
      return { inline_data: { mime_type: mimeType, data } };
    })
    .filter(Boolean);
  if (inlineParts.length === 0) throw new Error('Gemini media analyze requires at least one media part');

  const url = `${GEMINI_MEDIA_BASE_URL}/models/${encodeURIComponent(model)}:generateContent`;
  const payload = {
    contents: [
      {
        role: 'user',
        parts: [{ text: String(prompt || '') }, ...inlineParts],
      },
    ],
    generationConfig: {
      temperature,
      maxOutputTokens,
      topP: 0.95,
    },
  };

  const controller = new AbortController();
  let didTimeout = false;
  const timer = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);

  let res;
  try {
    res = await inferenceRequest('gemini', url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (fetchErr) {
    const isAbort = fetchErr?.name === 'AbortError';
    const err = new Error(
      isAbort && didTimeout
        ? `Gemini media request timed out after ${timeoutMs}ms`
        : `Gemini media request failed: ${fetchErr?.message || fetchErr}`,
    );
    err.code = isAbort
      ? didTimeout
        ? 'GEMINI_MEDIA_TIMEOUT'
        : 'GEMINI_MEDIA_ABORTED'
      : 'GEMINI_MEDIA_FETCH_FAILED';
    err.model = model;
    if (didTimeout) err.timeoutMs = timeoutMs;
    err.cause = fetchErr;
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const rawBody = await res.text().catch(() => '');
  let data = null;
  if (rawBody) {
    try {
      data = JSON.parse(rawBody);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const err = new Error(`Gemini media error ${res.status}`);
    err.code = 'GEMINI_MEDIA_HTTP_ERROR';
    err.status = res.status;
    err.model = model;
    throw err;
  }

  if (!data) {
    const err = new Error('Gemini media returned non-JSON success response');
    err.code = 'GEMINI_MEDIA_BAD_JSON';
    err.status = res.status;
    err.model = model;
    throw err;
  }

  const text = extractGeminiMediaText(data);
  const finishReason = data?.candidates?.[0]?.finishReason || '';
  if (!text) {
    const err = new Error(
      `Gemini media returned empty content (finishReason=${finishReason})`,
    );
    err.code = 'GEMINI_MEDIA_EMPTY_CONTENT';
    err.status = res.status;
    err.model = model;
    err.finishReason = finishReason;
    throw err;
  }

  return text;
}

module.exports = {
  GEMINI_MEDIA_BASE_URL,
  DEFAULT_GEMINI_MEDIA_MODEL,
  extractGeminiMediaText,
  geminiMediaAnalyze,
};
