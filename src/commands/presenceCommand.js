const {
  isUserPresenceOptedOut,
  setUserPresenceOptOut,
} = require('../services/configService');

function formatPresenceStatus(isOptedOut) {
  if (isOptedOut) {
    return 'Your presence data tracking is currently **disabled (opted out)**. Your online status and activities are excluded from server dashboards.';
  }
  return 'Your presence data tracking is currently **enabled**. Your online status and activities may be displayed on real-time server dashboards.';
}

async function handlePresencePrefix({ message, args, config, prefix, safeReply, allowedMentionsSafe }) {
  const subcmd = String(args?.[0] || '').trim().toLowerCase();
  const userId = message?.author?.id;
  if (!userId) return;

  const mentions = typeof allowedMentionsSafe === 'function' ? allowedMentionsSafe() : { parse: [] };
  const reply = async (payload) => {
    if (typeof safeReply === 'function') {
      return safeReply(message, payload);
    }
    return message.reply(payload);
  };

  if (subcmd === 'dashboard') {
    await reply({ content: message.client.presenceDashboard.render(message.guild?.id), allowedMentions: mentions });
    return;
  }

  if (subcmd === 'optout' || subcmd === 'disable' || subcmd === 'off') {
    setUserPresenceOptOut(config, userId, true);
    message.client?.presenceDashboard?.forgetUser(userId);
    await reply({
      content: 'You have opted out of presence tracking. Your online status and activity will not be tracked or displayed on community dashboards.',
      allowedMentions: mentions,
    });
    return;
  }

  if (subcmd === 'enable' || subcmd === 'optin' || subcmd === 'on') {
    setUserPresenceOptOut(config, userId, false);
    await reply({
      content: 'You have enabled presence tracking. Your online status may be shown on real-time community dashboards.',
      allowedMentions: mentions,
    });
    return;
  }

  if (subcmd === 'status' || !subcmd) {
    const optedOut = isUserPresenceOptedOut(config, userId);
    await reply({
      content: `${formatPresenceStatus(optedOut)}\n*Commands: \`${prefix}presence optout\` | \`${prefix}presence optin\` | \`${prefix}presence status\`*`,
      allowedMentions: mentions,
    });
    return;
  }

  await reply({
    content: `Usage: \`${prefix}presence <optout|optin|status|dashboard>\``,
    allowedMentions: mentions,
  });
}

async function handlePresenceSlash(interaction, config, { replyInteraction } = {}) {
  const subcommand = interaction.options?.getSubcommand(false) || 'status';
  const userId = interaction.user?.id;
  if (!userId) return;

  const reply = async (payload) => {
    if (typeof replyInteraction === 'function') {
      return replyInteraction(interaction, payload);
    }
    if (interaction.deferred || interaction.replied) {
      return interaction.editReply(payload);
    }
    return interaction.reply(payload);
  };

  if (subcommand === 'dashboard') {
    await reply({ content: interaction.client.presenceDashboard.render(interaction.guildId), ephemeral: true });
    return;
  }

  if (subcommand === 'optout' || subcommand === 'disable') {
    setUserPresenceOptOut(config, userId, true);
    interaction.client?.presenceDashboard?.forgetUser(userId);
    await reply({
      content: 'You have opted out of presence tracking. Your online status and activity will not be tracked or displayed on community dashboards.',
      ephemeral: true,
    });
    return;
  }

  if (subcommand === 'enable' || subcommand === 'optin') {
    setUserPresenceOptOut(config, userId, false);
    await reply({
      content: 'You have enabled presence tracking. Your online status may be shown on real-time community dashboards.',
      ephemeral: true,
    });
    return;
  }

  const optedOut = isUserPresenceOptedOut(config, userId);
  await reply({
    content: formatPresenceStatus(optedOut),
    ephemeral: true,
  });
}

module.exports = {
  formatPresenceStatus,
  handlePresencePrefix,
  handlePresenceSlash,
};
