function shuffleArray(array, randomFn = Math.random) {
  if (!Array.isArray(array) || array.length <= 1) {
    return Array.isArray(array) ? [...array] : [];
  }
  const result = [...array];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(randomFn() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function randomizeKeyPool(keys = [], { pinnedKey = null, randomFn = Math.random } = {}) {
  if (!Array.isArray(keys) || keys.length === 0) return [];
  const cleanKeys = keys.filter(Boolean);
  if (cleanKeys.length <= 1) return [...cleanKeys];

  if (pinnedKey && cleanKeys.includes(pinnedKey)) {
    const remaining = cleanKeys.filter((k) => k !== pinnedKey);
    return [pinnedKey, ...shuffleArray(remaining, randomFn)];
  }

  return shuffleArray(cleanKeys, randomFn);
}

module.exports = {
  shuffleArray,
  randomizeKeyPool,
};
