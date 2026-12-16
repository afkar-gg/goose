const DEFAULT_SUPPORTED_PROVIDERS = ['gemini', 'groq', 'huggingface'];

function normalizeProviderName(raw = '') {
  return String(raw || '').trim().toLowerCase();
}

function normalizeInferenceProviderOrder(input, supportedProviders = DEFAULT_SUPPORTED_PROVIDERS) {
  const validProviders = Array.isArray(supportedProviders) && supportedProviders.length > 0
    ? supportedProviders
    : DEFAULT_SUPPORTED_PROVIDERS;

  const providers = (Array.isArray(input) ? input : [input])
    .map(normalizeProviderName)
    .filter((v) => validProviders.includes(v));
  const deduped = [...new Set(providers)];

  if (deduped.length === 0) {
    return [...validProviders];
  }

  if (deduped.length === 1) {
    return [deduped[0], ...validProviders.filter((v) => v !== deduped[0])];
  }

  return deduped.slice(0, validProviders.length);
}

module.exports = {
  DEFAULT_SUPPORTED_PROVIDERS,
  normalizeInferenceProviderOrder,
};
