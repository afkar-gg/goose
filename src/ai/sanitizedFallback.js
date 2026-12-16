/**
 * Sanitized Fallback bridge
 * Delegates to canonical outputSanitizer module.
 */
const { buildSanitizedFallbackText } = require('./outputSanitizer');

module.exports = {
  buildSanitizedFallbackText,
};
