function computeRetryDelayMs(err, attemptNumber, config = {}) {
  const { baseDelayMs = 250, maxDelayMs = 750 } = config;
  const fallbackDelay = baseDelayMs * (2 ** Math.max(0, attemptNumber - 1));
  const hintedRetryAfterMs = Number(err?.retryAfterMs);
  const plannedDelay = Number.isFinite(hintedRetryAfterMs) && hintedRetryAfterMs > 0
    ? hintedRetryAfterMs
    : fallbackDelay;
  return Math.max(0, Math.min(plannedDelay, maxDelayMs));
}

module.exports = {
  computeRetryDelayMs,
};
