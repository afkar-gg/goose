const aiPromptConfig = require('./prompts/aiSystemPrompt.json');
const rawPromptConfig = require('./prompts/rawSystemPrompt.json');
const {
  AI_COMPLEXITY_SCORING,
  AI_TEMPERATURE_TUNING,
} = require('./aiConfig');

const LOCALE_NAME_MAP = {
  en: 'English',
  id: 'Indonesian',
  es: 'Spanish',
  pt: 'Portuguese',
  fr: 'French',
  de: 'German',
  tr: 'Turkish',
  ar: 'Arabic',
  fa: 'Persian',
  ur: 'Urdu',
  ru: 'Russian',
  uk: 'Ukrainian',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  hi: 'Hindi',
  bn: 'Bengali',
  th: 'Thai',
  el: 'Greek',
  he: 'Hebrew',
};

function normalizeReplyLocale(locale) {
  const raw = String(locale || 'en').trim().toLowerCase();
  if (!raw) return 'en';
  if (raw === 'auto' || raw === 'unknown') return 'auto';
  const base = raw.split(/[-_]/)[0];
  return LOCALE_NAME_MAP[base] ? base : 'en';
}

function interpolateTemplate(text, values = {}) {
  return String(text || '').replace(/\{\{(\w+)\}\}/g, (_match, key) => {
    const replacement = values[key];
    return replacement === undefined || replacement === null ? '' : String(replacement);
  });
}

function applyTemplateList(items, values) {
  if (!Array.isArray(items)) return [];
  return items.map((line) => interpolateTemplate(line, values)).filter(Boolean);
}

function buildAiSystemPrompt({
  botName,
  botDisplayName,
  botUsernameTag,
  currentDateTime,
  allowAttachments = false,
  editIntent = false,
  hasWebResults = false,
  hasExecutorTracker = false,
  preferredReplyLocale = 'en',
  serverKnowledgeBlock = '',
}) {
  const name = botName || 'Goose';
  const displayName = botDisplayName || name;
  const usernameTag = botUsernameTag || 'Goose#9289';
  const templateValues = {
    botName: name,
    botDisplayName: displayName,
    botUsernameTag: usernameTag,
  };

  const identityRules = applyTemplateList(aiPromptConfig.identityRules, templateValues);
  const styleRules = applyTemplateList(aiPromptConfig.styleRules, templateValues);
  const safetyAndOutputRules = applyTemplateList(aiPromptConfig.safetyAndOutputRules, templateValues);
  const factAndContextRules = applyTemplateList(aiPromptConfig.factAndContextRules, templateValues);
  const attachmentRules = allowAttachments
    ? applyTemplateList(aiPromptConfig.attachmentRulesWithAttachments, templateValues)
    : applyTemplateList(aiPromptConfig.attachmentRulesNoAttachments, templateValues);

  const runtimeRules = [];
  if (currentDateTime?.localText && currentDateTime?.isoUtc) {
    runtimeRules.push(
      `current datetime in ${currentDateTime.timeZone} is ${currentDateTime.localText}`,
      `current utc datetime is ${currentDateTime.isoUtc}`,
      'if user asks for current date/time, use this runtime context exactly'
    );
  }
  runtimeRules.push(
    'detect the user language from grammar, script, context, and meaning, not only isolated words',
    'reply in the same dominant language as the user; support code-switching and mixed-language messages naturally',
    'understand slang, dialect, abbreviations, memes, profanity, irony, and regional internet language as meaning and tone, not as literal dictionary text',
    'preserve the user’s vibe and intent while answering clearly; do not erase slang unless the user asks for a formal rewrite',
    'if the language is genuinely ambiguous, mirror the strongest signal or ask a brief clarification instead of guessing'
  );

  const modeRules = [];
  if (editIntent) {
    modeRules.push(
      'the user wants you to edit the attached file',
      'reply with ONLY the full updated file in one code block and no extra text'
    );
  } else if (allowAttachments) {
    modeRules.push('if user asks for explanation, avoid code blocks unless they ask for code');
  }
  if (hasWebResults) {
    modeRules.push('if Web pages/search results are provided, you may use them to answer');
  }
  if (hasExecutorTracker) {
    modeRules.push('Executor tracker block is provided and should be treated as authoritative for live executor status');
  }

  const memoryDecisionRules = [
    'Memory Persistence Rule:',
    '- If the user explicitly tells you to remember a fact about themselves or a value they want saved, include a single line in the final reply in this exact format: MEMORY_SAVE: {"type":"favorite_food","value":"chicken"}',
    '- Valid types are favorite_food, identity, name, number, saved_num, word, value, and favoriteFood.',
    '- Only emit MEMORY_SAVE when the user is clearly providing a fact to keep for later, not when they are asking a question or chatting casually.',
    '- If no fact should be saved, do not include MEMORY_SAVE at all.',
    '- Keep the normal text reply natural and friendly; the MEMORY_SAVE line should be separate from the conversation answer.',
  ];

  return [
    'Identity Rules:',
    ...identityRules.map((line) => `- ${line}`),
    '',
    'Style Rules:',
    ...styleRules.map((line) => `- ${line}`),
    '',
    'Safety And Output Rules:',
    ...safetyAndOutputRules.map((line) => `- ${line}`),
    '',
    'Fact And Context Rules:',
    ...factAndContextRules.map((line) => `- ${line}`),
    '',
    'Attachment Rules:',
    ...attachmentRules.map((line) => `- ${line}`),
    '',
    ...memoryDecisionRules,
    ...(runtimeRules.length > 0
      ? ['', 'Runtime Rules:', ...runtimeRules.map((line) => `- ${line}`)]
      : []),
    ...(modeRules.length > 0
      ? ['', 'Mode Rules:', ...modeRules.map((line) => `- ${line}`)]
      : []),
    ...(serverKnowledgeBlock
      ? ['', 'Server Knowledge:', serverKnowledgeBlock]
      : []),
  ].join('\n');
}

