process.env.AI_INFERENCE_ONLY_PROVIDERS = 'huggingface';
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  huggingfaceChatCompletion,
  huggingfaceImageOcr,
  listHuggingFaceModels,
} = require('../src/services/huggingfaceService');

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

test.beforeEach(() => {
  originalFetch = global.fetch;
});

test.afterEach(() => {
  global.fetch = originalFetch;
});

test('huggingfaceChatCompletion parses array content', async () => {
  global.fetch = async () =>
    makeJsonResponse({
      choices: [
        {
          message: {
            content: [{ type: 'text', text: 'hello from hf' }],
          },
        },
      ],
    });

  const text = await huggingfaceChatCompletion({
    apiKey: 'hf_synthetic_provider_key',
    model: 'meta-llama/Llama-3.3-70B-Instruct',
    messages: [{ role: 'user', content: 'hi' }],
  });

  assert.equal(text, 'hello from hf');
});

test('huggingfaceChatCompletion disables thinking for kimi models', async () => {
  let capturedBody = null;
  global.fetch = async (_url, init = {}) => {
    capturedBody = JSON.parse(String(init.body || '{}'));
    return makeJsonResponse({
      choices: [
        {
          message: {
            content: 'ok',
          },
        },
      ],
    });
  };

  const text = await huggingfaceChatCompletion({
    apiKey: 'hf_synthetic_provider_key',
    model: 'moonshotai/Kimi-K2.5',
    messages: [{ role: 'user', content: 'hi' }],
  });

  assert.equal(text, 'ok');
  assert.deepEqual(capturedBody?.thinking, { type: 'disabled' });
});

test('huggingfaceChatCompletion sends provider-suffixed model IDs unchanged', async () => {
  let capturedBody = null;
  global.fetch = async (_url, init = {}) => {
    capturedBody = JSON.parse(String(init.body || '{}'));
    return makeJsonResponse({
      choices: [
        {
          message: {
            content: 'ok',
          },
        },
      ],
    });
  };

  const text = await huggingfaceChatCompletion({
    apiKey: 'hf_synthetic_provider_key',
    model: 'moonshotai/Kimi-K2.6:deepinfra',
    messages: [{ role: 'user', content: 'hi' }],
  });

  assert.equal(text, 'ok');
  assert.equal(capturedBody?.model, 'moonshotai/Kimi-K2.6:deepinfra');
  assert.deepEqual(capturedBody?.thinking, { type: 'disabled' });
});

test('huggingfaceChatCompletion raises low maxTokens for kimi models', async () => {
  let capturedBody = null;
  global.fetch = async (_url, init = {}) => {
    capturedBody = JSON.parse(String(init.body || '{}'));
    return makeJsonResponse({
      choices: [
        {
          message: {
            content: 'ok',
          },
        },
      ],
    });
  };

  const text = await huggingfaceChatCompletion({
    apiKey: 'hf_synthetic_provider_key',
    model: 'moonshotai/Kimi-K2.6',
    messages: [{ role: 'user', content: 'hi' }],
    maxTokens: 64,
  });

  assert.equal(text, 'ok');
  assert.equal(capturedBody?.max_tokens, 4096);
});

test('huggingfaceChatCompletion preserves requested maxTokens for non-kimi models', async () => {
  let capturedBody = null;
  global.fetch = async (_url, init = {}) => {
    capturedBody = JSON.parse(String(init.body || '{}'));
    return makeJsonResponse({
      choices: [
        {
          message: {
            content: 'ok',
          },
        },
      ],
    });
  };

  const text = await huggingfaceChatCompletion({
    apiKey: 'hf_synthetic_provider_key',
    model: 'meta-llama/Llama-3.3-70B-Instruct',
    messages: [{ role: 'user', content: 'hi' }],
    maxTokens: 64,
  });

  assert.equal(text, 'ok');
  assert.equal(capturedBody?.max_tokens, 64);
});

test('huggingfaceChatCompletion raises low maxTokens for deepseek reasoning models', async () => {
  let capturedBody = null;
  global.fetch = async (_url, init = {}) => {
    capturedBody = JSON.parse(String(init.body || '{}'));
    return makeJsonResponse({
      choices: [
        {
          message: {
            content: 'ok',
            reasoning_content: 'hidden reasoning',
          },
        },
      ],
    });
  };

  const text = await huggingfaceChatCompletion({
    apiKey: 'hf_synthetic_provider_key',
    model: 'deepseek-ai/DeepSeek-V4-Pro',
    messages: [{ role: 'user', content: 'hi' }],
    maxTokens: 64,
  });

  assert.equal(text, 'ok');
  assert.equal(capturedBody?.max_tokens, 220);
});

