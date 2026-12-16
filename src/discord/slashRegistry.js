const {
  REST,
  Routes,
  SlashCommandBuilder,
  ContextMenuCommandBuilder,
  ApplicationCommandType,
  InteractionContextType,
  ApplicationIntegrationType,
} = require("discord.js");
const { MAX_AI_RANDOM_TRIGGER_PERCENT } = require("../services/configService");
const { buildAdminSlashCommands } = require("../commands/adminCommands");

function makeServerless(command) {
  return command
    .setIntegrationTypes([ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall])
    .setContexts([InteractionContextType.Guild, InteractionContextType.BotDM, InteractionContextType.PrivateChannel]);
}

function buildSlashCommands({ includeAdminCommands = false } = {}) {
  const aiCommand = makeServerless(new SlashCommandBuilder()
    .setName("ai")
    .setDescription("Ask Goose anything.")
    .addStringOption((opt) =>
      opt
        .setName("prompt")
        .setDescription("Your message.")
        .setMaxLength(1500)
        .setRequired(true),
    )
    .addAttachmentOption((opt) =>
      opt
        .setName("attachment")
        .setDescription("Optional image or text file for Goose to look at.")
        .setRequired(false),
    ));
  const searchCommand = makeServerless(new SlashCommandBuilder()
    .setName("search")
    .setDescription("Search the web and get a short answer with sources.")
    .addStringOption((opt) =>
      opt
        .setName("query")
        .setDescription("What to search for.")
        .setMaxLength(300)
        .setRequired(true),
    ));
  const pingCommand = makeServerless(new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Shows the bot latency."));
  const helpCommand = makeServerless(new SlashCommandBuilder()
    .setName("help")
    .setDescription("Shows the bot command list."));
  const guideCommand = new SlashCommandBuilder()
    .setName("guide")
    .setDMPermission(false)
    .setDescription("Walkthrough for setting up Goose on a new server.");
  const versionCommand = makeServerless(new SlashCommandBuilder()
    .setName("version")
    .setDescription("Shows the current bot version."));
  const honeypotCommand = new SlashCommandBuilder()
    .setName("honeypot")
    .setDescription(
      "Set a honeypot trap on a channel (softban or mute users who post).",
    )
    .setDMPermission(false)
    .addStringOption((opt) =>
      opt
        .setName("action")
        .setDescription("Set, list, or remove the honeypot.")
        .addChoices(
          { name: "Set", value: "set" },
          { name: "List", value: "list" },
          { name: "Remove", value: "remove" },
        )
        .setRequired(true),
    )
    .addStringOption((opt) =>
      opt
        .setName("mode")
        .setDescription("Honeypot mode (required when action is set).")
        .addChoices(
          { name: "Softban", value: "softban" },
          { name: "Mute", value: "mute" },
        )
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName("mute_duration")
        .setDescription("Mute duration, e.g. 10m, 1h, 3d (required when mode is mute).")
        .setRequired(false),
    )
    .addChannelOption((opt) =>
      opt
        .setName("channel")
        .setDescription("Target channel (defaults to current).")
        .setRequired(false),
    );
  const setPrefixCommand = new SlashCommandBuilder()
    .setName("setprefix")
    .setDMPermission(false)
    .setDescription("Changes the bot prefix for this server.")
    .addStringOption((opt) =>
      opt
        .setName("prefix")
        .setDescription("New prefix, e.g. s.")
        .setRequired(true),
    );
  const knowledgeCommand = new SlashCommandBuilder()
    .setName("knowledge")
    .setDMPermission(false)
    .setDescription("Manage server knowledge used by AI replies (admin only).")
    .addStringOption((opt) =>
      opt
        .setName("action")
        .setDescription("add/remove/list/help/clear")
        .setRequired(true)
        .addChoices(
          { name: "Add", value: "add" },
          { name: "Remove", value: "remove" },
          { name: "List", value: "list" },
          { name: "Help", value: "help" },
          { name: "Clear", value: "clear" },
        ),
    )
    .addStringOption((opt) =>
      opt
        .setName("text")
        .setDescription("Text to add (you can include multiple lines)")
        .setRequired(false),
    )
    .addIntegerOption((opt) =>
      opt
        .setName("index")
        .setDescription("Line number to remove (for remove action)")
        .setMinValue(1)
        .setRequired(false),
    );
  const autoRespondCommand = new SlashCommandBuilder()
    .setName("autorespond")
    .setDMPermission(false)
    .setDescription(
      "Configure server autorespond includes-match trigger + ignore list (mods only).",
    )
    .addStringOption((opt) =>
      opt
        .setName("action")
        .setDescription("add/remove/set/off/show/ignore/unignore/ignored/help")
        .setRequired(true)
        .addChoices(
          { name: "Add", value: "add" },
          { name: "Remove", value: "remove" },
          { name: "Set", value: "set" },
          { name: "Off", value: "off" },
          { name: "Show", value: "show" },
          { name: "Ignore Target", value: "ignore" },
          { name: "Unignore Target", value: "unignore" },
          { name: "Ignored List", value: "ignored" },
          { name: "Help", value: "help" },
        ),
    )
    .addStringOption((opt) =>
      opt
        .setName("text")
        .setDescription("Match text for add/set, or exact text for remove")
        .setRequired(false),
    )
    .addIntegerOption((opt) =>
      opt
        .setName("index")
        .setDescription("Trigger number to remove")
        .setMinValue(1)
        .setRequired(false),
    )
    .addUserOption((opt) =>
      opt
        .setName("user")
        .setDescription("Target user for ignore/unignore action")
        .setRequired(false),
    )
    .addRoleOption((opt) =>
      opt
        .setName("role")
        .setDescription("Target role for ignore/unignore action")
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName("userid")
        .setDescription("Target user ID for ignore/unignore action")
        .setRequired(false),
    )
    .addStringOption((opt) =>
      opt
        .setName("roleid")
        .setDescription("Target role ID for ignore/unignore action")
        .setRequired(false),
    );
  const setRandomTriggerCommand = new SlashCommandBuilder()
    .setName("setrandomtrigger")
    .setDMPermission(false)
    .setDescription(
      "Set/view random AI trigger chance for this server (mods only).",
    )
    .addNumberOption((opt) =>
      opt
        .setName("percent")
        .setDescription(
          `Trigger chance in %, 0-${MAX_AI_RANDOM_TRIGGER_PERCENT} (omit for status)`,
        )
        .setMinValue(0)
        .setMaxValue(MAX_AI_RANDOM_TRIGGER_PERCENT)
        .setRequired(false),
    );
  const setLowNoiseCommand = new SlashCommandBuilder()
    .setName("setlownoise")
    .setDMPermission(false)
    .setDescription(
      "Set the busy-channel threshold before random AI replies shut off (mods only).",
    )
    .addIntegerOption((opt) =>
      opt
        .setName("threshold")
        .setDescription("How many active users in a busy channel before random replies stop. 0 disables this guard.")
        .setMinValue(0)
        .setMaxValue(25)
        .setRequired(false),
    );
  const webSearchCommand = new SlashCommandBuilder()
    .setName("websearch")
    .setDMPermission(false)
    .setDescription("Enable or disable automatic web searching for this server (admin only).")
    .addStringOption((opt) =>
      opt
        .setName("action")
        .setDescription("Enable, disable, or check the current setting.")
        .setRequired(true)
        .addChoices(
          { name: "Enable", value: "enable" },
          { name: "Disable", value: "disable" },
          { name: "Status", value: "status" },
        ),
    );
  const weaoCommand = new SlashCommandBuilder()
    .setName("weao")
    .setDMPermission(false)
    .setDescription("Toggle the WEAO API for this server.")
    .addStringOption((opt) =>
      opt
        .setName("action")
        .setDescription("Turn WEAO on, off, or check status.")
        .setRequired(true)
        .addChoices(
          { name: "On", value: "on" },
          { name: "Off", value: "off" },
          { name: "Status", value: "status" },
          { name: "Toggle", value: "toggle" },
        ),
    );
  const disableCommand = new SlashCommandBuilder()
    .setName("disable")
    .setDMPermission(false)
    .setDescription("Disable or re-enable a command for this server.")
    .addStringOption((opt) =>
      opt
        .setName("command")
        .setDescription("Command name to toggle or list all disabled commands.")
        .setRequired(true),
    );
  const maintenanceCommand = new SlashCommandBuilder()
    .setName("maintenance")
    .setDMPermission(false)
    .setDescription("Set a maintenance message for this server or turn it off.")
    .addStringOption((opt) =>
      opt
        .setName("action")
        .setDescription("status, on, or off")
        .setRequired(true)
        .addChoices(
          { name: "Status", value: "status" },
          { name: "On", value: "on" },
          { name: "Off", value: "off" },
        ),
    )
    .addStringOption((opt) =>
      opt
        .setName("message")
        .setDescription("Maintenance message shown when the bot is in maintenance mode.")
        .setRequired(false),
    );
  const setLogChannelCommand = new SlashCommandBuilder()
    .setName("setlogchannel")
    .setDescription("Set log channel for mod actions (mods only).")
    .setDMPermission(false);
  const sayCommand = new SlashCommandBuilder()
    .setName("say")
    .setDMPermission(false)
    .setDescription("Make the bot send a message (mods only).")
    .addStringOption((opt) =>
      opt.setName("text").setDescription("Text to send").setRequired(true),
    )
    .addStringOption((opt) =>
      opt
        .setName("reply_to")
        .setDescription("Message ID to reply to (optional)")
        .setRequired(false),
    );
  const statsCommand = makeServerless(new SlashCommandBuilder()
    .setName("stats")
    .setDescription("Shows bot stats: CPU, RAM, latency, uptime, and more."));

  const setkeyCommand = new SlashCommandBuilder()
    .setName("setkey")
    .setDMPermission(false)
    .setDescription("Set a custom BYOK API key for this server (ephemeral & secure).")
    .addStringOption((opt) =>
      opt
        .setName("provider")
        .setDescription("AI Provider")
        .setRequired(true)
        .addChoices(
          { name: "Groq", value: "groq" },
          { name: "HuggingFace", value: "huggingface" },
          { name: "Google Gemini", value: "gemini" },
        ),
    )
    .addStringOption((opt) =>
      opt
        .setName("key")
        .setDescription("Your API key")
        .setRequired(true),
    );

  const removekeyCommand = new SlashCommandBuilder()
    .setName("removekey")
    .setDMPermission(false)
    .setDescription("Remove this server's custom BYOK API key.");

  const keystatusCommand = new SlashCommandBuilder()
    .setName("keystatus")
    .setDMPermission(false)
    .setDescription("Check this server's current BYOK API key status.");

  const translateCommand = makeServerless(new SlashCommandBuilder()
    .setName("translate")
    .setDescription("Translate text into another language using AI slang adaptation (no emojis).")
    .addStringOption((opt) =>
      opt
        .setName("target_language")
        .setDescription("Target language, e.g. English, Indonesian, Spanish, Japanese.")
        .setRequired(true),
    )
    .addStringOption((opt) =>
      opt
        .setName("text")
        .setDescription("The text to translate.")
        .setRequired(true),
    )
    .addBooleanOption((opt) =>
      opt
        .setName("notes")
        .setDescription("Also explain any slang or idioms found in the text.")
        .setRequired(false),
    ));

  // Right-click a message -> Apps -> "Translate-Message".
  // Context menu commands cannot take options, so the target language is
  // picked from the clicking user's Discord language (falls back to English).
  // Command names may not contain spaces, otherwise Discord rejects the whole
  // bulk registration and no new command ever reaches the server.
  const askGooseContextCommand = makeServerless(new ContextMenuCommandBuilder()
    .setName("Ask-Goose")
    .setType(ApplicationCommandType.Message));
  const translateMessageContextCommand = new ContextMenuCommandBuilder()
    .setName("Translate-Message")
    .setType(ApplicationCommandType.Message)
    .setIntegrationTypes([ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall])
    .setContexts([InteractionContextType.Guild, InteractionContextType.BotDM, InteractionContextType.PrivateChannel]);

  const summarizeCommand = new SlashCommandBuilder()
    .setName("summarize")
    .setDMPermission(false)
    .setDescription("Summarizes recent channel messages and sends the summary to your DMs.")
    .addIntegerOption((opt) =>
      opt
        .setName("limit")
        .setDescription("Number of messages to summarize (up to 200).")
        .setMinValue(1)
        .setMaxValue(200)
        .setRequired(false),
    );

  const aiUsageCommand = new SlashCommandBuilder()
    .setName("ai-usage")
    .setDMPermission(false)
    .setDescription("Check this server's AI usage and when it resets (admin only).");

  const presenceCommand = new SlashCommandBuilder()
    .setName("presence")
    .setDescription("Manage your presence tracking preferences for community dashboards.")
    .addSubcommand((sub) =>
      sub
        .setName("optin")
        .setDescription("Include your activity in live presence counts.")
    )
    .addSubcommand((sub) =>
      sub
        .setName("dashboard")
        .setDescription("Show aggregate presence and activity counts for recent updates.")
    )
    .addSubcommand((sub) =>
      sub
        .setName("optout")
        .setDescription("Opt out of presence tracking on community dashboards.")
    )
    .addSubcommand((sub) =>
      sub
        .setName("enable")
        .setDescription("Opt back in to presence tracking on community dashboards.")
    )
    .addSubcommand((sub) =>
      sub
        .setName("status")
        .setDescription("Check your current presence tracking preference.")
    );

  return [
    aiCommand,
    searchCommand,
    askGooseContextCommand,
    versionCommand,
    pingCommand,
    helpCommand,
    guideCommand,
    honeypotCommand,
    setPrefixCommand,
    knowledgeCommand,
    autoRespondCommand,
    setRandomTriggerCommand,
    setLowNoiseCommand,
    webSearchCommand,
    weaoCommand,
    disableCommand,
    maintenanceCommand,
    setLogChannelCommand,
    sayCommand,
    statsCommand,
    setkeyCommand,
    removekeyCommand,
    keystatusCommand,
    translateCommand,
    translateMessageContextCommand,
    summarizeCommand,
    aiUsageCommand,
    presenceCommand,
    ...(includeAdminCommands ? buildAdminSlashCommands() : []),
  ];
}


async function registerSlashCommands({ token, client, commands }) {
  const rest = new REST({ version: "10" }).setToken(token);
  if (!client.application?.id) {
    throw new Error(
      "client.application.id is missing; cannot register slash commands.",
    );
  }

  const list =
    Array.isArray(commands) && commands.length > 0
      ? commands
      : buildSlashCommands();

  await rest.put(Routes.applicationCommands(client.application.id), {
    body: list.map((command) => command.toJSON()),
  });
}

// Global commands can take up to an hour to reach a brand new guild, so a fresh
// server looks like it has no commands. Registering into the guild itself makes
// them show up right away.
async function registerGuildSlashCommands({ token, client, guildId, commands }) {
  const rest = new REST({ version: "10" }).setToken(token);
  if (!client.application?.id || !guildId) return false;

  const list =
    Array.isArray(commands) && commands.length > 0
      ? commands
      : buildSlashCommands();

  const body = list.map((command) => {
    const { integration_types: _types, contexts: _contexts, ...json } = command.toJSON();
    return json;
  });
  await rest.put(
    Routes.applicationGuildCommands(client.application.id, guildId),
    { body },
  );
  return true;
}

module.exports = {
  buildSlashCommands,
  registerSlashCommands,
  registerGuildSlashCommands,
};
