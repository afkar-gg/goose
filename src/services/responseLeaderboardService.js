const {
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} = require('discord.js');

const UPDATE_MS = 5_000;
const EMPTY_TEXT = "no one's chatting currently :goose:";
const MAX_ROWS = 5;

function createText(content) {
  return new TextDisplayBuilder().setContent(String(content || ''));
}

function createPayload(rows = {}) {
  const allTimeRows = Array.isArray(rows) ? rows : (rows.allTime || []);
  const dailyRows = Array.isArray(rows) ? [] : (rows.daily || []);
  const container = new ContainerBuilder().setAccentColor(0xf2c94c);
  container.addTextDisplayComponents(createText('## Goose response leaderboard'));
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

  if (!allTimeRows.length && !dailyRows.length) {
    container.addTextDisplayComponents(createText(EMPTY_TEXT));
    return {
      flags: MessageFlags.IsComponentsV2,
      components: [container],
      allowedMentions: { parse: [], users: [], roles: [], repliedUser: false },
    };
  }

  function addRows(title, list, suffix) {
    container.addTextDisplayComponents(createText(`### ${title}`));
    if (!list.length) {
      container.addTextDisplayComponents(createText(EMPTY_TEXT));
      return;
    }

    list.forEach((row, index) => {
      const line = `**${index + 1}. ${row.guildName}**  ${row.count} ${suffix}`;
      const body = row.iconUrl
        ? new SectionBuilder()
            .addTextDisplayComponents(createText(line))
            .setThumbnailAccessory(
              new ThumbnailBuilder()
                .setURL(row.iconUrl)
                .setDescription(row.guildName),
            )
        : null;
      if (body) container.addSectionComponents(body);
      else container.addTextDisplayComponents(createText(line));
    });
  }

  addRows('Top all-time chat', allTimeRows, 'chat');
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
  addRows('Chat per day', dailyRows, 'chat today');

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: { parse: [], users: [], roles: [], repliedUser: false },
  };
}

