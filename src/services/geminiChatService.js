const { inferenceRequest } = require('./inferenceRequest');
const { GEMINI_API_KEY, GEMINI_CHAT_MODEL } = require('./runtimeConfig');
const CHAT_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const DEFAULT_GEMINI_MODEL = GEMINI_CHAT_MODEL || 'gemini-3.6-flash';

const GEMINI_CHAT_RETRY_CONFIG = Object.freeze({
  maxRetries: 2,
  baseDelayMs: 250,
  maxDelayMs: 750,
});

const { extractRetryAfterMs } = require('../utils/retryAfter');
const { parseOpenAiText } = require('../utils/openai');
const { sleep } = require('../utils/time');
const { computeRetryDelayMs } = require('../utils/retry');

function isRetryableChatError(err) {
  const status = Number(err?.status);
  if ([408, 500, 502, 503, 504].includes(status)) return true;
  if (err?.name === 'AbortError') return true;
  return ['GEMINI_FETCH_FAILED', 'GEMINI_ABORTED', 'GEMINI_TIMEOUT'].includes(err?.code);
}

function contentPartToText(part) {
  if (typeof part === 'string') return part;
  if (!part || typeof part !== 'object') return '';
  return String(part.text || part.output_text || part.content || part.value || '');
}

function extractAssistantContent(data) {
  const choice = data?.choices?.[0];
  const message = choice?.message || choice?.delta || data?.message;
  const candidates = data?.candidates?.[0]?.content?.parts;
  const raw = message?.content ?? choice?.text ?? data?.output_text ?? data?.text ?? data?.response ?? data?.content ?? candidates;
  if (Array.isArray(raw)) {
    return parseOpenAiText(raw.map(contentPartToText).join('\n'));
  }
  return parseOpenAiText(raw);
}

async function geminiChatCompletion({
  apiKey = GEMINI_API_KEY,
  messages = [],
  model = DEFAULT_GEMINI_MODEL,
  temperature = 0.7,
  maxTokens = 700,
  timeoutMs = 90_000,
  tools = null,
  toolChoice = null,
}) {
  if (!apiKey) throw new Error('Missing Gemini API key');
  if (!model) throw new Error('Missing Gemini chat model');
  if (!/^(AQ\.|AIza)[a-zA-Z0-9_-]{20,}$/.test(apiKey)) throw new Error('Expected a Google Gemini API key');

  const controller = new AbortController();
  let didTimeout = false;
  const timeout = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);

  async function attempt() {
    const payload = {
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: false,
    };

    if (Array.isArray(tools) && tools.length > 0) {
      payload.tools = tools;
      if (toolChoice) {
        payload.tool_choice = toolChoice;
      }
    }

    let res;
    try {
      res = await inferenceRequest('gemini', CHAT_URL, {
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
          ? `Gemini request timed out after ${timeoutMs}ms`
          : `Gemini request failed: ${fetchErr?.message || fetchErr}`
      );
      err.code = isAbort ? (didTimeout ? 'GEMINI_TIMEOUT' : 'GEMINI_ABORTED') : 'GEMINI_FETCH_FAILED';
      err.model = model;
      if (didTimeout) err.timeoutMs = timeoutMs;
      err.cause = fetchErr;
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
      const err = new Error(`Gemini error ${res.status}`);
      err.code = 'GEMINI_HTTP_ERROR';
      err.status = res.status;
      err.model = model;
      err.finishReason = data?.choices?.[0]?.finish_reason || '';
      const retryAfterMs = extractRetryAfterMs({ headers: res.headers, body: rawBody });
      if (retryAfterMs > 0) {
        err.retryAfterMs = retryAfterMs;
        err.retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
      }
      throw err;
    }

    if (!data) {
      const err = new Error('Gemini returned non-JSON success response');
      err.code = 'GEMINI_BAD_JSON';
      err.status = res.status;
      err.model = model;
      throw err;
    }

    const content = extractAssistantContent(data);
    const choice = data?.choices?.[0];
    const message = choice?.message || choice?.delta || data?.message;
    const toolCalls = Array.isArray(message?.tool_calls) && message.tool_calls.length > 0 ? message.tool_calls : null;

    if (toolCalls) {
      return {
        text: content || '',
        tool_calls: toolCalls,
        finishReason: choice?.finish_reason || '',
      };
    }

    if (!content) {
      const err = new Error('Gemini returned empty assistant content');
      err.code = 'GEMINI_EMPTY_CONTENT';
      err.status = res.status;
      err.model = model;
      err.finishReason = data?.choices?.[0]?.finish_reason || '';
      throw err;
    }

    return content;
  }

  try {
    const maxAttempts = GEMINI_CHAT_RETRY_CONFIG.maxRetries + 1;
    for (let attemptNumber = 1; attemptNumber <= maxAttempts; attemptNumber += 1) {
      try {
        return await attempt();
      } catch (e) {
        const shouldRetry = isRetryableChatError(e) && !didTimeout && attemptNumber < maxAttempts;
        if (!shouldRetry) throw e;
        await sleep(computeRetryDelayMs(e, attemptNumber, GEMINI_CHAT_RETRY_CONFIG));
      }
    }
    throw new Error('Gemini retry loop exhausted unexpectedly');
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  DEFAULT_GEMINI_MODEL,
  geminiChatCompletion,
};
