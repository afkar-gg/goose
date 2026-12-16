const { inferenceRequest } = require('./inferenceRequest');
const HF_CHAT_URL = 'https://router.huggingface.co/v1/chat/completions';
const HF_MODELS_URL = 'https://huggingface.co/api/models';
const KIMI_MODEL_PREFIX = 'moonshotai/kimi-k2';
const KIMI_MIN_CHAT_MAX_TOKENS = 4096;
const KIMI_EMPTY_RETRY_MAX_TOKENS = 8192;
const DEEPSEEK_MODEL_PREFIX = 'deepseek-ai/deepseek-';
const DEEPSEEK_MIN_CHAT_MAX_TOKENS = 220;
const DEEPSEEK_EMPTY_RETRY_MAX_TOKENS = 420;

const { extractRetryAfterMs } = require('../utils/retryAfter');
const { parseOpenAiText } = require('../utils/openai');

function isKimiModel(model) {
  const normalized = String(model || '').trim().toLowerCase();
  return normalized.startsWith(KIMI_MODEL_PREFIX);
}

function isDeepSeekModel(model) {
  const normalized = String(model || '').trim().toLowerCase();
  return normalized.startsWith(DEEPSEEK_MODEL_PREFIX);
}

function normalizeChatMaxTokens({ model, maxTokens }) {
  const parsed = Number(maxTokens);
  const requested = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 220;
  if (isKimiModel(model)) {
    return Math.max(requested, KIMI_MIN_CHAT_MAX_TOKENS);
  }
  if (isDeepSeekModel(model)) {
    return Math.max(requested, DEEPSEEK_MIN_CHAT_MAX_TOKENS);
  }
  return requested;
}

function resolveEmptyChatContentRetryMaxTokens(model) {
  if (isKimiModel(model)) return KIMI_EMPTY_RETRY_MAX_TOKENS;
  if (isDeepSeekModel(model)) return DEEPSEEK_EMPTY_RETRY_MAX_TOKENS;
  return 0;
}

function shouldRetryEmptyChatContent({ model, maxTokens }) {
  const retryMaxTokens = resolveEmptyChatContentRetryMaxTokens(model);
  return retryMaxTokens > 0 && Number(maxTokens || 0) < retryMaxTokens;
}

function normalizeAuthKey(apiKey) {
  const token = String(apiKey || '').trim();
  if (!token) throw new Error('Missing HUGGINGFACE_API_KEY');
  if (!/^hf_[a-zA-Z0-9_-]{16,}$/.test(token)) {
    throw new Error('Invalid HUGGINGFACE_API_KEY format');
  }
  return token;
}

