const fs = require('fs');
const path = require('path');
const JOIN_NOTICE_COLOR = 0x5865f2;
const WELCOMED_FILE = path.join(require('../services/dataDir'), 'welcomedGuilds.json');

function readWelcomedGuilds() {
  try {
    const raw = fs.readFileSync(WELCOMED_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.guildIds) ? parsed.guildIds.map(String) : [];
  } catch {
    return [];
  }
}

function hasBeenWelcomed(guildId) {
  if (!guildId) return false;
  return readWelcomedGuilds().includes(String(guildId));
}

// Discord replays guildCreate for every guild on startup, so without this the
// welcome embed would repost on every restart.
function markWelcomed(guildId, joined = true) {
  if (!guildId) return;
  const id = String(guildId);
  const guildIds = readWelcomedGuilds();
  if (guildIds.includes(id) === joined) return;
  if (joined) guildIds.push(id);
  else guildIds.splice(guildIds.indexOf(id), 1);
  try {
    fs.mkdirSync(path.dirname(WELCOMED_FILE), { recursive: true });
    fs.writeFileSync(WELCOMED_FILE, JSON.stringify({ guildIds }, null, 2), 'utf8');
  } catch {
    return;
  }
}

function buildGuildJoinNoticeEmbed(guild) {
  const serverName = guild?.name || 'your server';
  const memberCount = Number.isFinite(guild?.memberCount) ? guild.memberCount : null;
  const memberLine = memberCount && memberCount > 0 ? ` This server has **${memberCount}** members.` : '';

  return {
    color: JOIN_NOTICE_COLOR,
    title: 'hi bestie, its your goose',
    description: [
      `I just landed in **${serverName}**.${memberLine}`,
      '',
      'Want me to work properly in your server?',
      'Anyone with manage server permissions can run `/guide` in this server, it walks through every setting worth touching so I stop being loud and start being useful.',
    ].join('\n'),
    fields: [
      {
        name: 'Start here',
        value: [
          '`/guide` new server walkthrough, five short pages',
          '`/help` DM the full command list',
          '`/knowledge` teach me things only this server knows',
          '`/setrandomtrigger` control how often I jump into chat',
        ].join('\n'),
      },
    ],
    footer: { text: 'everything here is a slash command, there is no prefix to set up' },
  };
}

async function findAnnounceChannel(guild) {
  if (!guild?.channels?.fetch) return null;
  const channels = await guild.channels.fetch().catch(() => null);
  if (!channels) return null;

  const me = guild.members?.me;
  const candidates = [...channels.values()].filter(
    (channel) =>
      channel?.isTextBased?.() &&
      !channel.isThread?.() &&
      !channel.isDMBased?.() &&
      channel.viewable !== false &&
      channel.permissionsFor?.(me)?.has?.(['SendMessages', 'EmbedLinks']),
  );

  return candidates[0] || null;
}

async function sendGuildJoinNotice(guild) {
  const channel = await findAnnounceChannel(guild);
  if (!channel) return null;

  const sent = await channel
    .send({ embeds: [buildGuildJoinNoticeEmbed(guild)], allowedMentions: { parse: [] } })
    .catch(() => null);

  return sent;
}

module.exports = {
  buildGuildJoinNoticeEmbed,
  findAnnounceChannel,
  sendGuildJoinNotice,
  hasBeenWelcomed,
  markWelcomed,
};
