const {
  SlashCommandBuilder,
  InteractionContextType,
  ApplicationIntegrationType,
} = require('discord.js');

const PROVIDER_CHOICES = [
  { name: 'Groq', value: 'groq' },
  { name: 'Hugging Face', value: 'huggingface' },
  { name: 'Google Gemini', value: 'gemini' },
];

const LS_KEY_COMMANDS = { all: 'lsapi', groq: 'lsgq', huggingface: 'lshf', gemini: 'lsgm' };
const LS_MODEL_COMMANDS = { groq: 'lsgqmodel', huggingface: 'lshfmodel' };
const ADD_KEY_COMMANDS = { auto: 'addapi', groq: 'addgq', huggingface: 'addhf', gemini: 'addgm' };
const REMOVE_KEY_COMMANDS = { groq: 'rmgq', huggingface: 'rmhf', gemini: 'rmgm' };
const SET_MODEL_COMMANDS = {
  'groq:chat': 'setgq',
  'groq:ocr': 'setgqocr',
  'huggingface:chat': 'sethf',
  'huggingface:ocr': 'sethfocr',
};

function adminCommand(name, description) {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .setIntegrationTypes([ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall])
    .setContexts([InteractionContextType.Guild, InteractionContextType.BotDM, InteractionContextType.PrivateChannel]);
}

