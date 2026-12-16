/**
 * Language Guard bridge
 * Delegates to canonical localeGuard module.
 */
const {
  isLikelyEnglishText,
  shouldRetryForLocaleMismatch,
  detectScriptLocale,
} = require('./localeGuard');

module.exports = {
  isLikelyEnglishText,
  shouldRetryForLocaleMismatch,
  detectScriptLocale,
};
