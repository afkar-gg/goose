function createAiServerLimitService(deps = {}) {
  const { config, saveConfig } = deps;

  function ensureLimits() {
    if (!config.aiServerLimits || typeof config.aiServerLimits !== 'object' || Array.isArray(config.aiServerLimits)) {
      config.aiServerLimits = { defaultLimit: 500, resetPeriodMs: 86400000, unlimitedGuildIds: [], usage: {} };
    }
    const l = config.aiServerLimits;
    if (!Number.isFinite(Number(l.defaultLimit)) || Number(l.defaultLimit) < 0) l.defaultLimit = 500;
    if (!Number.isFinite(Number(l.resetPeriodMs)) || Number(l.resetPeriodMs) <= 0) l.resetPeriodMs = 86400000;
    if (!Array.isArray(l.unlimitedGuildIds)) l.unlimitedGuildIds = [];
    if (!l.usage || typeof l.usage !== 'object' || Array.isArray(l.usage)) l.usage = {};
    return l;
  }

  function periodStart(now, periodMs) {
    return Math.floor(now / periodMs) * periodMs;
  }

  function getUsage(guildId) {
    const l = ensureLimits();
    const gId = String(guildId || '').trim();
    const rec = l.usage[gId] || { startedAt: 0, count: 0 };
    const periodMs = Number(l.resetPeriodMs) || 86400000;
    const now = Date.now();
    const currentStart = periodStart(now, periodMs);

    if (Number(rec.startedAt) !== currentStart) {
      rec.startedAt = currentStart;
      rec.count = 0;
    }
    l.usage[gId] = rec;
    return { count: Number(rec.count) || 0, startedAt: currentStart, periodMs };
  }

  function isUnlimited(guildId) {
    const l = ensureLimits();
    const gId = String(guildId || '').trim();
    return l.unlimitedGuildIds.includes(gId);
  }

  function getEffectiveLimit(guildId) {
    const l = ensureLimits();
    const gId = String(guildId || '').trim();
    if (l.unlimitedGuildIds.includes(gId)) return Infinity;
    return Number(l.defaultLimit) || 0;
  }

  function setUnlimited(guildId, value) {
    const l = ensureLimits();
    const gId = String(guildId || '').trim();
    const currently = l.unlimitedGuildIds.includes(gId);
    if (value && !currently) {
      l.unlimitedGuildIds.push(gId);
    } else if (!value && currently) {
      l.unlimitedGuildIds = l.unlimitedGuildIds.filter((id) => id !== gId);
    }
    if (typeof saveConfig === 'function') saveConfig(config);
    return { guildId: gId, unlimited: !!value };
  }

  function setDefaultLimit(limit) {
    const l = ensureLimits();
    const parsed = Number(limit);
    if (!Number.isFinite(parsed) || parsed < 0) return { ok: false, error: 'invalid amount' };
    l.defaultLimit = parsed;
    if (typeof saveConfig === 'function') saveConfig(config);
    return { ok: true };
  }

  function setResetPeriodMs(ms) {
    const l = ensureLimits();
    const parsed = Number(ms);
    if (!Number.isFinite(parsed) || parsed <= 0) return { ok: false, error: 'invalid period' };
    l.resetPeriodMs = parsed;
    if (typeof saveConfig === 'function') saveConfig(config);
    return { ok: true };
  }

  function setLimitForGuild(guildId, limit) {
    const l = ensureLimits();
    const gId = String(guildId || '').trim();
    const parsed = Number(limit);
    if (!Number.isFinite(parsed) || parsed < 0) return { ok: false, error: 'invalid amount' };
    if (!l.guildLimits || typeof l.guildLimits !== 'object') l.guildLimits = {};
    l.guildLimits[gId] = parsed;
    if (typeof saveConfig === 'function') saveConfig(config);
    return { ok: true };
  }

  function getLimitForGuild(guildId) {
    const l = ensureLimits();
    const gId = String(guildId || '').trim();
    if (l.unlimitedGuildIds.includes(gId)) return Infinity;
    if (l.guildLimits && typeof l.guildLimits[gId] !== 'undefined') {
      const v = Number(l.guildLimits[gId]);
      if (Number.isFinite(v)) return v;
    }
    return Number(l.defaultLimit) || 0;
  }

  function resetUsage(guildId) {
    const l = ensureLimits();
    const gId = String(guildId || '').trim();
    l.usage[gId] = { startedAt: periodStart(Date.now(), Number(l.resetPeriodMs) || 86400000), count: 0 };
    if (typeof saveConfig === 'function') saveConfig(config);
    return { guildId: gId, count: 0 };
  }

  function reserveSlot(guildId) {
    const l = ensureLimits();
    const gId = String(guildId || '').trim();
    const unlimited = l.unlimitedGuildIds.includes(gId);
    const periodMs = Number(l.resetPeriodMs) || 86400000;
    const now = Date.now();
    const currentStart = periodStart(now, periodMs);

    const rec = l.usage[gId] || { startedAt: 0, count: 0 };
    if (Number(rec.startedAt) !== currentStart) {
      rec.startedAt = currentStart;
      rec.count = 0;
    }

    const limit = unlimited ? Infinity : getLimitForGuild(gId);
    const count = Number(rec.count) || 0;

    let limitReached = false;
    let allowed = true;
    if (unlimited) {
      return {
        allowed: true,
        limitReached: false,
        unlimited: true,
        count: Number(rec.count) || 0,
        remaining: Infinity,
        limit: Infinity,
        periodMs,
        dumbNoticeReady: false,
      };
    }
    let dumbNoticeReady = false;
    if (count >= limit) {
      limitReached = true;
      allowed = true;
      if (Number(rec.dumbNotified) !== currentStart) {
        rec.dumbNotified = currentStart;
        dumbNoticeReady = true;
      }
    } else {
      rec.count = count + 1;
    }

    l.usage[gId] = rec;
    if (typeof saveConfig === 'function') saveConfig(config);

    const remaining = Math.max(0, limit - Number(rec.count));
    return { allowed, limitReached, unlimited, count: Number(rec.count), remaining, limit, periodMs, dumbNoticeReady };
  }

  function readStatus(guildId) {
    const usage = getUsage(guildId);
    const unlimited = isUnlimited(guildId);
    const limit = getLimitForGuild(guildId);
    const now = Date.now();
    const resetsInMs = Math.max(0, usage.startedAt + usage.periodMs - now);
    const remaining = unlimited ? Infinity : Math.max(0, limit - usage.count);
    return {
      guildId: String(guildId || '').trim(),
      unlimited,
      limit,
      count: usage.count,
      remaining,
      periodMs: usage.periodMs,
      resetsInMs,
    };
  }

  return {
    ensureLimits,
    getUsage,
    isUnlimited,
    getEffectiveLimit,
    getLimitForGuild,
    setLimitForGuild,
    setDefaultLimit,
    setResetPeriodMs,
    setUnlimited,
    resetUsage,
    reserveSlot,
    readStatus,
  };
}

module.exports = { createAiServerLimitService };