function buildAdminSlashCommands() {
  return [
    adminCommand('creator', 'DMs you the full creator command list.'),
    adminCommand('ls', 'List saved API keys or available models.')
      .addStringOption((opt) => opt
        .setName('view')
        .setDescription('What to list.')
        .setRequired(true)
        .addChoices(
          { name: 'API keys', value: 'keys' },
          { name: 'Chat models', value: 'models' },
          { name: 'OCR models (Groq only)', value: 'ocr-models' },
        ))
      .addStringOption((opt) => opt
        .setName('provider')
        .setDescription('Provider to show.')
        .setRequired(false)
        .addChoices({ name: 'All providers', value: 'all' }, ...PROVIDER_CHOICES))
      .addStringOption((opt) => opt
        .setName('status')
        .setDescription('Ready or rate limited keys.')
        .setRequired(false)
        .addChoices(
          { name: 'Ready', value: 'ready' },
          { name: 'Rate limited', value: 'ratelimited' },
        ))
      .addBooleanOption((opt) => opt
        .setName('unmasked')
        .setDescription('DM the full keys.')
        .setRequired(false)),
    adminCommand('addkey', 'Save a new API key.')
      .addStringOption((opt) => opt
        .setName('key')
        .setDescription('The API key to save.')
        .setRequired(true))
      .addStringOption((opt) => opt
        .setName('provider')
        .setDescription('Key provider.')
        .setRequired(false)
        .addChoices({ name: 'Detect automatically', value: 'auto' }, ...PROVIDER_CHOICES)),
    adminCommand('rmkey', 'Remove a saved API key.')
      .addStringOption((opt) => opt
        .setName('provider')
        .setDescription('Key provider.')
        .setRequired(true)
        .addChoices(...PROVIDER_CHOICES))
      .addStringOption((opt) => opt
        .setName('key')
        .setDescription('Key number, full key, or masked key.')
        .setRequired(true)),
    adminCommand('setmodel', 'Set the chat or OCR model order for a provider.')
      .addStringOption((opt) => opt
        .setName('provider')
        .setDescription('Provider to configure.')
        .setRequired(true)
        .addChoices(PROVIDER_CHOICES[0], PROVIDER_CHOICES[1]))
      .addStringOption((opt) => opt
        .setName('kind')
        .setDescription('Chat models or OCR models.')
        .setRequired(true)
        .addChoices({ name: 'Chat', value: 'chat' }, { name: 'OCR', value: 'ocr' }))
      .addStringOption((opt) => opt
        .setName('models')
        .setDescription('Groq: numbers like 1,3. Hugging Face: repo ids.')
        .setRequired(true)),
    adminCommand('blacklist', 'Block or unblock a user from using the bot everywhere.')
      .addStringOption((opt) => opt
        .setName('action')
        .setDescription('Add, remove, or list.')
        .setRequired(true)
        .addChoices(
          { name: 'Add', value: 'add' },
          { name: 'Remove', value: 'remove' },
          { name: 'List', value: 'list' },
        ))
      .addUserOption((opt) => opt
        .setName('user')
        .setDescription('User to add or remove.')
        .setRequired(false))
      .addStringOption((opt) => opt
        .setName('userid')
        .setDescription('User ID.')
        .setRequired(false))
      .addStringOption((opt) => opt
        .setName('duration')
        .setDescription('e.g. 30m, 7d, 1mo. Empty is permanent.')
        .setRequired(false))
      .addStringOption((opt) => opt
        .setName('reason')
        .setDescription('Reason, sent to the user.')
        .setRequired(false)),
    adminCommand('whitelist', 'Manage users allowed to use admin commands.')
      .addStringOption((opt) => opt
        .setName('action')
        .setDescription('Add, remove, or list.')
        .setRequired(true)
        .addChoices(
          { name: 'Add', value: 'add' },
          { name: 'Remove', value: 'remove' },
          { name: 'List', value: 'list' },
        ))
      .addUserOption((opt) => opt
        .setName('user')
        .setDescription('User to add or remove.')
        .setRequired(false))
      .addStringOption((opt) => opt
        .setName('userid')
        .setDescription('User ID.')
        .setRequired(false)),
    adminCommand('servers', 'Open the panel of servers Goose is in.'),
    adminCommand('getinvite', 'Create an invite link for a server Goose is in.')
      .addStringOption((opt) => opt
        .setName('server')
        .setDescription('Server ID to create the invite for.')
        .setRequired(true)),
    adminCommand('exit', 'Leave servers and manage the auto-leave list.')
      .addStringOption((opt) => opt
        .setName('action')
        .setDescription('What to do.')
        .setRequired(true)
        .addChoices(
          { name: 'Leave a server and remember it', value: 'leave' },
          { name: 'Show the exit list', value: 'list' },
          { name: 'Add a server to the exit list', value: 'add' },
          { name: 'Remove a server from the exit list', value: 'remove' },
          { name: 'Toggle a server on the exit list', value: 'toggle' },
          { name: 'Set auto exit on join', value: 'auto' },
        ))
      .addStringOption((opt) => opt
        .setName('server')
        .setDescription('Server ID.')
        .setRequired(false))
      .addBooleanOption((opt) => opt
        .setName('leave_now')
        .setDescription('Leave the server now.')
        .setRequired(false))
      .addStringOption((opt) => opt
        .setName('auto_mode')
        .setDescription('Auto exit mode.')
        .setRequired(false)
        .addChoices(
          { name: 'On', value: 'on' },
          { name: 'Off', value: 'off' },
          { name: 'Toggle', value: 'toggle' },
          { name: 'Status', value: 'status' },
        )),
    adminCommand('botstatus', 'Show or change the custom status Goose displays.')
      .addStringOption((opt) => opt
        .setName('action')
        .setDescription('What to do.')
        .setRequired(true)
        .addChoices(
          { name: 'Show', value: 'status' },
          { name: 'Set text', value: 'set' },
          { name: 'Clear', value: 'off' },
          { name: 'Reset to default', value: 'reset' },
        ))
      .addStringOption((opt) => opt
        .setName('text')
        .setDescription('New status text.')
        .setMaxLength(128)
        .setRequired(false)),
    adminCommand('airouting', 'Open the AI provider routing panel.'),
    adminCommand('rawmode', 'Turn the unfiltered AI mode on or off globally.')
      .addStringOption((opt) => opt
        .setName('mode')
        .setDescription('Mode.')
        .setRequired(true)
        .addChoices(
          { name: 'On', value: 'on' },
          { name: 'Off', value: 'off' },
          { name: 'Toggle', value: 'toggle' },
          { name: 'Status', value: 'status' },
        )),
    adminCommand('debug', 'Toggle or inspect AI debug mode for this server.')
      .addStringOption((opt) => opt
        .setName('mode')
        .setDescription('Mode.')
        .setRequired(true)
        .addChoices(
          { name: 'On', value: 'on' },
          { name: 'Off', value: 'off' },
          { name: 'Toggle', value: 'toggle' },
          { name: 'Status', value: 'status' },
          { name: 'Show last', value: 'show' },
        )),
    adminCommand('leaderboard', 'Post or remove the AI response leaderboard in this channel.'),
    adminCommand('botreply', 'Let the AI reply to other bots in a channel.')
      .addBooleanOption((opt) => opt
        .setName('enabled')
        .setDescription('Allow bot replies.')
        .setRequired(true))
      .addStringOption((opt) => opt
        .setName('channel')
        .setDescription('Channel ID or mention.')
        .setRequired(true)),
    adminCommand('setglog', 'Set where global logs are sent.')
      .addStringOption((opt) => opt
        .setName('scope')
        .setDescription('Which global log to configure.')
        .setRequired(true)
        .addChoices(
          { name: 'AI', value: 'ai' },
          { name: 'Mod actions', value: 'modactions' },
          { name: 'Errors', value: 'error' },
        ))
      .addStringOption((opt) => opt
        .setName('channel')
        .setDescription('Channel ID, mention, or off.')
        .setRequired(false)),
    adminCommand('testbot', 'Check a bot token: permissions, gateway, and message roundtrip.')
      .addStringOption((opt) => opt
        .setName('token')
        .setDescription('Bot token.')
        .setRequired(true))
      .addStringOption((opt) => opt
        .setName('server')
        .setDescription('Server ID.')
        .setRequired(false)),
    adminCommand('testai', 'Make one live AI call per configured provider.'),
    adminCommand('graph', 'Creator analytics charts.')
      .addStringOption((opt) => opt
        .setName('kind')
        .setDescription('What to chart.')
        .addChoices(
          { name: 'Joined servers per day', value: 'joined' },
          { name: 'Successful replies per day', value: 'replies' },
        )
        .setRequired(true))
      .addIntegerOption((opt) => opt
        .setName('days')
        .setDescription('Window size in days, 1 to 90 (default 14).')
        .setMinValue(1)
        .setMaxValue(90)
        .setRequired(false)),
    adminCommand('attachments', 'Toggle global attachment reading for the bot.')
      .addStringOption((opt) => opt
        .setName('mode')
        .setDescription('Mode.')
        .setRequired(false)
        .addChoices(
          { name: 'On', value: 'on' },
          { name: 'Off', value: 'off' },
          { name: 'Toggle', value: 'toggle' },
          { name: 'Status', value: 'status' },
        )),
    adminCommand('ocrtemperature', 'Set, show, or reset the global OCR temperature.')
      .addStringOption((opt) => opt
        .setName('action')
        .setDescription('What to do.')
        .setRequired(true)
        .addChoices(
          { name: 'Set', value: 'set' },
          { name: 'Show', value: 'show' },
          { name: 'Reset', value: 'reset' },
        ))
      .addNumberOption((opt) => opt
        .setName('value')
        .setDescription('0.00 to 2.00.')
        .setMinValue(0)
        .setMaxValue(2)
        .setRequired(false)),
    adminCommand('ai-limit', 'Manage per-server daily AI limits.')
      .addSubcommand((sub) => sub
        .setName('set')
        .setDescription('Set the daily AI limit for a server.')
        .addStringOption((opt) => opt.setName('server').setDescription('Server ID.').setRequired(true))
        .addIntegerOption((opt) => opt.setName('amount').setDescription('Daily request limit.').setMinValue(0).setRequired(true)))
      .addSubcommand((sub) => sub
        .setName('reset')
        .setDescription("Reset a server's AI usage count to 0.")
        .addStringOption((opt) => opt.setName('server').setDescription('Server ID.').setRequired(true)))
      .addSubcommand((sub) => sub
        .setName('view')
        .setDescription("View a server's AI usage and limit.")
        .addStringOption((opt) => opt.setName('server').setDescription('Server ID.').setRequired(true))),
    adminCommand('ai-unlimited', 'Manage servers with unlimited AI usage.')
      .addSubcommand((sub) => sub
        .setName('add')
        .setDescription('Grant a server unlimited AI usage.')
        .addStringOption((opt) => opt.setName('server').setDescription('Server ID.').setRequired(true)))
      .addSubcommand((sub) => sub
        .setName('remove')
        .setDescription("Remove a server's unlimited AI usage.")
        .addStringOption((opt) => opt.setName('server').setDescription('Server ID.').setRequired(true)))
      .addSubcommand((sub) => sub
        .setName('check')
        .setDescription('Check whether a server has unlimited AI usage.')
        .addStringOption((opt) => opt.setName('server').setDescription('Server ID.').setRequired(true))),
  ];
}

