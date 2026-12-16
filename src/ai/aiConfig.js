const AI_COMPLEXITY_SCORING = Object.freeze({
  emptyMessageScore: 0.4,
  lengthBands: Object.freeze([
    Object.freeze({ max: 20, score: 0 }),
    Object.freeze({ max: 80, score: 0.25 }),
    Object.freeze({ max: 180, score: 0.55 }),
    Object.freeze({ max: 320, score: 0.8 }),
    Object.freeze({ max: Number.POSITIVE_INFINITY, score: 1 }),
  ]),
  tokenBands: Object.freeze([
    Object.freeze({ max: 4, score: 0 }),
    Object.freeze({ max: 12, score: 0.25 }),
    Object.freeze({ max: 28, score: 0.55 }),
    Object.freeze({ max: 55, score: 0.8 }),
    Object.freeze({ max: Number.POSITIVE_INFINITY, score: 1 }),
  ]),
  questionDivisor: 3,
  structureDivisor: 4,
  technicalDivisor: 4,
  multilineDivisor: 4,
  weights: Object.freeze({
    length: 0.3,
    token: 0.2,
    question: 0.15,
    structure: 0.2,
    technical: 0.1,
    multiline: 0.05,
  }),
});

const AI_TEMPERATURE_TUNING = Object.freeze({
  editIntentTemperature: 0.35,
  creativeIntentTemperature: 0.95,
  randomTriggerTemperature: 1.0,
  complexityBands: Object.freeze([
    Object.freeze({ minComplexity: 0.6, temperature: 0.86 }),
    Object.freeze({ minComplexity: 0.25, temperature: 0.68 }),
    Object.freeze({ minComplexity: 0, temperature: 0.5 }),
  ]),
  explainIntent: Object.freeze({
    maxComplexityExclusive: 0.6,
    clampMin: 0.62,
    clampMax: 0.72,
  }),
  technicalIntent: Object.freeze({
    maxComplexityExclusive: 0.6,
    maxTemperature: 0.58,
  }),
  attachmentsMaxTemperature: 0.78,
});

module.exports = {
  AI_COMPLEXITY_SCORING,
  AI_TEMPERATURE_TUNING,
};
