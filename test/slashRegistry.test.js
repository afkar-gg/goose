const test = require('node:test');
const assert = require('node:assert/strict');

const { MAX_AI_RANDOM_TRIGGER_PERCENT } = require('../src/services/configService');
const { buildSlashCommands } = require('../src/discord/slashRegistry');
const { buildAdminSlashCommands } = require('../src/commands/adminCommands');

test('setrandomtrigger slash command caps percent option at max random trigger percent', () => {
  const commands = buildSlashCommands().map((command) => command.toJSON());
  const command = commands.find((entry) => entry.name === 'setrandomtrigger');
  const percentOption = command?.options?.find((option) => option.name === 'percent');

  assert.equal(percentOption?.max_value, MAX_AI_RANDOM_TRIGGER_PERCENT);
  assert.equal(percentOption?.description.includes(`0-${MAX_AI_RANDOM_TRIGGER_PERCENT}`), true);
});

test('setlownoise slash command exposes threshold controls with sensible limits', () => {
  const commands = buildSlashCommands().map((command) => command.toJSON());
  const command = commands.find((entry) => entry.name === 'setlownoise');
  const thresholdOption = command?.options?.find((option) => option.name === 'threshold');

  assert.equal(command?.dm_permission, false);
  assert.equal(thresholdOption?.min_value, 0);
  assert.equal(thresholdOption?.max_value, 25);
  assert.equal(thresholdOption?.description.includes('busy'), true);
});

test('websearch slash command exposes admin setting actions', () => {
  const commands = buildSlashCommands().map((command) => command.toJSON());
  const command = commands.find((entry) => entry.name === 'websearch');

  assert.equal(command?.dm_permission, false);
  assert.deepEqual(command?.options?.[0]?.choices?.map((choice) => choice.value), [
    'enable',
    'disable',
    'status',
  ]);
});

test('legacy server controls now have slash equivalents', () => {
  const commands = buildSlashCommands().map((command) => command.toJSON());
  const byName = new Map(commands.map((command) => [command.name, command]));

  const weaoCommand = byName.get('weao');
  assert.ok(weaoCommand);
  assert.deepEqual((weaoCommand?.options || []).map((option) => option.name), ['action']);
  assert.deepEqual((weaoCommand?.options?.[0]?.choices || []).map((choice) => choice.value), ['on', 'off', 'status', 'toggle']);

  const disableCommand = byName.get('disable');
  assert.ok(disableCommand);
  assert.deepEqual((disableCommand?.options || []).map((option) => option.name), ['command']);

  const maintenanceCommand = byName.get('maintenance');
  assert.ok(maintenanceCommand);
  assert.deepEqual((maintenanceCommand?.options || []).map((option) => option.name), ['action', 'message']);
});

test('admin commands live on the admin bot with handler-compatible options', () => {
  const mainNames = new Set(buildSlashCommands().map((command) => command.name));
  const admin = new Map(buildAdminSlashCommands().map((command) => [command.name, command.toJSON()]));

  for (const name of ['blacklist', 'whitelist', 'ocrtemperature', 'ls', 'graph', 'attachments']) {
    assert.equal(mainNames.has(name), false, `${name} should not be on the main bot`);
    assert.ok(admin.has(name), `${name} should be on the admin bot`);
  }

  assert.deepEqual(admin.get('blacklist').options.map((option) => option.name), ['action', 'user', 'userid', 'duration', 'reason']);
  assert.deepEqual(admin.get('whitelist').options.map((option) => option.name), ['action', 'user', 'userid']);

  const ocrCommand = admin.get('ocrtemperature');
  const valueOption = ocrCommand.options.find((option) => option.name === 'value');
  assert.deepEqual(ocrCommand.options.map((option) => option.name), ['action', 'value']);
  assert.equal(valueOption?.min_value, 0);
  assert.equal(valueOption?.max_value, 2);

  for (const command of admin.values()) {
    assert.deepEqual(command.integration_types, [0, 1]);
    assert.deepEqual(command.contexts, [0, 1, 2]);
  }

  const statsCommand = buildSlashCommands().map((command) => command.toJSON()).find((command) => command.name === 'stats');
  assert.equal(statsCommand?.description.includes('CPU'), true);
});

test('no slash command exposes a generic args option', () => {
  const all = [...buildSlashCommands(), ...buildAdminSlashCommands()].map((command) => command.toJSON());
  const withArgs = all.filter((command) => (command.options || []).some((option) => option.name === 'args'));
  assert.deepEqual(withArgs.map((command) => command.name), []);
});

test('summarize is registered as a server-only command', () => {
  const summarize = buildSlashCommands().map((command) => command.toJSON()).find((command) => command.name === 'summarize');
  assert.ok(summarize);
  assert.equal(summarize.dm_permission, false);
});

test('ai command is serverless and takes a prompt', () => {
  const ai = buildSlashCommands().map((command) => command.toJSON()).find((command) => command.name === 'ai');
  assert.equal(ai.options[0].name, 'prompt');
  assert.equal(ai.options[0].required, true);
  assert.deepEqual(ai.integration_types, [0, 1]);
  assert.deepEqual(ai.contexts, [0, 1, 2]);
});

test('admin commands are added to the main bot only when requested', () => {
  const adminNames = buildAdminSlashCommands().map((command) => command.name);
  const withAdmin = new Set(buildSlashCommands({ includeAdminCommands: true }).map((command) => command.name));
  assert.ok(adminNames.every((name) => withAdmin.has(name)));
  assert.equal(withAdmin.size, buildSlashCommands({ includeAdminCommands: true }).length);
});

test('slash registry stays within Discord global command limits', () => {
  const commands = buildSlashCommands({ includeAdminCommands: true }).map((command) => command.toJSON());
  assert.equal(commands.length <= 100, true);
  assert.equal(new Set(commands.map((command) => command.name)).size, commands.length);
});

test('search, Ask-Goose, and the ai attachment option are serverless', () => {
  const commands = new Map(buildSlashCommands().map((command) => [command.name, command.toJSON()]));
  const search = commands.get('search');
  const askGoose = commands.get('Ask-Goose');
  const ai = commands.get('ai');

  assert.deepEqual(search.options.map((option) => option.name), ['query']);
  assert.equal(askGoose.type, 3);
  assert.deepEqual(ai.options.map((option) => option.name), ['prompt', 'attachment']);
  assert.equal(ai.options[1].required, false);
  for (const command of [search, askGoose, ai]) {
    assert.deepEqual(command.integration_types, [0, 1]);
    assert.deepEqual(command.contexts, [0, 1, 2]);
  }
});
