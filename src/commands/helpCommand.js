const { chunkLines } = require('../utils/text');
const { getTermsUrl, getPrivacyUrl } = require('../services/termsService');

const MAX_AI_RANDOM_TRIGGER_PERCENT = 10;

function buildHelpText(prefix, { includeAll = false } = {}) {
  const sections = [
    {
      title: 'Works anywhere',
      items: [
        ['/ai <prompt> [attachment]', 'ask Goose, reply within two minutes'],
        ['/search <query>', 'web search with sources'],
        ['Ask-Goose', 'reply to a message from its Apps menu'],
        ['/translate <target> <text>', 'translate text'],
        ['Translate-Message', 'translate a message from its Apps menu'],
        ['/ping', 'check bot latency'],
        ['/help', 'show this command list'],
        ['/version', 'show the bot version'],
        ['/stats', 'show bot stats'],
        ['/presence <optout|optin|status|dashboard>', 'control inclusion in live server counts'],
      ],
    },
    {
      title: 'Server setup',
      items: [
        ['/guide', 'setup walkthrough'],
        ['/setprefix <new>', 'change this server prefix'],
        ['/setlogchannel', 'set the mod log channel'],
        ['/honeypot', 'set a honeypot trap'],
      ],
    },
    {
      title: 'AI tools',
      items: [
        ['/summarize [limit]', 'DM a summary of recent messages'],
        ['/knowledge <add|remove|list|help|clear>', 'manage server AI knowledge'],
        ['/autorespond <add|remove|set|off|show|help>', 'manage AI reply triggers'],
        [`/setrandomtrigger <0-${MAX_AI_RANDOM_TRIGGER_PERCENT}|status>`, 'set random AI reply chance'],
        ['/setlownoise <0-25|status>', 'busy channel threshold'],
        ['/websearch <enable|disable|status>', 'toggle web search'],
        ['/weao <on|off|toggle|status>', 'toggle WEAO'],
        ['/maintenance <status|on|off> [message]', 'set maintenance mode'],
        ['/setkey <provider> <key>', 'save an encrypted server key'],
        ['/removekey', 'remove the server API key'],
        ['/keystatus', 'check the server API key'],
        ['/ai-usage', 'check AI usage'],
      ],
    },
    {
      title: 'Moderation',
      items: [
        ['/say', 'confirm within two minutes, mentions require a server review channel'],
        ['/disable <command>', 'toggle a command'],
      ],
    },
  ];

  if (includeAll) {
    sections.push({
      title: 'Admin bot',
      items: [
        [`${prefix}botupdate / ${prefix}reload`, 'owner only, pull and reload or reload locally'],
        ['/creator', 'DM this full command list'],
        ['/ls <keys|models|ocr-models> [provider] [status] [unmasked]', 'list API keys or models'],
        ['/addkey <key> [provider]', 'add an API key'],
        ['/rmkey <provider> <key>', 'remove an API key'],
        ['/setmodel <provider> <chat|ocr> <models>', 'set chat or OCR model fallbacks'],
        ['/blacklist <add|remove|list> [user] [userid] [duration] [reason]', 'block a user from the bot'],
        ['/whitelist <add|remove|list> [user] [userid]', 'manage admin access'],
        ['/servers', 'list servers'],
        ['/getinvite <server>', 'get a server invite'],
        ['/exit <action> [server] [leave_now] [auto_mode]', 'leave servers or manage the exit list'],
        ['/botstatus <action> [text]', 'set the bot status'],
        ['/airouting', 'AI provider routing'],
        ['/rawmode <on|off|toggle|status>', 'toggle raw AI mode'],
        ['/debug <on|off|toggle|status|show>', 'server admins can enable temporary diagnostics'],
        ['/leaderboard', 'toggle the leaderboard here'],
        ['/botreply <enabled> <channel>', 'let the AI reply to bots'],
        ['/setglog <ai|modactions|error> [channel]', 'set global log channels'],
        ['/testbot <token> [server]', 'test a bot token'],
        ['/testai', 'test AI providers'],
        ['/graph <joined|replies> [days]', 'analytics charts'],
        ['/attachments [on|off|toggle|status]', 'toggle attachment reading'],
        ['/ocrtemperature <set|show|reset> [value]', 'set OCR temperature'],
        ['/ai-limit set|reset|view <server> [amount]', 'server AI limits'],
        ['/ai-unlimited add|remove|check <server>', 'unlimited AI servers'],
      ],
    });
  }

  const lines = [
    includeAll ? '**Goose Help - All Commands**' : '**Goose Help**',
  ];
  for (const section of sections) {
    lines.push('', `**${section.title}**`);
    for (const [usage, description] of section.items) {
      lines.push(`• \`${usage}\` - ${description}`);
    }
  }
  lines.push('');
  if (getTermsUrl()) lines.push(`• Terms of Service: ${getTermsUrl()}`);
  if (getPrivacyUrl()) lines.push(`• Privacy Policy: ${getPrivacyUrl()}`);
  return lines.join('\n');
}

function buildHelpEmbeds(prefix, options) {
  const text = buildHelpText(prefix, options);
  const chunks = chunkLines(String(text || '').split(/\r?\n/g), 3900);
  return chunks.map((chunk, idx) => ({
    color: 0x5865f2,
    title: idx === 0 ? 'Goose Help' : `Goose Help (cont. ${idx + 1})`,
    description: chunk,
  }));
}

async function dmHelp(user, prefix, options) {
  const embeds = buildHelpEmbeds(prefix, options);
  for (const embed of embeds) {
    await user.send({ embeds: [embed] });
  }
}

module.exports = {
  buildHelpText,
  buildHelpEmbeds,
  dmHelp,
};
