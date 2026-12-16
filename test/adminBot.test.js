const test = require('node:test');
const assert = require('node:assert/strict');

const { createAdminInteractionHandler, ADMIN_ONLY_TEXT } = require('../src/discord/adminBot');
const { resolveAdminLegacyCommand } = require('../src/commands/adminCommands');

function fakeCommand(commandName, values = {}) {
  const interaction = {
    commandName,
    user: { id: 'admin' },
    isChatInputCommand: () => true,
    options: {
      getString: (name) => values[name] ?? null,
      getBoolean: (name) => values[name] ?? null,
    },
    replies: [],
    reply: async (payload) => { interaction.replies.push(payload); interaction.replied = true; },
    deferReply: async (payload) => { interaction.deferPayload = payload; interaction.deferred = true; },
    editReply: async (payload) => { interaction.replies.push(payload); interaction.replied = true; },
  };
  return interaction;
}

function buildHandler(overrides = {}) {
  const calls = { legacy: [], delegated: [] };
  const handler = createAdminInteractionHandler({
    config: {},
    hasCreatorWhitelistAccess: () => true,
    executeLegacySlashCommand: async (payload) => {
      calls.legacy.push(payload);
      await payload.interaction.editReply({ content: 'ok' });
    },
    onInteractionCreate: async (interaction) => { calls.delegated.push(interaction.commandName || interaction.customId); },
    ...overrides,
  });
  return { handler, calls };
}

test('/ls maps to the matching list command with named filters', () => {
  assert.deepEqual(resolveAdminLegacyCommand(fakeCommand('ls', { view: 'keys' })), { command: 'lsapi', args: '' });
  assert.deepEqual(
    resolveAdminLegacyCommand(fakeCommand('ls', { view: 'keys', provider: 'groq', status: 'ratelimited', unmasked: true })),
    { command: 'lsgq', args: 'rl un' },
  );
  assert.deepEqual(resolveAdminLegacyCommand(fakeCommand('ls', { view: 'keys', provider: 'huggingface' })), { command: 'lshf', args: '' });
  assert.deepEqual(resolveAdminLegacyCommand(fakeCommand('ls', { view: 'models', provider: 'huggingface' })), { command: 'lshfmodel', args: '' });
  assert.deepEqual(resolveAdminLegacyCommand(fakeCommand('ls', { view: 'ocr-models' })), { command: 'lsgqocrmodel', args: '' });
  assert.ok(resolveAdminLegacyCommand(fakeCommand('ls', { view: 'models', provider: 'gemini' })).error);
});

test('admin commands translate named options into legacy arguments', () => {
  assert.deepEqual(resolveAdminLegacyCommand(fakeCommand('setmodel', { provider: 'groq', kind: 'ocr', models: '1, 3' })), { command: 'setgqocr', args: '1,3' });
  assert.deepEqual(resolveAdminLegacyCommand(fakeCommand('addkey', { key: 'gsk_x' })), { command: 'addapi', args: 'gsk_x' });
  assert.deepEqual(resolveAdminLegacyCommand(fakeCommand('rmkey', { provider: 'gemini', key: '2' })), { command: 'rmgm', args: '2' });
  assert.deepEqual(resolveAdminLegacyCommand(fakeCommand('exit', { action: 'add', server: '123456', leave_now: true })), { command: 'exit', args: 'add 123456 --leave' });
  assert.deepEqual(resolveAdminLegacyCommand(fakeCommand('botstatus', { action: 'set', text: 'hello world' })), { command: 'botstatus', args: 'hello world' });
  assert.equal(resolveAdminLegacyCommand(fakeCommand('update')), null);
  assert.ok(resolveAdminLegacyCommand(fakeCommand('exit', { action: 'remove' })).error);
});

test('admin handler blocks users outside the creator whitelist', async () => {
  const { handler, calls } = buildHandler({ hasCreatorWhitelistAccess: () => false });
  const interaction = fakeCommand('ls', { view: 'keys' });
  await handler(interaction);
  assert.equal(calls.legacy.length, 0);
  assert.equal(interaction.replies[0].content, ADMIN_ONLY_TEXT);
  assert.equal(interaction.replies[0].flags, 64);
});

test('admin handler runs legacy commands deferred and public', async () => {
  const { handler, calls } = buildHandler();
  const interaction = fakeCommand('ls', { view: 'keys', provider: 'gemini' });
  await handler(interaction);
  assert.equal(interaction.deferred, true);
  assert.equal(interaction.deferPayload, undefined);
  assert.deepEqual(calls.legacy.map(({ commandName, args }) => ({ commandName, args })), [{ commandName: 'lsgm', args: '' }]);
});

test('admin handler delegates native commands, components, and other commands', async () => {
  const { handler, calls } = buildHandler();
  await handler(fakeCommand('blacklist', { action: 'list' }));
  await handler(fakeCommand('ping'));
  await handler({ customId: 'apilist:abc', isChatInputCommand: () => false });
  assert.deepEqual(calls.delegated, ['blacklist', 'ping', 'apilist:abc']);
  assert.equal(calls.legacy.length, 0);
});

test('admin command replies drop the ephemeral flag so the server decides visibility', async () => {
  const { handler } = buildHandler({
    onInteractionCreate: async (interaction) => {
      await interaction.reply({ content: 'list', ephemeral: true, flags: 64 });
    },
  });
  const interaction = fakeCommand('blacklist', { action: 'list' });
  await handler(interaction);
  assert.equal(interaction.replies[0].ephemeral, undefined);
  assert.equal(interaction.replies[0].flags, 0);
});
