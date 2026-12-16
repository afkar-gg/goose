const crypto = require('node:crypto');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { stripMemorySaveInstruction } = require('../ai/skills/memorySkill');

const AI_SLASH_SESSION_TTL_MS = 30 * 60_000;
const AI_SLASH_MAX_SESSIONS = 500;
const AI_SLASH_MAX_HISTORY_MESSAGES = 16;
const AI_SLASH_PROMPT_MAX = 1500;
const AI_SLASH_REPLY_BUTTON_PREFIX = 'aislash_reply:';
const AI_SLASH_REPLY_MODAL_PREFIX = 'aislash_modal:';
const AI_SLASH_REPLY_INPUT_ID = 'aislash_prompt';
const AI_SLASH_FAILURE_TEXT = 'couldnt reach the ai rn, try again in a bit';
const AI_SLASH_EXPIRED_TEXT = 'this conversation expired, start a new one with `/ai`';
const AI_SLASH_RATE_LIMIT_TEXT = 'slow down a bit, try again in a minute';

function extractCompletionText(result) {
  if (typeof result === 'string') return result;
  return String(result?.text || result?.content || '');
}

function truncate(text, max) {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max - 3)}...` : value;
}

function quotePrompt(userLabel, prompt) {
  const firstLines = truncate(String(prompt || '').replace(/\s+/g, ' ').trim(), 200);
  return `> **${userLabel}:** ${firstLines}`;
}

function buildReplyRow(sessionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${AI_SLASH_REPLY_BUTTON_PREFIX}${sessionId}`)
      .setLabel('Reply')
      .setStyle(ButtonStyle.Primary),
  );
}

function buildReplyModal(sessionId) {
  return new ModalBuilder()
    .setCustomId(`${AI_SLASH_REPLY_MODAL_PREFIX}${sessionId}`)
    .setTitle('Reply to Goose')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId(AI_SLASH_REPLY_INPUT_ID)
          .setLabel('Your message')
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(AI_SLASH_PROMPT_MAX)
          .setRequired(true),
      ),
    );
}

