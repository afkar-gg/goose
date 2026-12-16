const { stripEmojis } = require('./translateService');

const SUMMARIZE_COOLDOWN_MS = 60 * 60 * 1000;
const summarizeCooldownStore = new Map();

function pruneSummarizeCooldownStore(nowMs = Date.now()) {
  let prunedCount = 0;
  for (const [userId, ts] of summarizeCooldownStore.entries()) {
    const timestamp = Number(ts || 0);
    if (!Number.isFinite(timestamp) || timestamp <= 0 || nowMs - timestamp >= SUMMARIZE_COOLDOWN_MS) {
      summarizeCooldownStore.delete(userId);
      prunedCount += 1;
    }
  }
  return prunedCount;
}

function checkSummarizeCooldown(userId, isCreatorWhitelist = false) {
  if (!userId) return { allowed: true };
  if (isCreatorWhitelist) return { allowed: true };

  const key = String(userId);
  const lastUsed = summarizeCooldownStore.get(key) || 0;
  if (!lastUsed) return { allowed: true };

  const now = Date.now();
  const elapsed = now - lastUsed;

  if (elapsed < SUMMARIZE_COOLDOWN_MS) {
    const remainingMs = SUMMARIZE_COOLDOWN_MS - elapsed;
    return {
      allowed: false,
      remainingMs,
    };
  }

  summarizeCooldownStore.delete(key);
  return { allowed: true };
}

function markSummarizeCooldown(userId) {
  if (!userId) return;
  pruneSummarizeCooldownStore();
  summarizeCooldownStore.set(String(userId), Date.now());
}

function clearSummarizeCooldown(userId) {
  if (!userId) return;
  summarizeCooldownStore.delete(String(userId));
}

function buildSummarizePrompt(messageLines = []) {
  const systemPrompt = [
    'You are an expert conversation summarizer.',
    'Summarize the provided chat transcript into a clean, well-structured format with clear sections, concise bullet points, and key takeaways.',
    'Use clean markdown formatting with headers and bullet points.',
    'Do NOT include any emojis in your output (except the goose emoji 🪿 if appropriate, but avoid all other emojis).',
    'Focus on main topics discussed, decisions made, and important information.',
    'Keep your summary easy to read, coherent, and nicely structured with proper line breaks.'
  ].join('\n');

  const userPrompt = [
    'Here is the conversation transcript to summarize:',
    ...messageLines,
  ].join('\n');

  return { systemPrompt, userPrompt };
}

async function fetchChannelMessagesForSummary({ channel, limit = 200, afterMessageId = null }) {
  if (!channel || typeof channel.messages?.fetch !== 'function') {
    return [];
  }

  const maxMessages = Math.min(Math.max(Number(limit) || 50, 1), 200);

  let fetchedMessages = [];
  try {
    if (afterMessageId) {
      let targetMessage = null;
      try {
        targetMessage = await channel.messages.fetch(afterMessageId);
      } catch (err) {
      }

      const options = { limit: Math.min(maxMessages, 100), after: afterMessageId };
      const collection = await channel.messages.fetch(options);
      let batch = Array.from(collection.values()).reverse();

      if (targetMessage) {
        batch.unshift(targetMessage);
      }

      fetchedMessages = batch.slice(0, maxMessages);
    } else {
      const collection = await channel.messages.fetch({ limit: Math.min(maxMessages, 100) });
      fetchedMessages = Array.from(collection.values()).reverse();
    }
  } catch (err) {
    console.error('Failed to fetch messages for summary:', err);
  }

  return fetchedMessages;
}

function formatMessagesForSummary(messages = []) {
  return messages
    .filter((msg) => msg && (msg.content || msg.attachments?.size > 0))
    .map((msg) => {
      const authorName = msg.author?.displayName || msg.author?.username || 'Unknown';
      const text = String(msg.content || '').trim();
      const attachmentNotice = msg.attachments?.size ? ` [${msg.attachments.size} attachment(s)]` : '';
      return `${authorName}: ${text}${attachmentNotice}`;
    })
    .filter(Boolean);
}

async function executeSummarize({
  user,
  channel,
  config,
  hasCreatorWhitelistAccess,
  limit = 200,
  afterMessageId = null,
  callAiInference,
}) {
  const userId = user?.id;
  const isCreator = typeof hasCreatorWhitelistAccess === 'function' ? hasCreatorWhitelistAccess(config, userId) : false;

  const cooldownCheck = checkSummarizeCooldown(userId, isCreator);
  if (!cooldownCheck.allowed) {
    return {
      ok: false,
      onCooldown: true,
      remainingMs: cooldownCheck.remainingMs,
    };
  }

  const rawMessages = await fetchChannelMessagesForSummary({ channel, limit, afterMessageId });
  const formattedLines = formatMessagesForSummary(rawMessages);

  if (formattedLines.length === 0) {
    return {
      ok: false,
      error: 'No valid message content found in this channel to summarize.',
    };
  }

  const { systemPrompt, userPrompt } = buildSummarizePrompt(formattedLines);

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  const preferredProvider = String(config?.aiCircumstanceRouting?.summarizeProvider || 'groq').toLowerCase();
  const secondaryProvider = String(config?.aiCircumstanceRouting?.summarizeSecondaryProvider || '').toLowerCase();

  const rawSummary = await callAiInference({
    messages,
    preferredProvider,
    secondaryProvider,
    temperature: 0.4,
    maxTokens: 1000,
  });

  const cleanSummary = stripEmojis(rawSummary, { preserveGoose: true, preserveNewlines: true });

  let sentToDm = false;
  try {
    if (user && typeof user.send === 'function') {
      const channelName = channel.name ? `#${channel.name}` : 'Channel';
      const guildName = channel.guild?.name ? ` in **${channel.guild.name}**` : '';
      const dmHeader = `🪿 **Conversation Summary for ${channelName}**${guildName}\n*Analyzed ${formattedLines.length} message(s)*\n\n---\n\n`;
      const fullText = dmHeader + cleanSummary;

      if (fullText.length <= 1900) {
        await user.send(fullText);
      } else {
        const lines = fullText.split('\n');
        const chunks = [];
        let current = '';
        for (const line of lines) {
          const next = current ? `${current}\n${line}` : line;
          if (next.length > 1800 && current) {
            chunks.push(current);
            current = line;
          } else {
            current = next;
          }
        }
        if (current) chunks.push(current);
        for (const chunk of chunks) {
          await user.send(chunk);
        }
      }
      sentToDm = true;
    }
  } catch (err) {
    sentToDm = false;
  }

  if (sentToDm) {
    markSummarizeCooldown(userId);
  }

  return {
    ok: true,
    sentToDm,
    summaryText: cleanSummary,
    messageCount: formattedLines.length,
  };
}

module.exports = {
  SUMMARIZE_COOLDOWN_MS,
  summarizeCooldownStore,
  checkSummarizeCooldown,
  markSummarizeCooldown,
  clearSummarizeCooldown,
  pruneSummarizeCooldownStore,
  buildSummarizePrompt,
  fetchChannelMessagesForSummary,
  formatMessagesForSummary,
  executeSummarize,
};