const ADMIN_SLASH_COMMAND_NAMES = new Set(buildAdminSlashCommands().map((command) => command.name));

const ADMIN_NATIVE_COMMANDS = new Set([
  'creator', 'blacklist', 'whitelist', 'graph', 'attachments', 'ocrtemperature', 'ai-limit', 'ai-unlimited',
]);

const ADMIN_LEGACY_TARGETS = new Set([
  ...Object.values(LS_KEY_COMMANDS),
  ...Object.values(LS_MODEL_COMMANDS),
  ...Object.values(ADD_KEY_COMMANDS),
  ...Object.values(REMOVE_KEY_COMMANDS),
  ...Object.values(SET_MODEL_COMMANDS),
  'lsgqocrmodel', 'servers', 'getinvite', 'exit', 'botstatus', 'airouting',
  'raw', 'debug', 'leaderboard', 'botreply', 'setglog', 'testbot', 'testai',
]);

function joinArgs(...parts) {
  return parts.map((part) => String(part ?? '').trim()).filter(Boolean).join(' ');
}

function resolveAdminLegacyCommand(interaction) {
  const options = interaction.options;
  const str = (name) => String(options.getString(name, false) || '').trim();
  const bool = (name) => options.getBoolean(name, false);

  switch (interaction.commandName) {
    case 'ls': {
      const view = str('view') || 'keys';
      const provider = str('provider') || (view === 'keys' ? 'all' : 'groq');
      if (view === 'keys') {
        return {
          command: LS_KEY_COMMANDS[provider] || 'lsapi',
          args: joinArgs(str('status') === 'ratelimited' ? 'rl' : '', bool('unmasked') ? 'un' : ''),
        };
      }
      if (view === 'ocr-models') {
        if (provider !== 'groq') return { error: 'OCR model lists are only available for Groq.' };
        return { command: 'lsgqocrmodel', args: '' };
      }
      if (!LS_MODEL_COMMANDS[provider]) return { error: 'Model lists are available for Groq and Hugging Face.' };
      return { command: LS_MODEL_COMMANDS[provider], args: '' };
    }
    case 'addkey':
      return { command: ADD_KEY_COMMANDS[str('provider') || 'auto'] || 'addapi', args: str('key') };
    case 'rmkey':
      return { command: REMOVE_KEY_COMMANDS[str('provider')] || 'rmgq', args: str('key') };
    case 'setmodel': {
      const command = SET_MODEL_COMMANDS[`${str('provider')}:${str('kind')}`];
      if (!command) return { error: 'Pick Groq or Hugging Face with chat or OCR.' };
      return { command, args: str('models').replace(/\s*,\s*/g, ',') };
    }
    case 'servers':
      return { command: 'servers', args: '' };
    case 'getinvite':
      return { command: 'getinvite', args: str('server') };
    case 'exit': {
      const action = str('action');
      const server = str('server');
      if (action === 'list') return { command: 'exit', args: 'list' };
      if (action === 'auto') return { command: 'exit', args: joinArgs('auto', str('auto_mode') || 'toggle') };
      if (action === 'toggle') return { command: 'exit', args: joinArgs('toggle', server) };
      if (!server) return { error: `Provide a server ID for ${action}.` };
      if (action === 'leave') return { command: 'exit', args: server };
      if (action === 'add') return { command: 'exit', args: joinArgs('add', server, bool('leave_now') ? '--leave' : '') };
      return { command: 'exit', args: joinArgs('remove', server) };
    }
    case 'botstatus': {
      const action = str('action');
      if (action !== 'set') return { command: 'botstatus', args: action };
      if (!str('text')) return { error: 'Provide the new status in the text option.' };
      return { command: 'botstatus', args: str('text') };
    }
    case 'airouting':
      return { command: 'airouting', args: '' };
    case 'rawmode':
      return { command: 'raw', args: str('mode') };
    case 'debug':
      return { command: 'debug', args: str('mode') };
    case 'leaderboard':
      return { command: 'leaderboard', args: '' };
    case 'botreply':
      return { command: 'botreply', args: joinArgs(bool('enabled') ? 'true' : 'false', str('channel')) };
    case 'setglog':
      return { command: 'setglog', args: joinArgs(str('scope'), str('channel')) };
    case 'testbot':
      return { command: 'testbot', args: joinArgs(str('token'), str('server')) };
    case 'testai':
      return { command: 'testai', args: '' };
    default:
      return null;
  }
}

module.exports = {
  buildAdminSlashCommands,
  resolveAdminLegacyCommand,
  ADMIN_SLASH_COMMAND_NAMES,
  ADMIN_NATIVE_COMMANDS,
  ADMIN_LEGACY_TARGETS,
};
