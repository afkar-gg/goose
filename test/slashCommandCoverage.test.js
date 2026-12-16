const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSlashCommands } = require('../src/discord/slashRegistry');
const { ADMIN_LEGACY_TARGETS } = require('../src/commands/adminCommands');

const handlerSrc = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'discord', 'messageCreateHandler.js'),
  'utf8',
);

const registeredNames = new Set([
  ...buildSlashCommands({ includeAdminCommands: true }).map((command) => command.name),
  ...ADMIN_LEGACY_TARGETS,
]);

// Each `if (cmd === 'a' || cmd === 'b')` group is one command with shorthand aliases.
function dispatchChains() {
  const re = /if\s*\(\s*cmd\s*===?\s*'([a-zA-Z0-9_\-]+)'((?:\s*\|\|\s*cmd\s*===?\s*'[a-zA-Z0-9_\-]+')*)\s*\)/g;
  const out = [];
  let m;
  while ((m = re.exec(handlerSrc))) {
    out.push([m[1], ...[...m[2].matchAll(/'([a-zA-Z0-9_\-]+)'/g)].map((x) => x[1])]);
  }
  return out;
}

test('no standalone prefix command is missing a slash registration', () => {
  const gaps = dispatchChains()
    .filter((chain) => chain.length === 1 && !registeredNames.has(chain[0]))
    .map((chain) => chain[0]);
  assert.deepEqual(gaps, [], `prefix commands with no slash command: ${gaps.join(', ')}`);
});

test('only owner updates and reloads are prefix-only', () => {
  const dead = dispatchChains()
    .filter((chain) => !chain.some((name) => registeredNames.has(name)))
    .map((chain) => chain.join('|'));
  assert.deepEqual(dead, ['botupdate|update|bu|reload|rl|gitpull|pull']);
});

test('hugging face and per-provider key/model commands are exposed as slash commands', () => {
  const expected = ['lshfmodel', 'sethf', 'sethfocr', 'addgq', 'addhf', 'addgm'];
  const missing = expected.filter((name) => !registeredNames.has(name));
  assert.deepEqual(missing, [], `missing slash registrations: ${missing.join(', ')}`);
});

test('registered slash command count stays within the Discord global limit', () => {
  const count = buildSlashCommands({ includeAdminCommands: true }).length;
  assert.ok(count <= 100, `registered ${count} commands, Discord allows 100`);
});

test('help panel no longer advertises the removed mistral model lister', () => {
  const helpSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'commands', 'helpCommand.js'), 'utf8');
  assert.doesNotMatch(helpSrc, /lscbmodel|listcbmodel/i, 'help still references the deleted Mistral command');
});
