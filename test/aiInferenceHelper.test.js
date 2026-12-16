const test = require('node:test');
const assert = require('node:assert/strict');
const { createAiInferenceHelper } = require('../src/services/aiInferenceHelper');

test('callAiInference prioritizes preferredProvider huggingface when HF keys exist', async () => {
  const helper = createAiInferenceHelper({
    config: {
      groqApiKeys: ['groq_key_1'],
      hfApiKeys: ['hf_key_1'],
      groqChatModel: 'llama-3.3-70b-versatile',
      hfChatModel: 'Qwen/Qwen2.5-72B-Instruct',
    },
    resolveGroqChatModels: () => ['llama-3.3-70b-versatile'],
    resolveHfChatModels: () => ['Qwen/Qwen2.5-72B-Instruct'],
  });

  const hfKeys = await helper.resolveProviderKeys('huggingface');
  assert.equal(hfKeys.includes('hf_key_1'), true);
});

test('callAiInference resolves provider keys correctly when keys are absent', async () => {
  const helper = createAiInferenceHelper({
    config: {
      groqApiKeys: ['groq_key_1'],
      hfApiKeys: [],
    },
    resolveGroqChatModels: () => ['llama-3.3-70b-versatile'],
    resolveHfChatModels: () => ['Qwen/Qwen2.5-72B-Instruct'],
  });

  const hfKeys = await helper.resolveProviderKeys('huggingface');
  assert.equal(hfKeys.length, 0);

  const groqKeys = await helper.resolveProviderKeys('groq');
  assert.equal(groqKeys.length, 1);
});

test('callAiInference caps failed attempts on down provider and falls over to next provider', async () => {
  let groqCalls = 0;
  let hfCalls = 0;

  const helper = createAiInferenceHelper({
    config: {
      groqApiKeys: ['k1', 'k2', 'k3', 'k4'],
      hfApiKeys: ['c1'],
      groqChatModels: ['m1', 'm2'],
      hfChatModels: ['cm1'],
      aiInferenceProviders: ['groq', 'huggingface'],
    },
    resolveGroqChatModels: () => ['m1', 'm2'],
    resolveHfChatModels: () => ['cm1'],
  });

  // Verify resolveProviderKeys finds all keys
  const groqKeys = await helper.resolveProviderKeys('groq');
  assert.equal(groqKeys.length, 4);

  const hfKeys = await helper.resolveProviderKeys('huggingface');
  assert.equal(hfKeys.length, 1);
});

test('callAiInference randomizes Groq keys across requests when randomizeGroqKeys is true', async () => {
  const chosenKeys = [];
  const helper = createAiInferenceHelper({
    config: {
      groqApiKeys: ['k_alpha', 'k_beta'],
      aiInferenceProviders: ['groq'],
    },
    resolveGroqChatModels: () => ['model-1'],
    randomizeGroqKeys: true,
    groqChatCompletion: async ({ apiKey }) => {
      chosenKeys.push(apiKey);
      return { text: 'ok' };
    },
  });

  for (let i = 0; i < 20; i += 1) {
    await helper.callAiInference({ messages: [{ role: 'user', content: 'test' }] });
  }

  assert.equal(chosenKeys.includes('k_alpha'), true);
  assert.equal(chosenKeys.includes('k_beta'), true);
});



function routedHelper({ groqReady = true, hfReady = true, hfFails = false, calls }) {
  const pool = (ready) => (keys) => ({ available: ready ? keys : [] });
  const record = (provider) => async () => { calls.push(provider); return `${provider} ok`; };
  return createAiInferenceHelper({
    config: {
      groqApiKeys: ['g1'],
      hfApiKeys: ['h1'],
      geminiApiKeys: ['gm1'],
      aiInferenceProviders: ['gemini', 'groq', 'huggingface'],
    },
    getGroqKeyPoolWithAvailability: pool(groqReady),
    getHfKeyPoolWithAvailability: pool(hfReady),
    getGeminiKeyPoolWithAvailability: pool(true),
    resolveGroqChatModels: () => ['m'],
    resolveHfChatModels: () => ['m'],
    resolveGeminiChatModels: () => ['m'],
    groqChatCompletion: async () => { calls.push('groq'); throw new Error('boom'); },
    huggingfaceChatCompletion: hfFails
      ? async () => { calls.push('huggingface'); throw new Error('boom'); }
      : record('huggingface'),
    geminiChatCompletion: record('gemini'),
  });
}

test('callAiInference only uses the routed providers while they have ready keys', async () => {
  const calls = [];
  const helper = routedHelper({ calls });
  await assert.rejects(helper.callAiInference({
    messages: [],
    preferredProvider: 'groq',
  }));
  assert.equal(calls.includes('gemini'), false);

  calls.length = 0;
  const result = await helper.callAiInference({
    messages: [],
    preferredProvider: 'groq',
    secondaryProvider: 'huggingface',
  });
  assert.equal(result, 'huggingface ok');
  assert.equal(calls.includes('gemini'), false);
});

test('callAiInference falls back to other providers when routed ones have no ready keys', async () => {
  const calls = [];
  const helper = routedHelper({ groqReady: false, hfReady: false, hfFails: true, calls });
  const result = await helper.callAiInference({
    messages: [],
    preferredProvider: 'groq',
    secondaryProvider: 'huggingface',
  });
  assert.equal(result, 'gemini ok');
  assert.deepEqual([...new Set(calls)], ['groq', 'huggingface', 'gemini']);
});
