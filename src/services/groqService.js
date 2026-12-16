const { inferenceRequest } = require('./inferenceRequest');
const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';
const GROQ_CHAT_RETRY_CONFIG = Object.freeze({
  maxRetries: 2,
  baseDelayMs: 250,
  maxDelayMs: 750,
});

const { truncateForLog } = require('../utils/text');
const { extractRetryAfterMs } = require('../utils/retryAfter');
const { parseOpenAiText } = require('../utils/openai');
const { sleep } = require('../utils/time');
const { computeRetryDelayMs } = require('../utils/retry');

function logGroqDebug(event) {
  console.error(`[groq] ${event}`);
}

function isRetryableChatError(err) {
  const status = Number(err?.status);
  if ([408, 409, 422, 500, 502, 503, 504].includes(status)) return true;
  if (err?.name === 'AbortError') return true;
  return ['GROQ_FETCH_FAILED', 'GROQ_ABORTED', 'GROQ_TIMEOUT'].includes(err?.code);
}

function isGroqReasoningModel(modelName) {
  const name = String(modelName || '').trim().toLowerCase();
  if (!name) return false;
  return (
    name.includes('gpt-oss') ||
    name.includes('deepseek-r1') ||
    name.includes('deepseek-reasoner') ||
    name.includes('qwq') ||
    name.includes('qwen-qwq') ||
    name.includes('r1-distill') ||
    name.includes('reasoner') ||
    name.startsWith('openai/gpt-oss')
  );
}

