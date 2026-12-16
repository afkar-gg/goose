const test = require('node:test');
const assert = require('node:assert/strict');
const { handleUpdateCommand } = require('../src/commands/updateCommand');

test('handleUpdateCommand rejects unauthorized non-creator users', async () => {
  let repliedContent = '';
  const message = {
    author: { id: '999999999999999999' },
  };

  const handled = await handleUpdateCommand({
    message,
    command: 'botupdate',
    CREATOR_USER_ID: '123456789012345678',
    safeReply: async (_msg, payload) => {
      repliedContent = payload.content;
    },
  });

  assert.strictEqual(handled, true);
  assert.ok(repliedContent.includes('Unauthorized'));
});

test('handleUpdateCommand executes botupdate flow with multi-stage progress and structured result', async () => {
  const edits = [];
  let initialReply = '';

  const mockStatusMsg = {
    edit: async (payload) => {
      edits.push(payload.content);
    },
  };

  const message = {
    author: { id: '100000000000000099' },
  };

  const mockAutoUpdateService = {
    updateAndReload: async ({ pull, onProgress }) => {
      if (typeof onProgress === 'function') {
        await onProgress('pulling');
        await onProgress('reloading');
      }
      return {
        success: true,
        pullResult: {
          updated: true,
          latestCommit: 'abc1234 - feat: update system (Dev)',
          changedSummary: '2 files changed, 15 insertions(+)',
        },
        reloadResult: {
          purgedCount: 38,
        },
        durationMs: 250,
      };
    },
  };

  const handled = await handleUpdateCommand({
    message,
    command: 'botupdate',
    CREATOR_USER_ID: '100000000000000099',
    autoUpdateService: mockAutoUpdateService,
    safeReply: async (_msg, payload) => {
      initialReply = payload.content;
      return mockStatusMsg;
    },
  });

  assert.strictEqual(handled, true);
  assert.ok(initialReply.includes('Updating bot... [1/2]'));
  assert.ok(edits.length >= 2);

  const finalOutput = edits[edits.length - 1];
  assert.ok(finalOutput.includes('Bot Update Completed'));
  assert.ok(finalOutput.includes('• Status: Updated'));
  assert.ok(finalOutput.includes('• Latest Commit: `abc1234 - feat: update system (Dev)`'));
  assert.ok(finalOutput.includes('• Changes: `2 files changed, 15 insertions(+)`'));
  assert.ok(finalOutput.includes('• Modules Reloaded: `38 modules`'));
  assert.ok(finalOutput.includes('• Execution Time: `250ms`'));
});

test('handleUpdateCommand formats error output on failure', async () => {
  const edits = [];

  const mockStatusMsg = {
    edit: async (payload) => {
      edits.push(payload.content);
    },
  };

  const message = {
    author: { id: '100000000000000099' },
  };

  const mockAutoUpdateService = {
    updateAndReload: async () => ({
      success: false,
      stage: 'git_pull',
      message: 'Git pull failed: merge conflict in file.js',
      durationMs: 120,
    }),
  };

  await handleUpdateCommand({
    message,
    command: 'botupdate',
    CREATOR_USER_ID: '100000000000000099',
    autoUpdateService: mockAutoUpdateService,
    safeReply: async () => mockStatusMsg,
  });

  const finalOutput = edits[edits.length - 1];
  assert.ok(finalOutput.includes('**Bot Update Failed**'));
  assert.ok(finalOutput.includes('**Failure Stage:** Git Pull'));
  assert.ok(finalOutput.includes('merge conflict in file.js'));
});
