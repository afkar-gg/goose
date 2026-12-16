process.env.AI_INFERENCE_ONLY_PROVIDERS = 'groq';
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  groqChatCompletion,
  isGroqReasoningModel,
  groqImageOcr,
  listGroqModels,
} = require('../src/services/groqService');

function makeJsonResponse(body, status = 200, headers = {}) {
  const raw = JSON.stringify(body);
  const headerMap = new Map(
    Object.entries(headers).map(([key, value]) => [String(key || '').toLowerCase(), String(value || '')])
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => raw,
    headers: {
      get(name) {
        return headerMap.get(String(name || '').toLowerCase()) || null;
      },
    },
  };
}

let originalFetch;
let originalConsoleError;

test.beforeEach(() => {
  originalFetch = global.fetch;
  originalConsoleError = console.error;
  console.error = () => {};
});

test.afterEach(() => {
  global.fetch = originalFetch;
  console.error = originalConsoleError;
});

test('returns text when Groq response content is structured array', async () => {
  global.fetch = async () =>
    makeJsonResponse({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'hello from array' }],
          },
        },
      ],
    });

  const text = await groqChatCompletion({
    apiKey: 'gsk_test',
    messages: [{ role: 'user', content: 'hi' }],
    model: 'llama-3.3-70b-versatile',
    timeoutMs: 2000,
  });

  assert.equal(text, 'hello from array');
});

test('retries a transient fetch failure and succeeds', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    if (calls === 1) throw new Error('temporary network issue');
    return makeJsonResponse({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'recovered reply' }],
          },
        },
      ],
    });
  };

  const text = await groqChatCompletion({
    apiKey: 'gsk_test',
    messages: [{ role: 'user', content: 'hi' }],
    model: 'llama-3.3-70b-versatile',
    timeoutMs: 2000,
  });

  assert.equal(text, 'recovered reply');
  assert.equal(calls, 2);
});

test('throws GROQ_EMPTY_CONTENT when content is empty', async () => {
  global.fetch = async () =>
    makeJsonResponse({
      choices: [
        {
          finish_reason: 'length',
          message: { role: 'assistant', content: '' },
        },
      ],
    });

  await assert.rejects(
    () =>
      groqChatCompletion({
        apiKey: 'gsk_test',
        messages: [{ role: 'user', content: 'hello' }],
        model: 'llama-3.3-70b-versatile',
        timeoutMs: 2000,
      }),
    (err) => {
      assert.equal(err?.code, 'GROQ_EMPTY_CONTENT');
      return true;
    }
  );
});

test('retries retryable HTTP errors up to configured limit', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return makeJsonResponse({ error: { message: 'unavailable' } }, 503);
  };

  await assert.rejects(
    () =>
      groqChatCompletion({
        apiKey: 'gsk_test',
        messages: [{ role: 'user', content: 'hello' }],
        model: 'llama-3.3-70b-versatile',
        timeoutMs: 2000,
      }),
    (err) => {
      assert.equal(err?.status, 503);
      return true;
    }
  );

  assert.equal(calls, 3);
});

test('marks timeout abort as GROQ_TIMEOUT', async () => {
  global.fetch = async (_url, opts = {}) =>
    new Promise((_resolve, reject) => {
      const signal = opts?.signal;
      const onAbort = () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      };

      if (!signal) {
        reject(new Error('missing signal'));
        return;
      }

      if (signal.aborted) {
        onAbort();
        return;
      }

      signal.addEventListener('abort', onAbort, { once: true });
    });

  await assert.rejects(
    () =>
      groqChatCompletion({
        apiKey: 'gsk_test',
        messages: [{ role: 'user', content: 'hello' }],
        model: 'llama-3.3-70b-versatile',
        timeoutMs: 20,
      }),
    (err) => {
      assert.equal(err?.code, 'GROQ_TIMEOUT');
      return true;
    }
  );
});

test('listGroqModels excludes deprecated models by default', async () => {
  global.fetch = async () =>
    makeJsonResponse({
      data: [
        { id: 'llama-3.3-70b-versatile', active: true, object: 'model', owned_by: 'groq' },
        { id: 'old-model', deprecated: true, object: 'model', owned_by: 'groq' },
        { id: 'inactive-model', active: false, object: 'model', owned_by: 'groq' },
      ],
    });

  const models = await listGroqModels({ apiKey: 'gsk_test' });
  assert.deepEqual(models.map((m) => m.id), ['llama-3.3-70b-versatile']);
});

test('chat 429 exposes retryAfterMs from Retry-After header', async () => {
  global.fetch = async () =>
    makeJsonResponse({ error: { message: 'rate limited' } }, 429, { 'retry-after': '3' });

  await assert.rejects(
    () =>
      groqChatCompletion({
        apiKey: 'gsk_test',
        messages: [{ role: 'user', content: 'hello' }],
        model: 'llama-3.3-70b-versatile',
        timeoutMs: 2000,
      }),
    (err) => {
      assert.equal(err?.status, 429);
      assert.equal(Number(err?.retryAfterMs) >= 3000, true);
      return true;
    }
  );
});

test('models 429 exposes retryAfterMs from body text', async () => {
  global.fetch = async () =>
    makeJsonResponse({ error: { message: 'Try again in 12s' } }, 429);

  await assert.rejects(
    () =>
      listGroqModels({
        apiKey: 'gsk_test',
      }),
    (err) => {
      assert.equal(err?.status, 429);
      assert.equal(Number(err?.retryAfterMs) >= 12_000, true);
      return true;
    }
  );
});

test('groqImageOcr forwards requested temperature', async () => {
  let capturedBody = null;
  global.fetch = async (_url, init = {}) => {
    capturedBody = JSON.parse(String(init.body || '{}'));
    return makeJsonResponse({
      choices: [
        {
          message: {
            content: 'ocr text',
          },
        },
      ],
    });
  };

  const text = await groqImageOcr({
    apiKey: 'gsk_test',
    imageBuffer: Buffer.from('abc'),
    temperature: 0.33,
  });

  assert.equal(text, 'ocr text');
  assert.equal(capturedBody?.temperature, 0.33);
});

test('isGroqReasoningModel identifies reasoning models', () => {
  assert.equal(isGroqReasoningModel('openai/gpt-oss-120b'), true);
  assert.equal(isGroqReasoningModel('deepseek-r1-distill-llama-70b'), true);
  assert.equal(isGroqReasoningModel('qwen-qwq-32b'), true);
  assert.equal(isGroqReasoningModel('llama-3.3-70b-versatile'), false);
  assert.equal(isGroqReasoningModel('meta-llama/Llama-3.2-11B-Vision-Instruct'), false);
});

test('groqChatCompletion sets reasoning_format hidden and scales tokens for reasoning models', async () => {
  let capturedBody = null;
  global.fetch = async (_url, init = {}) => {
    capturedBody = JSON.parse(String(init.body || '{}'));
    return makeJsonResponse({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: 'reasoning model final reply',
          },
        },
      ],
    });
  };

  const text = await groqChatCompletion({
    apiKey: 'gsk_test',
    messages: [{ role: 'user', content: 'test reasoning prompt' }],
    model: 'openai/gpt-oss-120b',
    maxTokens: 220,
    timeoutMs: 2000,
  });

  assert.equal(text, 'reasoning model final reply');
  assert.equal(capturedBody?.reasoning_format, 'hidden');
  assert.equal(capturedBody?.max_completion_tokens >= 1024, true);
  assert.equal(capturedBody?.max_tokens, undefined);
});