async function huggingfaceChatCompletion({
  apiKey,
  messages,
  model = 'meta-llama/Llama-3.3-70B-Instruct',
  temperature = 0.9,
  maxTokens = 220,
  timeoutMs = 90_000,
}) {
  const token = normalizeAuthKey(apiKey);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const normalizedMaxTokens = normalizeChatMaxTokens({ model, maxTokens });
  const payload = {
    model,
    messages,
    temperature,
    max_tokens: normalizedMaxTokens,
  };

  // Kimi supports "thinking" mode controls; disable it to avoid reasoning leaks.
  if (isKimiModel(model)) {
    payload.thinking = { type: 'disabled' };
  }

  try {
    const res = await inferenceRequest('huggingface', HF_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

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
      const err = new Error(`Hugging Face chat error ${res.status}: ${rawBody}`);
      err.code = 'HF_HTTP_ERROR';
      err.status = res.status;
      err.body = rawBody;
      err.model = model;
      const retryAfterMs = extractRetryAfterMs({ headers: res.headers, body: rawBody });
      if (retryAfterMs > 0) {
        err.retryAfterMs = retryAfterMs;
        err.retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
      }
      throw err;
    }

    const content = parseOpenAiText(data?.choices?.[0]?.message?.content);
    if (!content && shouldRetryEmptyChatContent({ model, maxTokens: normalizedMaxTokens })) {
      payload.max_tokens = resolveEmptyChatContentRetryMaxTokens(model);
      const retryRes = await inferenceRequest('huggingface', HF_CHAT_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const retryRawBody = await retryRes.text().catch(() => '');
      let retryData = null;
      if (retryRawBody) {
        try {
          retryData = JSON.parse(retryRawBody);
        } catch {
          retryData = null;
        }
      }

      if (!retryRes.ok) {
        const err = new Error(`Hugging Face chat retry error ${retryRes.status}: ${retryRawBody}`);
        err.code = 'HF_HTTP_ERROR';
        err.status = retryRes.status;
        err.body = retryRawBody;
        err.model = model;
        const retryAfterMs = extractRetryAfterMs({ headers: retryRes.headers, body: retryRawBody });
        if (retryAfterMs > 0) {
          err.retryAfterMs = retryAfterMs;
          err.retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
        }
        throw err;
      }

      const retryContent = parseOpenAiText(retryData?.choices?.[0]?.message?.content);
      if (retryContent) return retryContent;
    }

    if (!content) {
      const err = new Error('Hugging Face returned empty assistant content');
      err.code = 'HF_EMPTY_CONTENT';
      err.model = model;
      err.body = rawBody;
      throw err;
    }

    return content;
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error(`Hugging Face request timed out after ${timeoutMs}ms`);
      timeoutErr.code = 'HF_TIMEOUT';
      timeoutErr.timeoutMs = timeoutMs;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function runVisionPrompt({
  apiKey,
  imageBuffer,
  imageMimeType = 'image/jpeg',
  model = 'meta-llama/Llama-3.2-11B-Vision-Instruct',
  prompt,
  temperature = 0.1,
  timeoutMs = 45_000,
  maxTokens = 320,
}) {
  const token = normalizeAuthKey(apiKey);
  if (!imageBuffer) throw new Error('Missing image buffer');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const mime = String(imageMimeType || '').toLowerCase().trim();
  const safeMime = /^image\/[a-z0-9.+-]+$/.test(mime) ? mime : 'image/jpeg';
  const dataUrl = `data:${safeMime};base64,${imageBuffer.toString('base64')}`;

  try {
    const res = await inferenceRequest('huggingface', HF_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
        temperature,
        max_tokens: maxTokens,
      }),
      signal: controller.signal,
    });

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
      const err = new Error(`Hugging Face vision error ${res.status}: ${rawBody}`);
      err.code = 'HF_VISION_HTTP_ERROR';
      err.status = res.status;
      err.body = rawBody;
      err.model = model;
      const retryAfterMs = extractRetryAfterMs({ headers: res.headers, body: rawBody });
      if (retryAfterMs > 0) {
        err.retryAfterMs = retryAfterMs;
        err.retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
      }
      throw err;
    }

    const content = parseOpenAiText(data?.choices?.[0]?.message?.content);
    if (!content) {
      const err = new Error('Hugging Face vision returned empty content');
      err.code = 'HF_EMPTY_CONTENT';
      err.model = model;
      throw err;
    }

    return content;
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error(`Hugging Face vision request timed out after ${timeoutMs}ms`);
      timeoutErr.code = 'HF_TIMEOUT';
      timeoutErr.timeoutMs = timeoutMs;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function huggingfaceImageCaption({
  apiKey,
  imageBuffer,
  imageMimeType = 'image/jpeg',
  model = 'meta-llama/Llama-3.2-11B-Vision-Instruct',
  timeoutMs = 45_000,
}) {
  return runVisionPrompt({
    apiKey,
    imageBuffer,
    imageMimeType,
    model,
    timeoutMs,
    maxTokens: 180,
    prompt: 'Describe this image in one concise sentence. Include visible text only if clearly readable.',
  });
}

async function huggingfaceImageOcr({
  apiKey,
  imageBuffer,
  imageMimeType = 'image/jpeg',
  model = 'meta-llama/Llama-3.2-11B-Vision-Instruct',
  temperature = 0.1,
  timeoutMs = 45_000,
}) {
  return runVisionPrompt({
    apiKey,
    imageBuffer,
    imageMimeType,
    model,
    temperature,
    timeoutMs,
    maxTokens: 320,
    prompt: 'Extract all readable text from this image. Return only the text, no extra commentary.',
  });
}

async function listHuggingFaceModels({
  apiKey = '',
  timeoutMs = 15_000,
  limit = 50,
  pipelineTag = 'text-generation',
} = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const url = new URL(HF_MODELS_URL);
  url.searchParams.set('sort', 'downloads');
  url.searchParams.set('direction', '-1');
  url.searchParams.set('limit', String(Math.max(1, Math.min(200, Number(limit) || 50))));
  if (pipelineTag) {
    url.searchParams.set('pipeline_tag', String(pipelineTag));
  }

  const headers = {};
  const token = String(apiKey || '').trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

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
      const err = new Error(`Hugging Face models error ${res.status}: ${rawBody}`);
      err.code = 'HF_MODELS_HTTP_ERROR';
      err.status = res.status;
      err.body = rawBody;
      const retryAfterMs = extractRetryAfterMs({ headers: res.headers, body: rawBody });
      if (retryAfterMs > 0) {
        err.retryAfterMs = retryAfterMs;
        err.retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
      }
      throw err;
    }

    const rows = Array.isArray(data) ? data : [];
    return rows
      .map((item) => String(item?.id || '').trim())
      .filter(Boolean)
      .slice(0, Math.max(1, Math.min(200, Number(limit) || 50)));
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  huggingfaceChatCompletion,
  huggingfaceImageCaption,
  huggingfaceImageOcr,
  listHuggingFaceModels,
};
