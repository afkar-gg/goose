const MODERATION_PREFIX_COMMANDS = new Set([
  'honeypot',
  'setlogchannel',
  'setlogch',
  'setglog',
  'setlog',
  'setprefix',
  'knowledge',
  'autorespond',
  'disable',
  'setrandomtrigger',
  'setlownoise',
  'settrigger',
  'triggerchance',
]);

const MODERATION_SLASH_COMMANDS = new Set([
  'honeypot',
  'setprefix',
  'knowledge',
  'autorespond',
  'weao',
  'disable',
  'maintenance',
  'setrandomtrigger',
  'setlownoise',
  'setlogchannel',
  'attachments',
  'say',
]);

function isModerationPrefixCommand(cmd) {
  return MODERATION_PREFIX_COMMANDS.has(String(cmd || '').toLowerCase());
}

function isModerationSlashCommand(commandName) {
  return MODERATION_SLASH_COMMANDS.has(String(commandName || '').toLowerCase());
}

module.exports = {
  MODERATION_PREFIX_COMMANDS,
  MODERATION_SLASH_COMMANDS,
  isModerationPrefixCommand,
  isModerationSlashCommand,
};
