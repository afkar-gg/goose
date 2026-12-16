const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildExecutorTrackerSummary,
  getCachedExecutorNames,
  isExecutorQuestion,
  updateExecutorNameCache,
} = require('../src/services/weaoService');

test('detects direct executor and weao questions', () => {
  assert.equal(isExecutorQuestion('is solara executor detected rn?'), true);
  assert.equal(isExecutorQuestion('show weao tracker'), true);
  assert.equal(isExecutorQuestion('what is UNC for xeno'), true);
  assert.equal(isExecutorQuestion('potassium'), true);
  assert.equal(isExecutorQuestion('recommend me mobile executors'), true);
  assert.equal(isExecutorQuestion('best windows internal executors right now'), true);
});

test('ignores ambiguous executor names without status qualifiers', () => {
  assert.equal(isExecutorQuestion('can you explain codex architecture'), false);
  assert.equal(isExecutorQuestion('wave hello to everyone'), false);
  assert.equal(isExecutorQuestion('delta migration strategy'), false);
  assert.equal(isExecutorQuestion('unc'), false);
  assert.equal(isExecutorQuestion('UNC means unified naming convention'), false);
  assert.equal(isExecutorQuestion('detected'), false);
});

test('allows name queries when paired with status qualifiers', () => {
  assert.equal(isExecutorQuestion('is wave detected'), true);
  assert.equal(isExecutorQuestion('delta status updated or outdated?'), true);
});

test('detects live cached executor names without hardcoding all names', () => {
  updateExecutorNameCache([{ title: 'Nebula X' }, { title: 'Flux' }]);

  assert.equal(getCachedExecutorNames().includes('nebula x'), true);
  assert.equal(isExecutorQuestion('is nebula x detected rn'), true);
  assert.equal(isExecutorQuestion('flux'), true);
});

test('ambiguous cached names still need status context', () => {
  updateExecutorNameCache([{ title: 'Wave' }, { title: 'Codex' }]);

  assert.equal(isExecutorQuestion('wave hello'), false);
  assert.equal(isExecutorQuestion('codex architecture'), false);
  assert.equal(isExecutorQuestion('is codex updated'), true);
});

test('specific unknown executor query does not fall back to first tracker row', () => {
  updateExecutorNameCache([{ title: 'Velocity' }, { title: 'Potassium' }]);
  const block = buildExecutorTrackerSummary([
    { title: 'Potassium', extype: 'wexecutor', platform: 'Windows', updated: true, detected: false, free: true, updatedDate: '04/01/2026' },
    { title: 'Velocity', extype: 'wexecutor', platform: 'Windows', updated: true, detected: false, free: true, updatedDate: '04/02/2026' },
  ], 'is banana executor detected', 3);

  assert.match(block, /match_status: no_match/);
  assert.match(block, /results: 0\/2/);
  assert.doesNotMatch(block, /^\d+\.\s+Potassium/m);
});
