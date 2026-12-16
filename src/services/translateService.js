/**
 * Strips emoji pictographs, symbols, regional indicator flags, and variation selectors.
 * Supports preserving the signature goose emoji (🪿) and preserving line breaks.
 *
 * @param {string} text - The input text to clean.
 * @param {object} [options]
 * @param {boolean} [options.preserveGoose=false] - Whether to keep the 🪿 emoji.
 * @param {boolean} [options.preserveNewlines=false] - Whether to maintain line breaks and paragraph structure.
 * @returns {string} Cleaned text without unwanted emojis.
 */
const PRESERVED_TYPOGRAPHIC = ['\u2122', '\u2139', '\u203C', '\u2049'];

function stripEmojis(text, { preserveGoose = false, preserveNewlines = false } = {}) {
  if (!text || typeof text !== 'string') return '';
  let workingText = text;
  if (preserveGoose) {
    // Preserve goose emoji 🪿 (\u{1FABF})
    workingText = workingText.replace(/\u{1FABF}/gu, '___GOOSE_EMOJI_PLACEHOLDER___');
  }
  PRESERVED_TYPOGRAPHIC.forEach((ch, i) => {
    workingText = workingText.split(ch).join(`___TYPO_${i}___`);
  });
  // Remove all emojis including regional indicator flags, pictographs, symbols, and variation selectors
  let cleaned = workingText.replace(
    /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{20E3}\u{FE0F}]/gu,
    ''
  );
  if (preserveGoose) {
    cleaned = cleaned.replace(/___GOOSE_EMOJI_PLACEHOLDER___/g, '🪿');
  }
  PRESERVED_TYPOGRAPHIC.forEach((ch, i) => {
    cleaned = cleaned.split(`___TYPO_${i}___`).join(ch);
  });
  if (preserveNewlines) {
    return cleaned
      .split(/\r?\n/)
      .map((line) => line.replace(/[^\S\r\n]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return cleaned
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds the AI prompt for natural language translation tailored for informal slangs and idioms.
 *
 * @param {object} params
 * @param {string} params.text - The source text to translate.
 * @param {string} [params.targetLanguage='English'] - The requested target language.
 * @returns {{ systemPrompt: string, userPrompt: string }}
 */
function buildTranslatePrompt({ text, targetLanguage = 'English', includeNotes = false }) {
  const targetLangStr = String(targetLanguage || 'English').trim();
  const systemPrompt = [
    'You are a translator. Translate the user text into ' + targetLangStr + '.',
    'Keep slang, tone, and intensity. Do not formalize, censor, or invent.',
    'Output only this, nothing before or after:',
    'LANG: <source language name>',
    '---',
    '<translation>',
    includeNotes ? 'After the translation add one final line: NOTES: <short note on any slang or idiom, or omit that line>' : 'Do not add notes, commentary, quotes, or code blocks.',
  ].join('\n');

  const userPrompt = String(text || '').trim();

  return { systemPrompt, userPrompt };
}

/**
 * Parses and validates the AI JSON output from a translation request.
 * Falls back safely if the response is unformatted text.
 *
 * @param {string} rawText - Raw response text from the LLM.
 * @param {string} [defaultTargetLang='English'] - Fallback target language name.
 * @returns {object} Parsed translation result object.
 */
function parseTranslateResponse(rawText, defaultTargetLang = 'English') {
  const cleanedText = String(rawText || '').trim();
  const targetLanguage = stripEmojis(String(defaultTargetLang || 'English'));
  const build = (sourceLanguage, translatedText, slangNotes) => ({
    ok: true,
    sourceLanguage: stripEmojis(sourceLanguage) || 'Auto-detected',
    targetLanguage,
    translatedText: stripEmojis(translatedText, { preserveNewlines: true }),
    slangNotes: stripEmojis(slangNotes),
  });

  const jsonMatch = cleanedText.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      if (parsed && (parsed.translatedText || parsed.translated_text)) {
        return build(
          parsed.sourceLanguage || parsed.source_language,
          parsed.translatedText || parsed.translated_text,
          parsed.slangNotes || parsed.slang_notes,
        );
      }
    } catch (err) {
      void err;
    }
  }

  const langMatch = cleanedText.match(/^\s*LANG:\s*(.+)$/im);
  const notesMatch = cleanedText.match(/^\s*NOTES:\s*(.+)$/im);
  let body = cleanedText;
  const separator = body.indexOf('---');
  if (separator !== -1) body = body.slice(separator + 3);
  if (notesMatch) {
    const notesIndex = body.search(/^\s*NOTES:/im);
    if (notesIndex > 0) body = body.slice(0, notesIndex);
  }

  return build(langMatch ? langMatch[1] : 'Auto-detected', body.trim() || cleanedText, notesMatch ? notesMatch[1] : '');
}

/**
 * Orchestrates AI slang translation by constructing the prompt, calling inference, and parsing the response.
 *
 * @param {object} params
 * @param {string} params.text - The text to translate.
 * @param {string} [params.targetLanguage='English'] - The target language name or code.
 * @param {Function} params.callAiInference - The AI inference runner.
 * @returns {Promise<object>} Translation result payload.
 */
async function executeTranslation({
  text,
  targetLanguage = 'English',
  callAiInference,
  guildId = null,
  preferredProvider = null,
  secondaryProvider = null,
  includeNotes = false,
}) {
  if (!text || !String(text).trim()) {
    return {
      ok: false,
      error: 'No text provided for translation.',
    };
  }

  if (typeof callAiInference !== 'function') {
    throw new Error('callAiInference function required for executeTranslation');
  }

  const { systemPrompt, userPrompt } = buildTranslatePrompt({ text, targetLanguage, includeNotes });

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  const maxTokens = Math.min(1400, Math.max(220, Math.ceil(userPrompt.length * 0.9) + 200));

  const rawResult = await callAiInference({
    messages,
    preferredProvider: preferredProvider || 'groq',
    secondaryProvider,
    temperature: 0.2,
    maxTokens,
    guildId,
  });

  const parsed = parseTranslateResponse(rawResult, targetLanguage);
  return parsed;
}

module.exports = {
  stripEmojis,
  buildTranslatePrompt,
  parseTranslateResponse,
  executeTranslation,
};
