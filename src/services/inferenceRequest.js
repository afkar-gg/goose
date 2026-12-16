const { AI_INFERENCE_ONLY_PROVIDERS } = require('./runtimeConfig');

function inferenceRequest(provider, url, options) {
  if (!AI_INFERENCE_ONLY_PROVIDERS.includes(provider)) {
    throw new Error(`Inference is disabled for ${provider}. Review AI_INFERENCE_ONLY_PROVIDERS.`);
  }
  return fetch(url, { ...options, redirect: 'error' });
}

module.exports = { inferenceRequest };
