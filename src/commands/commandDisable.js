const COMMAND_ALIASES = new Map([
  ['aibl', 'blacklist'],
  ['aiblacklist', 'blacklist'],
  ['bl', 'blacklist'],
  ['addgq', 'addapi'],
  ['addhf', 'addapi'],
  ['addcb', 'addapi'],
  ['lsgq', 'lsapi'],
  ['lshf', 'lsapi'],
  ['lscb', 'lsapi'],
  ['setbanch', 'honeypot'],
  ['setlogch', 'setlogchannel'],
  ['setlog', 'setglog'],
  ['settrigger', 'setrandomtrigger'],
  ['triggerchance', 'setrandomtrigger'],
  ['guilds', 'servers'],
]);

const UNDISABLEABLE_COMMANDS = new Set(['disable']);

function normalizeCommandName(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  const withoutPrefix = raw.replace(/^[./!$?]+/, '');
  return COMMAND_ALIASES.get(withoutPrefix) || withoutPrefix;
}

function normalizeDisabledCommands(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    const name = normalizeCommandName(item);
    if (!name || UNDISABLEABLE_COMMANDS.has(name) || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out.slice(0, 200);
}

function isCommandDisabled(guildCfg, commandName, { creatorBypass = false } = {}) {
  if (creatorBypass) return false;
  const name = normalizeCommandName(commandName);
  if (!name) return false;
  return normalizeDisabledCommands(guildCfg?.disabledCommands).includes(name);
}

function formatDisabledCommands(guildCfg) {
  const list = normalizeDisabledCommands(guildCfg?.disabledCommands);
  return list.length ? list.map((cmd) => `\`${cmd}\``).join(', ') : '(none)';
}

module.exports = {
  COMMAND_ALIASES,
  UNDISABLEABLE_COMMANDS,
  normalizeCommandName,
  normalizeDisabledCommands,
  isCommandDisabled,
  formatDisabledCommands,
};
