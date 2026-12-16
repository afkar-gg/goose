const test = require('node:test');
const assert = require('node:assert/strict');

const { createDebugLogger } = require('../../src/utils/debug');

test('createDebugLogger returns a function', () => {
  const logger = createDebugLogger('TEST', false);
  assert.equal(typeof logger, 'function');
});

test('createDebugLogger does not log when disabled', () => {
  const logs = [];
  const originalLog = console.log;
  console.log = (...args) => logs.push(args);

  const logger = createDebugLogger('TEST', false);
  logger('test message');

  console.log = originalLog;
  assert.equal(logs.length, 0);
});

test('createDebugLogger logs when enabled', () => {
  const logs = [];
  const originalLog = console.log;
  console.log = (...args) => logs.push(args);

  const logger = createDebugLogger('TEST', true);
  logger('test message');

  console.log = originalLog;
  assert.equal(logs.length, 1);
  assert.ok(logs[0][0].includes('[TEST DEBUG'));
  assert.equal(logs[0][1], 'test message');
});