function createResponseLeaderboardService({
  client,
  config,
  saveConfig,
  intervalMs = UPDATE_MS,
  timeZone = 'Asia/Jakarta',
} = {}) {
  let interval = null;
  const lastRenderedByChannel = new Map();

  function getDayKey(now = Date.now()) {
    const date = new Date(now);
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(date);
      const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
      if (map.year && map.month && map.day) return `${map.year}-${map.month}-${map.day}`;
    } catch {
      // Fall back to UTC when the configured timezone is invalid.
    }
    return date.toISOString().slice(0, 10);
  }

  function normalizeLeaderboardMessages() {
    if (!config || typeof config !== 'object') return [];
    if (!Array.isArray(config.responseLeaderboards)) config.responseLeaderboards = [];

    const legacy = config.responseLeaderboard;
    if (legacy?.guildId && legacy?.channelId && legacy?.messageId) {
      const hasLegacy = config.responseLeaderboards.some((entry) => (
        String(entry?.channelId || '') === String(legacy.channelId || '')
      ));
      if (!hasLegacy) config.responseLeaderboards.push(legacy);
      config.responseLeaderboard = null;
      saveConfig?.(config);
    }

    const seen = new Set();
    const normalized = config.responseLeaderboards
      .map((entry) => ({
        guildId: String(entry?.guildId || '').trim(),
        channelId: String(entry?.channelId || '').trim(),
        messageId: String(entry?.messageId || '').trim(),
      }))
      .filter((entry) => {
        if (!/^\d{6,}$/.test(entry.guildId) ||
            !/^\d{6,}$/.test(entry.channelId) ||
            !/^\d{6,}$/.test(entry.messageId) ||
            seen.has(entry.channelId)) {
          return false;
        }
        seen.add(entry.channelId);
        return true;
      });

    if (JSON.stringify(normalized) !== JSON.stringify(config.responseLeaderboards)) {
      config.responseLeaderboards = normalized;
      saveConfig?.(config);
    }
    return normalized;
  }

  function ensureStats() {
    if (!config || typeof config !== 'object') return {};
    if (!config.responseLeaderboardStats ||
        typeof config.responseLeaderboardStats !== 'object' ||
        Array.isArray(config.responseLeaderboardStats)) {
      config.responseLeaderboardStats = {};
    }
    return config.responseLeaderboardStats;
  }

  function recordResponse(guild) {
    const guildId = String(guild?.id || '').trim();
    if (!guildId) return;
    const stats = ensureStats();
    const dayKey = getDayKey();
    const entry = stats[guildId] && typeof stats[guildId] === 'object' && !Array.isArray(stats[guildId])
      ? stats[guildId]
      : {};

    entry.allTime = Math.max(0, Number(entry.allTime || 0)) + 1;
    if (entry.dayKey !== dayKey) {
      entry.dayKey = dayKey;
      entry.daily = 0;
    }
    entry.daily = Math.max(0, Number(entry.daily || 0)) + 1;
    stats[guildId] = entry;
    saveConfig?.(config);

    try {
      require('./graphStatsService').recordSuccessfulReply();
    } catch {
      return;
    }
  }

  async function buildRows(now = Date.now()) {
    const stats = ensureStats();
    const dayKey = getDayKey(now);
    const entries = Object.entries(stats)
      .map(([guildId, entry]) => ({
        guildId,
        allTime: Math.max(0, Number(entry?.allTime || 0)),
        daily: entry?.dayKey === dayKey ? Math.max(0, Number(entry?.daily || 0)) : 0,
      }))
      .filter((entry) => entry.allTime > 0 || entry.daily > 0);

    async function hydrate(list, countKey) {
      const rows = [];
      for (const entry of list) {
        const guild = client.guilds?.cache?.get?.(entry.guildId) ||
          (typeof client.guilds?.fetch === 'function'
            ? await client.guilds.fetch(entry.guildId).catch(() => null)
            : null);
        rows.push({
          guildId: entry.guildId,
          count: entry[countKey],
          guildName: String(guild?.name || 'Unknown server').slice(0, 80),
          iconUrl: typeof guild?.iconURL === 'function'
            ? guild.iconURL({ size: 64, extension: 'png' })
            : '',
        });
      }
      return rows;
    }

    const byAllTime = entries
      .filter((entry) => entry.allTime > 0)
      .sort((a, b) => b.allTime - a.allTime || a.guildId.localeCompare(b.guildId))
      .slice(0, MAX_ROWS);
    const byDaily = entries
      .filter((entry) => entry.daily > 0)
      .sort((a, b) => b.daily - a.daily || a.guildId.localeCompare(b.guildId))
      .slice(0, MAX_ROWS);

    return {
      allTime: await hydrate(byAllTime, 'allTime'),
      daily: await hydrate(byDaily, 'daily'),
    };
  }

  async function fetchConfiguredMessage(stored) {
    if (!stored?.channelId || !stored?.messageId) return null;
    const channel = await client.channels.fetch(stored.channelId).catch(() => null);
    if (!channel?.isTextBased?.()) return null;
    return channel.messages?.fetch
      ? channel.messages.fetch(stored.messageId).catch(() => null)
      : null;
  }

  async function render({ force = false } = {}) {
    const storedMessages = normalizeLeaderboardMessages();
    if (!storedMessages.length) return false;

    const rows = await buildRows();
    const signature = JSON.stringify({
      allTime: rows.allTime.map((row) => [row.guildId, row.count, row.guildName, row.iconUrl]),
      daily: rows.daily.map((row) => [row.guildId, row.count, row.guildName, row.iconUrl]),
    });
    let changed = false;

    for (const stored of storedMessages) {
      const message = await fetchConfiguredMessage(stored);
      if (!message) continue;
      const lastRendered = lastRenderedByChannel.get(stored.channelId) || '';
      if (!force && signature === lastRendered) continue;
      await message.edit(createPayload(rows)).catch(() => null);
      lastRenderedByChannel.set(stored.channelId, signature);
      changed = true;
    }

    return changed;
  }

  async function toggleLeaderboardMessage(channel, guild) {
    if (!channel?.isTextBased?.()) {
      throw new Error('leaderboard channel must be text-based');
    }

    const channelId = String(channel.id || '');
    const storedMessages = normalizeLeaderboardMessages();
    const existing = storedMessages.find((entry) => entry.channelId === channelId);

    if (existing) {
      const message = await fetchConfiguredMessage(existing);
      await message?.delete?.().catch(() => null);
      config.responseLeaderboards = storedMessages.filter((entry) => entry.channelId !== channelId);
      saveConfig?.(config);
      lastRenderedByChannel.delete(channelId);
      return { enabled: false, channelId };
    }

    const sent = await channel.send(createPayload(await buildRows()));
    config.responseLeaderboards = [
      ...storedMessages,
      {
        guildId: String(guild?.id || channel.guildId || ''),
        channelId,
        messageId: String(sent.id || ''),
      },
    ];
    saveConfig?.(config);
    lastRenderedByChannel.delete(channelId);
    return { enabled: true, channelId, message: sent };
  }

  async function setLeaderboardMessage(channel, guild) {
    const channelId = String(channel?.id || '');
    const storedMessages = normalizeLeaderboardMessages();
    const existing = storedMessages.find((entry) => entry.channelId === channelId);
    if (existing) {
      const previous = await fetchConfiguredMessage(existing);
      await previous?.delete?.().catch(() => null);
      config.responseLeaderboards = storedMessages.filter((entry) => entry.channelId !== channelId);
      saveConfig?.(config);
    }
    const result = await toggleLeaderboardMessage(channel, guild);
    return result.message;
  }

  function start() {
    if (interval) return;
    render({ force: true }).catch(() => {});
    interval = setInterval(() => {
      render().catch(() => {});
    }, intervalMs);
  }

  return {
    recordResponse,
    setLeaderboardMessage,
    toggleLeaderboardMessage,
    start,
    render,
    buildRows,
    getDayKey,
  };
}

module.exports = {
  EMPTY_TEXT,
  createPayload,
  createResponseLeaderboardService,
};
