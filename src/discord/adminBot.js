const { Client, Options, GatewayIntentBits, Partials, REST, Routes } = require('discord.js');
const {
  buildAdminSlashCommands,
  resolveAdminLegacyCommand,
  ADMIN_SLASH_COMMAND_NAMES,
  ADMIN_NATIVE_COMMANDS,
} = require('../commands/adminCommands');

const ADMIN_ONLY_TEXT = 'This bot is only for the owner and whitelisted users.';

function withoutEphemeral(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const { ephemeral: _ephemeral, ...rest } = payload;
  if (typeof rest.flags === 'number') rest.flags &= ~64;
  return rest;
}

function makeRepliesPublic(interaction) {
  for (const method of ['reply', 'deferReply', 'followUp']) {
    if (typeof interaction[method] !== 'function') continue;
    const original = interaction[method].bind(interaction);
    interaction[method] = (payload) => original(withoutEphemeral(payload));
  }
}

function createAdminInteractionHandler({
  config,
  hasCreatorWhitelistAccess,
  executeLegacySlashCommand,
  onInteractionCreate,
} = {}) {
  async function replyText(interaction, content) {
    const payload = { content, flags: 64, allowedMentions: { parse: [] } };
    if (interaction.deferred || interaction.replied) {
      return interaction.editReply({ content, allowedMentions: { parse: [] } }).catch(() => null);
    }
    return interaction.reply(payload).catch(() => null);
  }

  return async function onAdminInteraction(interaction) {
    const isAdminCommand = interaction.isChatInputCommand?.()
      && ADMIN_SLASH_COMMAND_NAMES.has(interaction.commandName);
    if (!isAdminCommand) {
      return onInteractionCreate(interaction);
    }

    if (!hasCreatorWhitelistAccess(config, interaction.user?.id)) {
      await replyText(interaction, ADMIN_ONLY_TEXT);
      return;
    }

    makeRepliesPublic(interaction);

    if (ADMIN_NATIVE_COMMANDS.has(interaction.commandName)) {
      return onInteractionCreate(interaction);
    }

    const resolved = resolveAdminLegacyCommand(interaction);
    if (!resolved || resolved.error) {
      await replyText(interaction, resolved?.error || `I do not know how to handle \`/${interaction.commandName}\` yet.`);
      return;
    }

    await interaction.deferReply();
    try {
      await executeLegacySlashCommand({ interaction, commandName: resolved.command, args: resolved.args });
    } catch (err) {
      console.error(`[admin command error: ${interaction.commandName}]`, err);
      await replyText(interaction, 'An error occurred while running this command.');
      return;
    }
    if (!interaction.replied) {
      await replyText(interaction, 'Done.');
    }
  };
}

function createAdminBot({ token, onInteraction } = {}) {
  if (!token) return null;

  const client = new Client({
    makeCache: Options.cacheWithLimits({ MessageManager: 0, GuildMemberManager: 0 }),
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.DirectMessages],
    partials: [Partials.Channel],
  });

  client.once('ready', async () => {
    console.log(`[admin bot] Logged in as ${client.user.tag}`);
    try {
      const rest = new REST({ version: '10' }).setToken(token);
      await rest.put(Routes.applicationCommands(client.application.id), {
        body: buildAdminSlashCommands().map((command) => command.toJSON()),
      });
      console.log('[admin bot] Admin slash commands registered.');
    } catch (err) {
      console.error('[admin bot] Failed to register admin slash commands:', err?.message || err);
    }
  });
  client.on('error', (err) => console.error('[admin bot client error]', err?.message || err));
  client.on('interactionCreate', (interaction) => {
    Promise.resolve(onInteraction(interaction)).catch((err) => {
      console.error('[admin bot] interaction failed:', err?.message || err);
    });
  });

  return {
    client,
    start: () => client.login(token),
  };
}

module.exports = {
  createAdminBot,
  createAdminInteractionHandler,
  ADMIN_ONLY_TEXT,
};