function buildRawAiSystemPrompt({
  currentDateTime,
  allowAttachments = false,
  editIntent = false,
  hasWebResults = false,
  hasExecutorTracker = false,
  preferredReplyLocale = 'en',
  serverKnowledgeBlock = '',
}) {
  const base = [...applyTemplateList(rawPromptConfig.baseRules, {})];
  if (currentDateTime?.localText && currentDateTime?.isoUtc) {
    base.push(
      `current datetime in ${currentDateTime.timeZone} is ${currentDateTime.localText}`,
      `current utc datetime is ${currentDateTime.isoUtc}`,
      'if user asks date or time use this runtime context'
    );
  }
  base.push(
    'detect the user language from grammar, script, context, and meaning, not only isolated words',
    'reply in the same dominant language as the user and handle code-switching naturally',
    'understand slang, dialect, abbreviations, memes, profanity, irony, and regional internet language as meaning and tone',
    'do not translate slang literally or sanitize its tone unless the user asks for a formal rewrite',
    'if the language is genuinely ambiguous, mirror the strongest signal or ask a brief clarification instead of guessing'
  );

  if (allowAttachments) {
    base.push(...applyTemplateList(rawPromptConfig.attachmentRulesWithAttachments, {}));
  } else {
    base.push(...applyTemplateList(rawPromptConfig.attachmentRulesNoAttachments, {}));
  }

  if (editIntent) {
    base.push(
      'the user wants a file edit',
      'reply with only the full updated file in a single code block'
    );
  }

  if (hasWebResults) {
    base.push('if web pages or search results are provided use them as primary context');
  }
  if (hasExecutorTracker) {
    base.push('if executor tracker block is present use it as authoritative');
  }
  if (serverKnowledgeBlock) {
    base.push(`Server Knowledge: ${serverKnowledgeBlock}`);
  }

  base.push(
    'Memory Persistence Rule: If the user explicitly tells you to remember a fact about themselves or a number/value they want saved, include a single line in the final reply using exact JSON syntax: MEMORY_SAVE: {"type":"favorite_food","value":"chicken"}. Valid types are favorite_food, identity, name, number, saved_num, word, value, and favoriteFood. Only emit MEMORY_SAVE when the user is clearly providing a fact to keep for later, not while asking a question or chatting casually. Keep the normal text reply natural and friendly; the MEMORY_SAVE line should be separate from the conversation answer.'
  );

  return base.join(' ');
}

function buildStrictSystemPrompt(basePrompt, reasons = []) {
  const reasonText = Array.isArray(reasons) && reasons.length > 0
    ? reasons.join(', ')
    : 'policy reasons';

  const isRepeatedViolation = reasons.includes('repeated-violation');

  // Build specific instructions based on block reasons
  const specificInstructions = [];
  if (reasons.includes('prompt-leak')) {
    specificInstructions.push('DO NOT include any server context, member facts, visible channels, conversation metadata, or system information.');
  }
  if (reasons.includes('reasoning')) {
    specificInstructions.push('DO NOT include analysis, reasoning, thought process, or internal thinking - only provide the final answer.');
  }
  if (reasons.includes('member-facts-leak')) {
    specificInstructions.push('DO NOT include member metadata like roles, permissions, user IDs, tags, or Discord-specific information.');
  }
  if (reasons.includes('gibberish')) {
    specificInstructions.push('Respond with clear, coherent, natural text without repetitive patterns or nonsensical content.');
  }
  if (reasons.includes('empty')) {
    specificInstructions.push('Provide a meaningful response even if uncertain.');
  }
  if (reasons.includes('language-mismatch')) {
    specificInstructions.push('Respond in the same language the user used, not in English.');
  }

  const instructionsText = specificInstructions.length > 0
    ? ' ' + specificInstructions.join(' ')
    : '';

  const repeatedViolationWarning = isRepeatedViolation
    ? ' WARNING: Your previous responses were blocked multiple times. You MUST follow all restrictions strictly or the response will be rejected.'
    : '';

  return [
    String(basePrompt || ''),
    `STRICT MODE: reply with only the final user-facing message. 1-2 sentences max. No reasoning, no analysis, no meta-commentary.${instructionsText}${repeatedViolationWarning}`,
    `The previous draft was blocked by the output sanitizer (${reasonText}).`,
    'Regenerate a safe final answer without metadata headers, hidden reasoning, or blocked content.',
  ].join(' ');
}

