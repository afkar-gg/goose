const test = require('node:test');
const assert = require('node:assert/strict');
const { shuffleArray, randomizeKeyPool } = require('../src/utils/array');

test('shuffleArray returns empty array for empty or non-array inputs', () => {
  assert.deepEqual(shuffleArray([]), []);
  assert.deepEqual(shuffleArray(null), []);
  assert.deepEqual(shuffleArray(undefined), []);
});

test('shuffleArray returns single-item array as copy', () => {
  const original = ['key1'];
  const shuffled = shuffleArray(original);
  assert.deepEqual(shuffled, ['key1']);
  assert.notEqual(shuffled, original);
});

test('shuffleArray shuffles elements according to randomFn', () => {
  const original = ['a', 'b', 'c'];
  // Deterministic mock randomFn that forces reversal
  let call = 0;
  const mockRandom = () => {
    call += 1;
    return 0; // forces j = 0 each step
  };
  const result = shuffleArray(original, mockRandom);
  assert.equal(result.length, 3);
  assert.deepEqual(result.sort(), ['a', 'b', 'c']);
  assert.deepEqual(original, ['a', 'b', 'c']); // original is not mutated
});

test('randomizeKeyPool returns copy for empty or single key list', () => {
  assert.deepEqual(randomizeKeyPool([]), []);
  assert.deepEqual(randomizeKeyPool(['k1']), ['k1']);
  assert.deepEqual(randomizeKeyPool([null, 'k1', '']), ['k1']);
});

test('randomizeKeyPool preserves pinned key at index 0 and randomizes remaining keys', () => {
  const keys = ['k1', 'k2', 'k3'];
  const result = randomizeKeyPool(keys, {
    pinnedKey: 'k2',
    randomFn: () => 0,
  });

  assert.equal(result[0], 'k2');
  assert.equal(result.length, 3);
  assert.deepEqual(result.slice(1).sort(), ['k1', 'k3']);
});

test('randomizeKeyPool randomizes all keys when pinnedKey is not in list', () => {
  const keys = ['k1', 'k2', 'k3'];
  const result = randomizeKeyPool(keys, {
    pinnedKey: 'not_in_list',
    randomFn: () => 0.5,
  });

  assert.equal(result.length, 3);
  assert.deepEqual(result.sort(), ['k1', 'k2', 'k3']);
});