test('huggingfaceChatCompletion retries empty kimi content with a larger token budget', async () => {
  const capturedBodies = [];
  global.fetch = async (_url, init = {}) => {
    capturedBodies.push(JSON.parse(String(init.body || '{}')));
    if (capturedBodies.length === 1) {
      return makeJsonResponse({
        choices: [
          {
            message: {
              content: '',
            },
          },
        ],
      });
    }
    return makeJsonResponse({
      choices: [
        {
          message: {
            content: 'retry ok',
          },
        },
      ],
    });
  };

  const text = await huggingfaceChatCompletion({
    apiKey: 'hf_synthetic_provider_key',
    model: 'moonshotai/Kimi-K2.6',
    messages: [{ role: 'user', content: 'hi' }],
    maxTokens: 64,
  });

  assert.equal(text, 'retry ok');
  assert.equal(capturedBodies.length, 2);
  assert.equal(capturedBodies[0]?.max_tokens, 4096);
  assert.equal(capturedBodies[1]?.max_tokens, 8192);
});

test('huggingfaceChatCompletion retries empty deepseek content with a larger token budget', async () => {
  const capturedBodies = [];
  global.fetch = async (_url, init = {}) => {
    capturedBodies.push(JSON.parse(String(init.body || '{}')));
    if (capturedBodies.length === 1) {
      return makeJsonResponse({
        choices: [
          {
            finish_reason: 'length',
            message: {
              content: '',
              reasoning_content: 'spent budget thinking',
            },
          },
        ],
      });
    }
    return makeJsonResponse({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content: 'retry ok',
            reasoning_content: 'hidden reasoning',
          },
        },
      ],
    });
  };

  const text = await huggingfaceChatCompletion({
    apiKey: 'hf_synthetic_provider_key',
    model: 'deepseek-ai/DeepSeek-V4-Pro',
    messages: [{ role: 'user', content: 'hi' }],
    maxTokens: 64,
  });

  assert.equal(text, 'retry ok');
  assert.equal(capturedBodies.length, 2);
  assert.equal(capturedBodies[0]?.max_tokens, 220);
  assert.equal(capturedBodies[1]?.max_tokens, 420);
});

test('huggingfaceChatCompletion ignores non-text content parts', async () => {
  global.fetch = async () =>
    makeJsonResponse({
      choices: [
        {
          message: {
            content: [
              { type: 'reasoning', content: 'step-by-step internal reasoning' },
              { type: 'text', text: 'final answer only' },
            ],
            reasoning_content: 'do not show this',
          },
        },
      ],
    });

  const text = await huggingfaceChatCompletion({
    apiKey: 'hf_synthetic_provider_key',
    model: 'moonshotai/Kimi-K2-Instruct',
    messages: [{ role: 'user', content: 'hi' }],
  });

  assert.equal(text, 'final answer only');
});

test('huggingfaceImageOcr surfaces retryAfterMs on 429', async () => {
  global.fetch = async () =>
    makeJsonResponse({ error: 'rate limited' }, 429, { 'retry-after': '2' });

  await assert.rejects(
    () =>
      huggingfaceImageOcr({
        apiKey: 'hf_synthetic_provider_key',
        imageBuffer: Buffer.from('abc'),
      }),
    (err) => {
      assert.equal(err?.status, 429);
      assert.equal(Number(err?.retryAfterMs) >= 2000, true);
      return true;
    }
  );
});

test('huggingfaceImageOcr forwards requested temperature', async () => {
  let capturedBody = null;
  global.fetch = async (_url, init = {}) => {
    capturedBody = JSON.parse(String(init.body || '{}'));
    return makeJsonResponse({
      choices: [
        {
          message: {
            content: 'ok',
          },
        },
      ],
    });
  };

  const text = await huggingfaceImageOcr({
    apiKey: 'hf_synthetic_provider_key',
    imageBuffer: Buffer.from('abc'),
    temperature: 0.42,
  });

  assert.equal(text, 'ok');
  assert.equal(capturedBody?.temperature, 0.42);
});

test('listHuggingFaceModels returns model ids', async () => {
  global.fetch = async () =>
    makeJsonResponse([
      { id: 'model-a' },
      { id: 'model-b' },
    ]);

  const models = await listHuggingFaceModels({
    apiKey: 'hf_synthetic_provider_key',
    limit: 10,
  });

  assert.deepEqual(models, ['model-a', 'model-b']);
});
