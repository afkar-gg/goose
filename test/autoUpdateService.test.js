const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createAutoUpdateService, purgeProjectModuleCache } = require('../src/services/autoUpdateService');

test('purgeProjectModuleCache deletes cached files under src', () => {
  const dummyModulePath = path.resolve(__dirname, '../src/utils/text.js');
  require(dummyModulePath);
  assert.ok(require.cache[dummyModulePath]);

  const purged = purgeProjectModuleCache(path.resolve(__dirname, '../src'));
  assert.ok(purged.includes(dummyModulePath));
  assert.strictEqual(require.cache[dummyModulePath], undefined);
});

test('createAutoUpdateService executes reload cycle with progress and timing', async () => {
  let reloaded = false;
  const progressStages = [];

  const service = createAutoUpdateService({
    onReload: async () => {
      reloaded = true;
    },
    logger: { log: () => {}, error: () => {} },
  });

  const res = await service.updateAndReload({
    pull: false,
    onProgress: (stage) => progressStages.push(stage),
  });

  assert.strictEqual(res.success, true);
  assert.strictEqual(reloaded, true);
  assert.ok(Number.isFinite(res.durationMs));
  assert.strictEqual(progressStages.includes('reloading'), true);
  assert.strictEqual(service.isUpdating(), false);
});

test('createAutoUpdateService handles reload failure gracefully', async () => {
  const service = createAutoUpdateService({
    onReload: async () => {
      throw new Error('Compilation syntax error simulated');
    },
    logger: { log: () => {}, error: () => {} },
  });

  const res = await service.updateAndReload({ pull: false });
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.stage, 'reload');
  assert.ok(res.message.includes('Compilation syntax error simulated'));
  assert.ok(Number.isFinite(res.durationMs));
  assert.strictEqual(service.isUpdating(), false);
});
