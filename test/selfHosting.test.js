const test = require('node:test');
const assert = require('node:assert/strict');
const { isCreatorBypassUser } = require('../src/utils/creatorBypass');
const { hasCreatorWhitelistAccess, loadConfig } = require('../src/services/configService');
const { buildTermsAgreementPayload } = require('../src/services/termsService');
const { buildAdminSlashCommands } = require('../src/commands/adminCommands');

test('fresh state contains no provider credentials or privileged accounts', () => {
  const config = loadConfig();
  assert.deepEqual(config.geminiApiKeys, []);
  assert.equal(hasCreatorWhitelistAccess(config, 'stranger'), false);
  assert.equal(isCreatorBypassUser('stranger', ''), false);
  assert.equal(isCreatorBypassUser('', ''), false);
  assert.equal(isCreatorBypassUser('owner', 'owner'), true);
  assert.equal(isCreatorBypassUser('other', 'owner'), false);
  assert.equal(buildAdminSlashCommands().some(cmd => cmd.name === 'update'), false);
});

test('the default agreement shows local rules without external links', () => {
  const message = JSON.stringify(buildTermsAgreementPayload('member'));
  assert.match(message, /Acceptable Use Policy/);
  assert.doesNotMatch(message, /https?:/);
});
