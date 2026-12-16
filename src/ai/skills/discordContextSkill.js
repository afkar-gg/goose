const { BaseSkill } = require('./baseSkill');

class DiscordContextSkill extends BaseSkill {
  constructor() {
    super({
      name: 'discord_inspect',
      description: 'Inspect Discord server details: channel info, member roles/profile, or recent messages in the channel.',
      parameters: {
        type: 'object',
        properties: {
          target: {
            type: 'string',
            enum: ['channel', 'member', 'messages'],
            description: "What to inspect: 'channel' for channel details/topic, 'member' for user roles and profile, or 'messages' for recent channel conversation history.",
          },
          channel_id: {
            type: 'string',
            description: 'Optional channel ID. Defaults to current channel if omitted.',
          },
          user_id: {
            type: 'string',
            description: "Optional user ID or mention when inspecting 'member'. Defaults to current author.",
          },
          limit: {
            type: 'integer',
            description: "Number of recent messages to retrieve (1 to 10, default 5) when target is 'messages'.",
            minimum: 1,
            maximum: 10,
          },
        },
        required: ['target'],
      },
    });
  }

  async execute(args = {}, context = {}) {
    const { target, channel_id, user_id, limit = 5 } = args;
    const { guild, channel: currentChannel, member: callerMember } = context;

    if (!guild && target !== 'channel') {
      return 'Inspection is only available inside Discord servers (guilds).';
    }

    let targetChannel = currentChannel;
    if (channel_id && guild?.channels?.cache) {
      const cleanId = String(channel_id).replace(/[<#>]/g, '').trim();
      const found = guild.channels.cache.get(cleanId);
      if (found) targetChannel = found;
    }

    if (target === 'channel') {
      if (!targetChannel) return 'Channel not found.';
      return {
        id: targetChannel.id,
        name: targetChannel.name || 'DM/Unknown',
        type: targetChannel.type,
        topic: targetChannel.topic || 'None',
        nsfw: !!targetChannel.nsfw,
        rateLimitPerUser: targetChannel.rateLimitPerUser ? `${targetChannel.rateLimitPerUser}s` : 'None',
        category: targetChannel.parent?.name || 'None',
      };
    }

    if (target === 'member') {
      let targetMember = callerMember;
      if (user_id && guild?.members) {
        const cleanUserId = String(user_id).replace(/[<@!>]/g, '').trim();
        try {
          targetMember = await guild.members.fetch(cleanUserId).catch(() => null);
        } catch {
          targetMember = null;
        }
      }

      if (!targetMember) return 'Member not found in this server.';

      const roles = targetMember.roles?.cache
        ? Array.from(targetMember.roles.cache.values())
            .filter((r) => r.name !== '@everyone')
            .map((r) => r.name)
            .slice(0, 15)
        : [];

      return {
        id: targetMember.id,
        tag: targetMember.user?.tag || targetMember.user?.username || 'Unknown',
        displayName: targetMember.displayName || targetMember.user?.username || 'Unknown',
        isBot: !!targetMember.user?.bot,
        joinedServerAt: targetMember.joinedAt ? targetMember.joinedAt.toISOString() : 'Unknown',
        accountCreatedAt: targetMember.user?.createdAt ? targetMember.user.createdAt.toISOString() : 'Unknown',
        roles: roles.length > 0 ? roles : ['None'],
        isOwner: guild.ownerId === targetMember.id,
      };
    }

    if (target === 'messages') {
      if (!targetChannel || typeof targetChannel.messages?.fetch !== 'function') {
        return 'Cannot fetch messages from this channel.';
      }

      if (callerMember && typeof targetChannel.permissionsFor === 'function') {
        try {
          const callerPerms = targetChannel.permissionsFor(callerMember);
          if (callerPerms && (!callerPerms.has('ViewChannel') || !callerPerms.has('ReadMessageHistory'))) {
            return 'Permission denied: You do not have permission to view message history in that channel.';
          }
        } catch {
          // Ignore permission inspection failures
        }
      }

      const clampedLimit = Math.max(1, Math.min(10, Number(limit) || 5));
      try {
        const fetched = await targetChannel.messages.fetch({ limit: clampedLimit });
        const messages = Array.from(fetched.values())
          .reverse()
          .map((m) => {
            const author = m.author?.username || 'Unknown';
            const cleanContent = (m.cleanContent || m.content || '').replace(/[\r\n]+/g, ' ').slice(0, 200);
            return `[${author}]: ${cleanContent || (m.attachments?.size ? '<attachment>' : '<empty>')}`;
          });

        return {
          channel: targetChannel.name,
          messageCount: messages.length,
          messages,
        };
      } catch (err) {
        return `Failed to fetch messages: ${err.message || err}`;
      }
    }

    return `Unknown inspection target "${target}". Allowed targets: 'channel', 'member', 'messages'.`;
  }
}

module.exports = {
  DiscordContextSkill,
};
