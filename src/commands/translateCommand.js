const { EmbedBuilder } = require('discord.js');
const { executeTranslation, stripEmojis } = require('../services/translateService');
const { toEmbedFieldValue } = require('../utils/discord');

/**
 * Handles the prefix `s.translate` / `s.tr` command and adapts slash command payloads.
 * Supports direct text arguments as well as translating referenced/replied messages.
 *
 * @param {object} params
 * @param {object} params.message - Discord Message object (or adapted slash interaction message).
 * @param {string[]} [params.args=[]] - Command arguments.
 * @param {string} [params.prefix='s.'] - Server command prefix.
 * @param {Function} params.callAiInference - AI inference runner function.
 * @param {Function} params.replyCommand - Function to send reply payload to the channel/interaction.
 * @returns {Promise<void>}
 */
async function handleTranslateCommand({
  message,
  args = [],
  prefix = 's.',
  config,
  includeNotes: includeNotesOption = null,
  callAiInference,
  replyCommand,
}) {
  let sourceText = '';
  let targetLanguage = 'English';
  let includeNotes = false;

  const filteredArgs = [];
  for (const arg of args) {
    if (arg === '--notes' || arg === '-n') {
      includeNotes = true;
      continue;
    }
    filteredArgs.push(arg);
  }
  args = filteredArgs;

  const isReply = Boolean(message.reference && message.reference.messageId);

  if (isReply) {
    try {
      const refMsg = message.referencedMessage || await message.channel.messages.fetch(message.reference.messageId);
      sourceText = String(refMsg?.content || '').trim();

      if (!sourceText && refMsg?.attachments?.size > 0) {
        const firstAttachment = refMsg.attachments.first();
        sourceText = firstAttachment.name || 'Attachment content';
      }

      const requestedLang = args.join(' ').trim();
      if (requestedLang) {
        targetLanguage = requestedLang;
      }
    } catch (err) {
      console.error('Failed to fetch referenced message for translate:', err);
    }
  } else {
    if (args.length >= 2) {
      targetLanguage = args[0].trim();
      sourceText = args.slice(1).join(' ').trim();
    } else if (args.length === 1) {
      targetLanguage = 'English';
      sourceText = args[0].trim();
    }
  }

  const langName = String(targetLanguage || 'English').trim();
  targetLanguage = langName ? langName[0].toUpperCase() + langName.slice(1) : 'English';

  if (typeof includeNotesOption === 'boolean') includeNotes = includeNotesOption;

  if (!sourceText) {
    const usageEmbed = new EmbedBuilder()
      .setTitle('AI Translate Usage')
      .setDescription([
        `Use \`${prefix}translate <target language> <text>\` or \`${prefix}tr <target language> <text>\`.`,
        'Or reply to any message with:',
        `- \`${prefix}translate <target language>\` (e.g. \`${prefix}translate Indonesian\`)`,
        `- \`${prefix}translate\` (defaults to English)`,
        `- Add \`--notes\` to get slang and nuance explanations`
      ].join('\n'))
      .setColor(0x5865F2);

    await replyCommand(message, { embeds: [usageEmbed] });
    return;
  }

  if (typeof message.react === 'function') {
    await message.react('⏳').catch(() => {});
  }

  try {
    const routing = config?.aiCircumstanceRouting || message?.client?.__config?.aiCircumstanceRouting;
    const preferredProvider = String(routing?.translateProvider || 'groq').toLowerCase();
    const secondaryProvider = String(routing?.translateSecondaryProvider || '').toLowerCase();

    const result = await executeTranslation({
      text: sourceText,
      targetLanguage,
      callAiInference,
      preferredProvider,
      secondaryProvider,
      includeNotes,
      guildId: message?.guild?.id || message?.guildId || null,
    });

    if (!result.ok && result.error) {
      await replyCommand(message, `Failed to translate text: ${result.error}`);
      return;
    }

    const embed = new EmbedBuilder()
      .setTitle(`AI Translation [${result.sourceLanguage} -> ${result.targetLanguage}]`)
      .setColor(0x5865F2)
      .addFields(
        {
          name: 'Original Text',
          value: toEmbedFieldValue(stripEmojis(sourceText, { preserveNewlines: true }), '(empty)'),
          inline: false,
        },
        {
          name: 'Translation',
          value: toEmbedFieldValue(stripEmojis(result.translatedText, { preserveNewlines: true }), '(empty)'),
          inline: false,
        }
      );

    if (result.slangNotes) {
      embed.addFields({
        name: 'Slang & Nuance Notes',
        value: toEmbedFieldValue(result.slangNotes, '(none)'),
        inline: false,
      });
    }

    await replyCommand(message, { embeds: [embed] });
  } finally {
    if (typeof message.reactions?.resolve === 'function') {
      try {
        const r = message.reactions.resolve('⏳') || message.reactions.cache?.get('⏳');
        const botId = message.client?.user?.id;
        if (r && botId) await r.users.remove(botId).catch(() => {});
      } catch {}
    }
  }
}

module.exports = {
  handleTranslateCommand,
};
