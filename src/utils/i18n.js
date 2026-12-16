function detectScriptLocale(text) {
  const raw = String(text || '');
  if (!raw) return '';
  if (/[\u0900-\u097F]/.test(raw)) return 'hi';
  if (/[\u0980-\u09FF]/.test(raw)) return 'bn';
  if (/[\u0E00-\u0E7F]/.test(raw)) return 'th';
  if (/[\u0370-\u03FF]/.test(raw)) return 'el';
  if (/[\u0590-\u05FF]/.test(raw)) return 'he';
  if (/[\u0400-\u04FF]/.test(raw)) {
    if (/[іїєґІЇЄҐ]/.test(raw)) return 'uk';
    return 'ru';
  }
  if (/[\u0600-\u06FF]/.test(raw)) return 'ar';
  if (/[\u3040-\u30FF]/.test(raw)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(raw)) return 'ko';
  if (/[\u4E00-\u9FFF]/.test(raw)) return 'zh';
  return '';
}

module.exports = {
  detectScriptLocale,
};
