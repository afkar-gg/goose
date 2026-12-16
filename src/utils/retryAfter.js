function parseRetryAfterMsFromHeaders(headers) {
  const raw = headers?.get?.('retry-after');
  if (!raw) return 0;
  const retryAfter = String(raw || '').trim();
  if (!retryAfter) return 0;

  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.max(0, Math.floor(seconds * 1000));
  }

  const when = Date.parse(retryAfter);
  if (Number.isFinite(when)) {
    return Math.max(0, when - Date.now());
  }
  return 0;
}

function parseRetryAfterMsFromBody(body) {
  const raw = String(body || '');
  if (!raw) return 0;
  const lower = raw.toLowerCase();

  const jsonRetry = lower.match(/retry[_-\s]?after[^0-9]*([0-9]+(?:\.[0-9]+)?)/i);
  if (jsonRetry) {
    const n = Number(jsonRetry[1]);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n * 1000);
  }

  const tryAgain = lower.match(/try again in\s+([0-9]+(?:\.[0-9]+)?)\s*(ms|msec|millisecond|milliseconds|s|sec|secs|second|seconds|m|min|mins|minute|minutes)?/i);
  if (tryAgain) {
    const value = Number(tryAgain[1]);
    const unit = String(tryAgain[2] || 's').toLowerCase();
    if (Number.isFinite(value) && value >= 0) {
      if (unit.startsWith('ms')) return Math.floor(value);
      if (unit.startsWith('m') && !unit.startsWith('ms')) return Math.floor(value * 60_000);
      return Math.floor(value * 1000);
    }
  }

  return 0;
}

function extractRetryAfterMs({ headers, body } = {}) {
  const fromHeaders = parseRetryAfterMsFromHeaders(headers);
  if (fromHeaders > 0) return fromHeaders;
  return parseRetryAfterMsFromBody(body);
}

module.exports = {
  parseRetryAfterMsFromHeaders,
  parseRetryAfterMsFromBody,
  extractRetryAfterMs,
};
