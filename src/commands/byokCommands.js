const { MessageFlags } = require('discord.js');
const {
  setGuildByokKey,
  removeGuildByokKey,
  getGuildByokKey,
} = require('../services/configService');

function validateApiKeyFormat(provider, key) {
  const p = String(provider || '').trim().toLowerCase();
  const k = String(key || '').trim();
  if (!k) return { ok: false, reason: 'API key cannot be empty.' };
  if (k.length < 12) return { ok: false, reason: 'API key is too short.' };

  if (p === 'groq' && !k.startsWith('gsk_')) {
    return { ok: false, reason: 'Groq API keys should start with `gsk_`.' };
  }
  if (p === 'huggingface' && !k.startsWith('hf_')) {
    return { ok: false, reason: 'HuggingFace API keys should start with `hf_`.' };
  }
  return { ok: true };
}

async function handleSetKeySlash(interaction) {
  const guildId = interaction.guildId;
  if (!guildId) {
    return interaction.reply({
      content: 'BYOK keys can only be set inside a server channel.',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (!require('../services/runtimeConfig').BYOK_ENCRYPTION_KEY) {
    return interaction.reply({
      content: 'Server keys are disabled until the operator configures encryption.',
      flags: MessageFlags.Ephemeral,
    });
  }

  const provider = interaction.options.getString('provider', true);
  const key = interaction.options.getString('key', true);

  const validation = validateApiKeyFormat(provider, key);
  if (!validation.ok) {
    return interaction.reply({
      content: validation.reason,
      flags: MessageFlags.Ephemeral,
    });
  }

  const success = setGuildByokKey(guildId, provider, key, interaction.client?.__config);
  if (!success) {
    return interaction.reply({
      content: 'Failed to save API key. Please check provider selection.',
      flags: MessageFlags.Ephemeral,
    });
  }

  const byok = getGuildByokKey(guildId);
  return interaction.reply({
    content: `Successfully set **${byok.provider.toUpperCase()}** custom key for this server! (Saved as \`${byok.maskedKey}\`)`,
    flags: MessageFlags.Ephemeral,
  });
}

async function handleRemoveKeySlash(interaction) {
  const guildId = interaction.guildId;
  if (!guildId) {
    return interaction.reply({
      content: 'BYOK keys can only be managed inside a server channel.',
      flags: MessageFlags.Ephemeral,
    });
  }

  const removed = removeGuildByokKey(guildId, interaction.client?.__config);
  if (!removed) {
    return interaction.reply({
      content: 'This server does not have a custom BYOK key configured.',
      flags: MessageFlags.Ephemeral,
    });
  }

  return interaction.reply({
    content: 'Custom BYOK key removed. This server will now use the bot\'s shared provider pool.',
    flags: MessageFlags.Ephemeral,
  });
}

async function handleKeyStatusSlash(interaction) {
  const guildId = interaction.guildId;
  if (!guildId) {
    return interaction.reply({
      content: 'BYOK status can only be checked inside a server channel.',
      flags: MessageFlags.Ephemeral,
    });
  }

  const byok = getGuildByokKey(guildId);
  if (!byok) {
    return interaction.reply({
      content: '**BYOK Status:** Using bot shared key pool.\n*Tip: Server members can set a server key with `/setkey` to keep the bot active.*',
      flags: MessageFlags.Ephemeral,
    });
  }

  const updatedAgo = byok.updatedAt ? `<t:${Math.floor(byok.updatedAt / 1000)}:R>` : 'recently';
  return interaction.reply({
    content: `**BYOK Status:** Active\n• **Provider:** \`${byok.provider.toUpperCase()}\`\n• **Key:** \`${byok.maskedKey}\`\n• **Updated:** ${updatedAgo}`,
    flags: MessageFlags.Ephemeral,
  });
}

module.exports = {
  validateApiKeyFormat,
  handleSetKeySlash,
  handleRemoveKeySlash,
  handleKeyStatusSlash,
};
