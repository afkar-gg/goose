const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildUserMemoryContext,
  handleMemoryIntent,
  extractMemorySaveInstruction,
  applyMemorySaveInstruction,
} = require('../src/ai/skills/memorySkill');

test('memory prompt context includes recently saved user data', () => {
  const memory = { savedNum: '88988' };
  const context = buildUserMemoryContext(memory);

  assert.equal(context.includes('savedNum: 88988'), true);
});

test('memory intent persists a saved number for follow-up questions', () => {
  const save = handleMemoryIntent('save this number 88988', {}, 'g1', 'u1');
  const recall = handleMemoryIntent("what's the number we saved again", {}, 'g1', 'u1');
  const naturalRecall = handleMemoryIntent('what was the number', {}, 'g1', 'u1');

  assert.equal(save.reply.includes('88988'), true);
  assert.equal(save.reply.includes('—'), false);
  assert.equal(recall.reply.includes('88988'), true);
  assert.equal(naturalRecall.reply.includes('88988'), true);
});

test('memory intent persists a word for follow-up questions', () => {
  const save = handleMemoryIntent('remember this word "promote"', {}, 'g1', 'u2');
  const recall = handleMemoryIntent("what's the word again", {}, 'g1', 'u2');
  const naturalRecall = handleMemoryIntent('what was the word', {}, 'g1', 'u2');

  assert.equal(save.reply.includes('promote'), true);
  assert.equal(recall.reply.includes('promote'), true);
  assert.equal(naturalRecall.reply.includes('promote'), true);
});

test('memory intent persists identity and favorite food facts', () => {
  const identitySave = handleMemoryIntent('remember i am gay', {}, 'g1', 'u3');
  const identityRecall = handleMemoryIntent('who am i', {}, 'g1', 'u3');
  const foodSave = handleMemoryIntent('remember i like to eat momo', {}, 'g1', 'u3');
  const foodRecall = handleMemoryIntent('what do i like to eat', {}, 'g1', 'u3');

  assert.equal(identitySave.reply.toLowerCase().includes('gay'), true);
  assert.equal(identityRecall.reply.toLowerCase().includes('gay'), true);
  assert.equal(foodSave.reply.toLowerCase().includes('momo'), true);
  assert.equal(foodRecall.reply.toLowerCase().includes('momo'), true);
});

test('memory intent requires explicit save wording for preferences', () => {
  const directFood = handleMemoryIntent('i like sushi', {}, 'g1', 'u4');
  const directIdentity = handleMemoryIntent("i'm a gamer", {}, 'g1', 'u4');
  const saveFood = handleMemoryIntent('save that i like chicken', {}, 'g1', 'u4');
  const saveNum = handleMemoryIntent('save this number 2131231', {}, 'g1', 'u4');
  const combinedRecall = handleMemoryIntent('what i like and what is the number', {}, 'g1', 'u4');

  assert.equal(directFood, null);
  assert.equal(directIdentity, null);
  assert.equal(saveFood.reply.toLowerCase().includes('chicken'), true);
  assert.equal(saveNum.reply.toLowerCase().includes('2131231'), true);
  assert.equal(combinedRecall.reply.toLowerCase().includes('chicken'), true);
  assert.equal(combinedRecall.reply.includes('2131231'), true);
});

test('prompt-based memory directives can be parsed and applied', () => {
  const parsed = extractMemorySaveInstruction('sure thing! MEMORY_SAVE: {"type":"favorite_food","value":"chicken"}');
  const applied = applyMemorySaveInstruction(
    'MEMORY_SAVE: {"type":"number","value":"2131231"}',
    'g1',
    'u5',
    'remember this number 2131231',
  );
  const rejected = applyMemorySaveInstruction(
    'MEMORY_SAVE: {"type":"favorite_food","value":"chicken"}',
    'g1',
    'u6',
    'yeah goose',
  );

  assert.deepEqual(parsed, { type: 'favorite_food', value: 'chicken' });
  assert.equal(applied.memory.favoriteFood, undefined);
  assert.equal(applied.memory.savedNum, '2131231');
  assert.equal(rejected, null);
});