function buildLanguageLockSystemPrompt(basePrompt, locale = 'en') {
  return String(basePrompt || '');
}

function clampNumber(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeMessageText(messageText = '') {
  return String(messageText || '').replace(/\s+/g, ' ').trim();
}

function scoreFromBands(value, bands = []) {
  for (const band of bands) {
    if (value <= band.max) return band.score;
  }
  return 0;
}

function resolveComplexityTemperature(complexity) {
  for (const band of AI_TEMPERATURE_TUNING.complexityBands) {
    if (complexity >= band.minComplexity) return band.temperature;
  }
  return AI_TEMPERATURE_TUNING.complexityBands[AI_TEMPERATURE_TUNING.complexityBands.length - 1]?.temperature || 0.5;
}

function computeMessageComplexityScore(messageText = '') {
  const normalized = normalizeMessageText(messageText);
  if (!normalized) return AI_COMPLEXITY_SCORING.emptyMessageScore;

  const chars = normalized.length;
  const tokens = normalized.split(' ').filter(Boolean).length;
  const questions = (normalized.match(/\?/g) || []).length;
  const lineBreaks = (String(messageText || '').match(/\n/g) || []).length;
  const stepMarkers = (normalized.match(/\b(and|then|also|next|finally|compare|pros\s*and\s*cons|pros\/cons|step[-\s]*by[-\s]*step)\b/gi) || []).length;
  const numberedSteps = (String(messageText || '').match(/(^|\n)\s*(?:\d+[\).:-]|[-*])\s+/g) || []).length;
  const technicalSignals = (normalized.match(/(```|`|\{|\}|\[|\]|\(|\)|=>|stack|trace|error|debug|refactor|optimi[sz]e|patch|rewrite)/gi) || []).length;

  const lengthScore = scoreFromBands(chars, AI_COMPLEXITY_SCORING.lengthBands);
  const tokenScore = scoreFromBands(tokens, AI_COMPLEXITY_SCORING.tokenBands);
  const questionScore = clampNumber(questions / AI_COMPLEXITY_SCORING.questionDivisor, 0, 1);
  const structureScore = clampNumber((stepMarkers + numberedSteps) / AI_COMPLEXITY_SCORING.structureDivisor, 0, 1);
  const technicalScore = clampNumber(technicalSignals / AI_COMPLEXITY_SCORING.technicalDivisor, 0, 1);
  const multilineScore = lineBreaks > 0 ? clampNumber(lineBreaks / AI_COMPLEXITY_SCORING.multilineDivisor, 0, 1) : 0;
  const weights = AI_COMPLEXITY_SCORING.weights;

  const weighted = (
    (weights.length * lengthScore) +
    (weights.token * tokenScore) +
    (weights.question * questionScore) +
    (weights.structure * structureScore) +
    (weights.technical * technicalScore) +
    (weights.multiline * multilineScore)
  );
  return clampNumber(weighted, 0, 1);
}

function computeDynamicTemperature({ messageText, isRandomTrigger, editIntent, hasAttachments }) {
  const t = normalizeMessageText(messageText).toLowerCase();

  if (editIntent) return AI_TEMPERATURE_TUNING.editIntentTemperature;
  if (/(story|poem|joke|roast|rap|creative|meme)/.test(t)) return AI_TEMPERATURE_TUNING.creativeIntentTemperature;
  if (isRandomTrigger) return AI_TEMPERATURE_TUNING.randomTriggerTemperature;

  const complexity = computeMessageComplexityScore(messageText);
  const hasTechnicalIntent = /(bug|error|stack|fix|debug|refactor|optimi[sz]e|patch|rewrite)/.test(t);
  const hasExplainIntent = /(explain|help|how|why|what|guide|doc)/.test(t);

  let temperature = resolveComplexityTemperature(complexity);

  // Keep help/explain prompts in a stable middle band (except explicit technical fixes).
  if (hasExplainIntent && !hasTechnicalIntent && complexity < AI_TEMPERATURE_TUNING.explainIntent.maxComplexityExclusive) {
    temperature = clampNumber(
      Math.max(temperature, AI_TEMPERATURE_TUNING.explainIntent.clampMin),
      AI_TEMPERATURE_TUNING.explainIntent.clampMin,
      AI_TEMPERATURE_TUNING.explainIntent.clampMax
    );
  }

  // Keep deterministic behavior for short/medium technical fix asks.
  if (hasTechnicalIntent && complexity < AI_TEMPERATURE_TUNING.technicalIntent.maxComplexityExclusive) {
    temperature = Math.min(temperature, AI_TEMPERATURE_TUNING.technicalIntent.maxTemperature);
  }

  if (hasAttachments) {
    temperature = Math.min(temperature, AI_TEMPERATURE_TUNING.attachmentsMaxTemperature);
  }

  return temperature;
}

module.exports = {
  buildAiSystemPrompt,
  buildRawAiSystemPrompt,
  buildStrictSystemPrompt,
  buildLanguageLockSystemPrompt,
  normalizeReplyLocale,
  computeDynamicTemperature,
};
