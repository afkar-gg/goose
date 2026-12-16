const { isUserPresenceOptedOut } = require('./configService');

function createPresenceDashboard(config) {
  const guilds = new Map();

  function update(presence) {
    const id = presence.userId;
    const guildId = presence.guild?.id;
    if (!guildId || !id || isUserPresenceOptedOut(config, id)) return;
    if (!guilds.has(guildId)) guilds.set(guildId, new Map());
    const entries = guilds.get(guildId);
    entries.set(id, {
      status: presence.status,
      active: !!presence.activities?.some(activity => activity.type !== 4),
      updated: Date.now(),
    });
  }

  function prune() {
    for (const [guildId, entries] of guilds) {
      for (const [id, entry] of entries) {
        if (Date.now() - entry.updated >= 110_000) entries.delete(id);
      }
      if (!entries.size) guilds.delete(guildId);
    }
  }

  function render(guildId) {
    if (!guildId) return 'Open the dashboard in a server.';
    prune();
    const counts = { online: 0, idle: 0, dnd: 0, offline: 0 };
    let active = 0;
    for (const [id, entry] of guilds.get(guildId) || []) {
      if (isUserPresenceOptedOut(config, id)) continue;
      if (Object.hasOwn(counts, entry.status)) counts[entry.status]++;
      if (entry.active) active++;
    }
    return [
      '**Recent presence updates** (last 110 seconds)',
      `Online ${counts.online} • Idle ${counts.idle} • Do not disturb ${counts.dnd} • Offline ${counts.offline}`,
      `Showing an activity: ${active}`,
    ].join('\n');
  }

  return {
    update, prune, render,
    forgetGuild: guildId => guilds.delete(guildId),
    forgetUser(id) {
      for (const entries of guilds.values()) entries.delete(id);
    },
  };
}

module.exports = { createPresenceDashboard };