async function groqChatCompletion({
  apiKey,
  messages,
  model = 'llama-3.3-70b-versatile',
  temperature = 0.9,
  maxTokens = 220,
  maxCompletionTokens = null,
  reasoningFormat = null,
  timeoutMs = 90_000,
  tools = null,
  toolChoice = null,
}) {
  if (!apiKey) throw new Error('Missing GROQ_API_KEY');

  const controller = new AbortController();
  let didTimeout = false;
  const timeout = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);

  async function attempt(modelName) {
    const isReasoning = isGroqReasoningModel(modelName);
    const tokenLimit = Number.isInteger(maxCompletionTokens) && maxCompletionTokens > 0
      ? maxCompletionTokens
      : (isReasoning ? Math.max(Number(maxTokens) * 4 || 1024, 1024) : (Number(maxTokens) || 220));

    const payload = {
      model: modelName,
      messages,
      temperature,
      max_completion_tokens: tokenLimit,
    };

    if (Array.isArray(tools) && tools.length > 0) {
      payload.tools = tools;
      if (toolChoice) {
        payload.tool_choice = toolChoice;
      }
    }

    if (isReasoning || reasoningFormat) {
      payload.reasoning_format = reasoningFormat || 'hidden';
    }

    let res;
    try {
      res = await inferenceRequest('groq', GROQ_CHAT_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (fetchErr) {
      const isAbort = fetchErr?.name === 'AbortError';
      const err = new Error(
        isAbort && didTimeout
          ? `Groq request timed out after ${timeoutMs}ms`
          : `Groq request failed: ${fetchErr?.message || fetchErr}`
      );
      err.code = isAbort ? (didTimeout ? 'GROQ_TIMEOUT' : 'GROQ_ABORTED') : 'GROQ_FETCH_FAILED';
      err.model = modelName;
      if (didTimeout) err.timeoutMs = timeoutMs;
      err.cause = fetchErr;
      logGroqDebug('request_failed', {
        model: modelName,
        code: err.code,
        timeoutMs: didTimeout ? timeoutMs : '',
        error: truncateForLog(fetchErr?.message || fetchErr),
      });
      throw err;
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
      const err = new Error(`Groq chat error ${res.status}: ${rawBody}`);
      err.code = 'GROQ_HTTP_ERROR';
      err.status = res.status;
      err.body = rawBody;
      err.model = modelName;
      err.finishReason = data?.choices?.[0]?.finish_reason || '';
      const retryAfterMs = extractRetryAfterMs({ headers: res.headers, body: rawBody });
      if (retryAfterMs > 0) {
        err.retryAfterMs = retryAfterMs;
        err.retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
      }
      logGroqDebug('http_error', {
        model: modelName,
        status: res.status,
        finishReason: err.finishReason,
        retryAfterMs: err.retryAfterMs || 0,
        bodyPreview: truncateForLog(rawBody, 420),
      });
      throw err;
    }

    if (!data) {
      const err = new Error('Groq returned non-JSON success response');
      err.code = 'GROQ_BAD_JSON';
      err.status = res.status;
      err.body = rawBody;
      err.model = modelName;
      logGroqDebug('bad_json', {
        model: modelName,
        status: res.status,
        bodyPreview: truncateForLog(rawBody, 420),
      });
      throw err;
    }

    const choice = data?.choices?.[0] || {};
    const msg = choice?.message || {};
    const finishReason = choice?.finish_reason || '';
    const content = parseOpenAiText(msg?.content);
    const toolCalls = Array.isArray(msg?.tool_calls) && msg.tool_calls.length > 0 ? msg.tool_calls : null;

    if (toolCalls) {
      return {
        text: content || '',
        tool_calls: toolCalls,
        finishReason,
      };
    }

    if (!content) {
      const err = new Error('Groq returned empty assistant content');
      err.code = 'GROQ_EMPTY_CONTENT';
      err.status = res.status;
      err.model = modelName;
      err.finishReason = finishReason;
      err.body = rawBody;
      logGroqDebug('empty_content', {
        model: modelName,
        status: res.status,
        finishReason,
        bodyPreview: truncateForLog(rawBody, 420),
      });
      throw err;
    }

    return content;
  }

  try {
    const maxAttempts = GROQ_CHAT_RETRY_CONFIG.maxRetries + 1;
    for (let attemptNumber = 1; attemptNumber <= maxAttempts; attemptNumber += 1) {
      try {
        return await attempt(model);
      } catch (e) {
        const shouldRetry = isRetryableChatError(e) && !didTimeout && attemptNumber < maxAttempts;
        if (!shouldRetry) throw e;

        const retryDelayMs = computeRetryDelayMs(e, attemptNumber, GROQ_CHAT_RETRY_CONFIG);
        logGroqDebug('chat_retry', {
          model,
          attemptNumber,
          maxAttempts,
          retryDelayMs,
          status: Number(e?.status || 0),
          code: String(e?.code || ''),
        });
        await sleep(retryDelayMs);
      }
    }
    throw new Error('Groq chat retry loop exhausted unexpectedly');
  } finally {
    clearTimeout(timeout);
  }
}

function isDeprecatedModel(model = {}) {
  const id = String(model?.id || '').toLowerCase();
  const status = String(model?.status || '').toLowerCase();
  const deprecationDate = String(model?.deprecation_date || model?.deprecationDate || '').trim();
  return (
    model?.deprecated === true ||
    model?.active === false ||
    status.includes('deprecated') ||
    id.includes('deprecated') ||
    !!deprecationDate
  );
}

async function listGroqModels({ apiKey, timeoutMs = 15_000, includeDeprecated = false } = {}) {
  if (!apiKey) throw new Error('Missing GROQ_API_KEY');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(GROQ_MODELS_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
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
      const err = new Error(`Groq models error ${res.status}: ${rawBody}`);
      err.code = 'GROQ_MODELS_HTTP_ERROR';
      err.status = res.status;
      err.body = rawBody;
      const retryAfterMs = extractRetryAfterMs({ headers: res.headers, body: rawBody });
      if (retryAfterMs > 0) {
        err.retryAfterMs = retryAfterMs;
        err.retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
      }
      throw err;
    }

    const rawModels = Array.isArray(data?.data) ? data.data : [];
    const models = rawModels
      .filter((item) => item && typeof item === 'object')
      .filter((item) => String(item.id || '').trim())
      .filter((item) => includeDeprecated || !isDeprecatedModel(item))
      .map((item) => ({
        id: String(item.id || '').trim(),
        object: String(item.object || '').trim(),
        ownedBy: String(item.owned_by || '').trim(),
        contextWindow: Number(item.context_window || 0),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

    return models;
  } finally {
    clearTimeout(timeout);
  }
}

async function runVisionPrompt({
  apiKey,
  imageBuffer,
  imageMimeType = 'image/jpeg',
  model = 'meta-llama/llama-4-scout-17b-16e-instruct',
  prompt,
  temperature = 0.1,
  timeoutMs = 45_000,
  maxTokens = 240,
}) {
  if (!apiKey) throw new Error('Missing GROQ_API_KEY');
  if (!imageBuffer) throw new Error('Missing image buffer');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const mime = String(imageMimeType || '').toLowerCase().trim();
  const safeMime = /^image\/[a-z0-9.+-]+$/.test(mime) ? mime : 'image/jpeg';
  const dataUrl = `data:${safeMime};base64,${imageBuffer.toString('base64')}`;

  try {
    const res = await inferenceRequest('groq', GROQ_CHAT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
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
      const err = new Error(`Groq vision error ${res.status}: ${rawBody}`);
      err.code = 'GROQ_VISION_HTTP_ERROR';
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
      const err = new Error('Groq vision returned empty content');
      err.code = 'GROQ_EMPTY_CONTENT';
      err.model = model;
      throw err;
    }

    return content;
  } finally {
    clearTimeout(timeout);
  }
}

async function groqImageCaption({
  apiKey,
  imageBuffer,
  imageMimeType = 'image/jpeg',
  model = 'meta-llama/llama-4-scout-17b-16e-instruct',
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

async function groqImageOcr({
  apiKey,
  imageBuffer,
  imageMimeType = 'image/jpeg',
  model = 'meta-llama/llama-4-scout-17b-16e-instruct',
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

/**
 * Returns true if the error is a Groq 429 rate-limit response.
 * Matches errors from groqChatCompletion (GROQ_HTTP_ERROR/GROQ_MODELS_HTTP_ERROR with status 429)
 * as well as errors that carry err.retryAfterMs set by the HTTP layer.
 */
function isGroqRateLimitError(err) {
  if (!err) return false;
  const status = Number(err?.status);
  if (status === 429) return true;
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('rate limit') || msg.includes('rate_limit') || msg.includes('too many requests');
}

/**
 * Returns true if the error is a Groq organization-restricted or access-restricted response.
 */
function isGroqOrganizationRestrictedError(err) {
  const body = String(err?.body || err?.message || '').toLowerCase();
  const status = Number(err?.status);
  return (
    body.includes('organization_restricted') ||
    body.includes('access_restricted') ||
    body.includes('access restricted') ||
    body.includes('account_restricted') ||
    body.includes('restricted_key') ||
    body.includes('key_restricted') ||
    (status === 400 && (body.includes('restricted') || body.includes('banned'))) ||
    (status === 403 && (body.includes('restricted') || body.includes('banned') || body.includes('organization')))
  );
}

const isGroqAccessRestrictedError = isGroqOrganizationRestrictedError;

/**
 * Returns true if the error is a Groq 503 service-unavailable (excluding over-capacity).
 */
function isGroqServiceUnavailableError(err) {
  const status = Number(err?.status);
  if (status !== 503) return false;
  const body = String(err?.body || err?.message || '').toLowerCase();
  if (body.includes('over capacity')) return false;
  return body.includes('service unavailable') || body.includes('groqstatus.com');
}

/**
 * Resolves the retry-after duration in milliseconds from a Groq error.
 * Falls back to 0 if no retry-after information is present.
 */
function resolveGroqRetryAfterMs(err) {
  if (!err) return 0;
  // Prefer the pre-parsed retryAfterMs attached by extractRetryAfterMs
  if (err.retryAfterMs && err.retryAfterMs > 0) return err.retryAfterMs;
  const text = String(err?.body || err?.message || '');
  const match = text.match(/try again in (\d+(?:\.\d+)?)\s*s/i);
  if (match) return Math.ceil(parseFloat(match[1]) * 1000);
  const matchMs = text.match(/retry.after[^0-9]*(\d+)/i);
  if (matchMs) {
    const val = parseInt(matchMs[1], 10);
    // Distinguish seconds vs milliseconds heuristically
    return val > 10000 ? val : val * 1000;
  }
  return 0;
}

module.exports = {
  groqChatCompletion,
  isGroqReasoningModel,
  groqImageCaption,
  groqImageOcr,
  listGroqModels,
  isGroqRateLimitError,
  isGroqOrganizationRestrictedError,
  isGroqAccessRestrictedError,
  isGroqServiceUnavailableError,
  resolveGroqRetryAfterMs,
};