function createAiSlashCommand({
  callAiInference,
  buildSystemPrompt = () => '',
  sanitizeOutput = (text) => text,
  checkRateLimit = () => true,
  routeFor = () => ({}),
  describeAttachments = async () => '',
  now = Date.now,
} = {}) {
  const sessions = new Map();

  function prune(at = now()) {
    for (const [id, session] of sessions) {
      if (at - session.updatedAt >= AI_SLASH_SESSION_TTL_MS) sessions.delete(id);
    }
  }

  function createSession(guildId) {
    prune();
    while (sessions.size >= AI_SLASH_MAX_SESSIONS) {
      sessions.delete(sessions.keys().next().value);
    }
    const id = crypto.randomBytes(8).toString('hex');
    const session = { id, guildId: guildId || null, history: [], updatedAt: now() };
    sessions.set(id, session);
    return session;
  }

  function getSession(id) {
    const session = sessions.get(id);
    if (!session) return null;
    if (now() - session.updatedAt >= AI_SLASH_SESSION_TTL_MS) {
      sessions.delete(id);
      return null;
    }
    return session;
  }

  function userLabelOf(user) {
    return user?.globalName || user?.username || 'user';
  }

  async function generate(session, interaction, prompt) {
    const userTurn = { role: 'user', content: `${userLabelOf(interaction.user)}: ${prompt}` };
    const messages = [
      { role: 'system', content: buildSystemPrompt() },
      ...session.history,
      userTurn,
    ];
    const wordCount = [...session.history, userTurn]
      .map((message) => message.content)
      .join(' ')
      .split(/\s+/)
      .filter(Boolean).length;
    const raw = await callAiInference({
      messages,
      temperature: 0.8,
      maxTokens: 700,
      guildId: session.guildId,
      skillContext: { interaction, channel: interaction.channel, author: interaction.user },
      ...routeFor(wordCount),
    });
    const text = truncate(stripMemorySaveInstruction(sanitizeOutput(extractCompletionText(raw).trim())), 1700);
    if (!text) throw new Error('empty ai response');

    session.history.push(userTurn, { role: 'assistant', content: text });
    if (session.history.length > AI_SLASH_MAX_HISTORY_MESSAGES) {
      session.history.splice(0, session.history.length - AI_SLASH_MAX_HISTORY_MESSAGES);
    }
    session.updatedAt = now();
    return text;
  }

  async function respond(interaction, session, { prompt, quote }) {
    try {
      const text = await generate(session, interaction, prompt);
      await interaction.editReply({
        content: `${quote}\n\n${text}`,
        components: [buildReplyRow(session.id)],
        allowedMentions: { parse: [] },
      });
    } catch (err) {
      console.error('[ai slash] generation failed:', err?.message || err);
      if (session.history.length === 0) sessions.delete(session.id);
      await interaction.editReply({ content: AI_SLASH_FAILURE_TEXT, components: [] }).catch(() => {});
    }
  }

  async function withAttachmentText(prompt, attachments) {
    if (attachments.length === 0) return prompt;
    const described = await describeAttachments(attachments).catch(() => '');
    return described ? `${prompt}\n\n${described}` : prompt;
  }

  async function handleSlash(interaction) {
    const prompt = String(interaction.options.getString('prompt', true) || '').trim().slice(0, AI_SLASH_PROMPT_MAX);
    const attachment = interaction.options.getAttachment?.('attachment', false) || null;
    if (!checkRateLimit(interaction.user?.id)) {
      await interaction.reply({ content: AI_SLASH_RATE_LIMIT_TEXT, flags: 64 }).catch(() => {});
      return;
    }
    await interaction.deferReply();
    const quoteText = attachment ? `${prompt} [${attachment.name || 'attachment'}]` : prompt;
    await respond(interaction, createSession(interaction.guildId), {
      prompt: await withAttachmentText(prompt, attachment ? [attachment] : []),
      quote: quotePrompt(userLabelOf(interaction.user), quoteText),
    });
  }

  async function handleAskMessage(interaction) {
    const target = interaction.targetMessage;
    const content = String(target?.content || '').trim();
    const attachments = target?.attachments?.values ? [...target.attachments.values()] : [];
    if (!content && attachments.length === 0) {
      await interaction.reply({ content: 'that message has nothing i can read', flags: 64 }).catch(() => {});
      return;
    }
    if (!checkRateLimit(interaction.user?.id)) {
      await interaction.reply({ content: AI_SLASH_RATE_LIMIT_TEXT, flags: 64 }).catch(() => {});
      return;
    }
    await interaction.deferReply();
    const authorLabel = userLabelOf(target?.author);
    const basePrompt = `respond to this message from ${authorLabel}:\n"${content.slice(0, AI_SLASH_PROMPT_MAX)}"`;
    await respond(interaction, createSession(interaction.guildId), {
      prompt: await withAttachmentText(basePrompt, attachments.slice(0, 3)),
      quote: quotePrompt(authorLabel, content || attachments.map((item) => `[${item.name}]`).join(' ')),
    });
  }

  async function handleComponent(interaction) {
    const customId = String(interaction.customId || '');

    if (interaction.isButton?.() && customId.startsWith(AI_SLASH_REPLY_BUTTON_PREFIX)) {
      const sessionId = customId.slice(AI_SLASH_REPLY_BUTTON_PREFIX.length);
      if (!getSession(sessionId)) {
        await interaction.reply({ content: AI_SLASH_EXPIRED_TEXT, flags: 64 }).catch(() => {});
        return true;
      }
      await interaction.showModal(buildReplyModal(sessionId));
      return true;
    }

    if (interaction.isModalSubmit?.() && customId.startsWith(AI_SLASH_REPLY_MODAL_PREFIX)) {
      const session = getSession(customId.slice(AI_SLASH_REPLY_MODAL_PREFIX.length));
      if (!session) {
        await interaction.reply({ content: AI_SLASH_EXPIRED_TEXT, flags: 64 }).catch(() => {});
        return true;
      }
      if (!checkRateLimit(interaction.user?.id)) {
        await interaction.reply({ content: AI_SLASH_RATE_LIMIT_TEXT, flags: 64 }).catch(() => {});
        return true;
      }
      const prompt = String(interaction.fields.getTextInputValue(AI_SLASH_REPLY_INPUT_ID) || '').trim().slice(0, AI_SLASH_PROMPT_MAX);
      await interaction.deferReply();
      await respond(interaction, session, { prompt, quote: quotePrompt(userLabelOf(interaction.user), prompt) });
      return true;
    }

    return false;
  }

  return {
    handleSlash,
    handleAskMessage,
    handleComponent,
    prune,
    sessionCount: () => sessions.size,
  };
}

module.exports = {
  createAiSlashCommand,
  AI_SLASH_REPLY_BUTTON_PREFIX,
  AI_SLASH_REPLY_MODAL_PREFIX,
  AI_SLASH_REPLY_INPUT_ID,
};
