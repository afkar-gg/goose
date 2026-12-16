const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MODERATION_PREFIX_COMMANDS,
  MODERATION_SLASH_COMMANDS,
  isModerationPrefixCommand,
  isModerationSlashCommand,
} = require('../src/commands/moderationCommands');

test('knowledge/autorespond are registered as moderation commands and dangerous commands are removed', () => {
  assert.equal(MODERATION_PREFIX_COMMANDS.has('knowledge'), true);
  assert.equal(MODERATION_SLASH_COMMANDS.has('knowledge'), true);
  assert.equal(MODERATION_PREFIX_COMMANDS.has('autorespond'), true);
  assert.equal(MODERATION_SLASH_COMMANDS.has('autorespond'), true);

  assert.equal(isModerationPrefixCommand('mute'), false);
  assert.equal(isModerationPrefixCommand('kick'), false);
  assert.equal(isModerationPrefixCommand('ban'), false);
  assert.equal(isModerationPrefixCommand('tempban'), false);

  assert.equal(isModerationSlashCommand('mute'), false);
  assert.equal(isModerationSlashCommand('kick'), false);
  assert.equal(isModerationSlashCommand('ban'), false);
  assert.equal(isModerationSlashCommand('tempban'), false);
});
