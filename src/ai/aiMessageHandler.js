const { detectAiTrigger, isDmChatTrigger } = require('./triggerDetector');

function hasPermissionFlag(permissions, flag) {
  if (!permissions || typeof permissions.has !== 'function' || flag === undefined || flag === null) return false;
  try {
    return !!permissions.has(flag);
  } catch {
    return false;
  }
}

function canSendTextInChannel(message, {
  client,
  PermissionsBitField,
} = {}) {
  if (!message?.guild) return true;
  const channel = message.channel;
  if (!channel || typeof channel.permissionsFor !== 'function') return false;

  const flags = PermissionsBitField?.Flags || {};
  const viewFlag = flags.ViewChannel || 'ViewChannel';
  const sendFlag = flags.SendMessages || 'SendMessages';
  const sendThreadsFlag = flags.SendMessagesInThreads || 'SendMessagesInThreads';
  const me = message.guild?.members?.me || client?.user || client?.user?.id || null;
  if (!me) return false;

  const permissions = channel.permissionsFor(me);
  if (!permissions) return false;
  if (!hasPermissionFlag(permissions, viewFlag)) return false;

  const isThread = !!(
    channel.isThread?.() ||
    String(channel.type || '').toLowerCase().includes('thread')
  );
  if (isThread) {
    return hasPermissionFlag(permissions, sendThreadsFlag) || hasPermissionFlag(permissions, sendFlag);
  }
  return hasPermissionFlag(permissions, sendFlag);
}

async function handleAiMessageTriggers({
  message,
  prefix,
  isGuildMessage,
  guildCfg,
  config,
  client,
  runAiChat,
  replyTargetTracker,
  fetchReferenceMessage,
  detectDangerousMentions,
  hasMediaAttachment,
  getRandomTriggerProbabilityForGuild,
  getLowNoiseThresholdForGuild,
  isLikelyModerationCommandText,
  isUserAiBlacklisted,
  aiRateLimitBuckets,
  addToUserBucket,
  safeReply,
  allowedMentionsSafe,
  hasModPermission,
  AI_RATE_LIMIT_PER_MINUTE,
  AI_RATE_LIMIT_PING_ONLY_PER_MINUTE,
  notifyAiRateLimitHalfway,
  allowBotAuthorReplyToBot = false,
  PermissionsBitField,
}) {
  if (isGuildMessage) {
    const randomProbability = isLikelyModerationCommandText(message.content)
      ? 0
      : getRandomTriggerProbabilityForGuild(guildCfg);
    const trigger = await detectAiTrigger({
      message,
      clientUserId: client.user?.id,
      tracker: replyTargetTracker,
      fetchReferenceMessage,
      detectDangerousMentions,
      hasMediaAttachment,
      randomProbability,
    });

    if (trigger.shouldTrigger) {
      if (message.author?.bot && (!allowBotAuthorReplyToBot || !trigger.isReplyToBot)) {
        return { stopProcessing: true };
      }

      if (isUserAiBlacklisted(config, guildCfg, message.author.id)) {
        return { stopProcessing: true };
      }

      const lowNoiseThreshold = getLowNoiseThresholdForGuild ? getLowNoiseThresholdForGuild(guildCfg) : 0;
      const activeUsersCount = (() => {
        const collectionSize = Number(message.channel?.members?.size ?? 0);
        if (Number.isFinite(collectionSize) && collectionSize > 0) return collectionSize;
        const fallback = Number(message.channel?.memberCount ?? message.guild?.memberCount ?? 0);
        return Number.isFinite(fallback) ? fallback : 0;
      })();
      const isBusyChannel = Number(lowNoiseThreshold || 0) > 0 && activeUsersCount >= Number(lowNoiseThreshold || 0);
      const shouldRespectLowNoise = trigger.isRandomTrigger && isBusyChannel;
      if (shouldRespectLowNoise) {
        return { stopProcessing: true };
      }

      if (!canSendTextInChannel(message, { client, PermissionsBitField })) {
        return { stopProcessing: true };
      }

      const nowMs = Date.now();
      const botMentionA = client.user ? `<@${client.user.id}>` : '';
      const botMentionB = client.user ? `<@!${client.user.id}>` : '';
      const withoutMention = String(message.content || '')
        .replaceAll(botMentionA, '')
        .replaceAll(botMentionB, '')
        .trim();
      const pingOnly = trigger.isMention && !trigger.isReplyToBot && !withoutMention;
      const limit = pingOnly ? AI_RATE_LIMIT_PING_ONLY_PER_MINUTE : AI_RATE_LIMIT_PER_MINUTE;
      const rl = addToUserBucket(aiRateLimitBuckets, message.author.id, nowMs, { limit, windowMs: 60_000 });
      if (rl.halfwayReached && typeof notifyAiRateLimitHalfway === 'function') {
        try {
          Promise.resolve(notifyAiRateLimitHalfway({ message, count: rl.count, limit })).catch(() => {});
        } catch {}
      }
      if (!rl.ok) {
        await safeReply(message, {
          content: `slow down u got rate limited`,
          allowedMentions: allowedMentionsSafe(),
        });
        return { stopProcessing: true };
      }

      const repliedMessage = trigger.repliedMessage || null;
      const repliedMember = repliedMessage?.member || null;
      const repliedDisplayName = repliedMember?.displayName || repliedMessage?.author?.globalName || repliedMessage?.author?.username;

      const repliedIsMod = !!(
        repliedMember && hasModPermission(repliedMember)
      );

      const context = repliedMessage
        ? {
            repliedToMessageId: repliedMessage.id,
            repliedText: repliedMessage.content,
            repliedAuthorId: repliedMessage.author?.id,
            repliedAuthorTag: repliedMessage.author?.tag,
            repliedAuthorDisplayName: repliedDisplayName,
            repliedAuthorIsMod: repliedIsMod,
            repliedAuthorIsBot: !!repliedMessage.author?.bot,
            repliedMember,
          }
        : trigger.replyToMessageId
          ? { repliedToMessageId: trigger.replyToMessageId }
          : {};

      context.isRandomTrigger = trigger.isRandomTrigger;
      context.triggerReason = trigger.reason;
      context.replySource = trigger.replySource || null;
      context.rateLimitSkip = true;

      runAiChat(message, context).catch(() => {});
    }
  }

  if (isDmChatTrigger({ message, prefix })) {
    const dmContext = {
      isRandomTrigger: true,
      triggerReason: 'random',
      replySource: null,
    };

    const repliedMessage = await fetchReferenceMessage(message).catch(() => null);
    if (repliedMessage) {
      dmContext.isRandomTrigger = false;
      dmContext.triggerReason = 'reply';
      dmContext.repliedToMessageId = repliedMessage.id;
      dmContext.repliedText = repliedMessage.content;
      dmContext.repliedAuthorId = repliedMessage.author?.id;
      dmContext.repliedAuthorTag = repliedMessage.author?.tag;
      dmContext.repliedAuthorDisplayName =
        repliedMessage.author?.globalName || repliedMessage.author?.username;
      dmContext.repliedAuthorIsMod = false;
      dmContext.repliedAuthorIsBot = !!repliedMessage.author?.bot;
    }

    runAiChat(message, dmContext).catch(() => {});
    return { stopProcessing: true };
  }

  return { stopProcessing: false };
}

module.exports = {
  handleAiMessageTriggers,
  canSendTextInChannel,
};
