const AI_WATCHDOG_INTERVAL_MS = 1000;
const AI_NUDGE_AFTER_MS = 15_000;
const AI_NUDGE_AFTER_LIGHTCHAT_MS = 25_000;
const AI_INFLIGHT_MAX_AGE_MS = 2 * 60_000;
const HOUSEKEEPING_INTERVAL_MS = 60_000;

function createReadyHandler({
  client,
  aiInFlight,
  safeReply,
  allowedMentionsSafe,
  setNextPresence,
  pendingApiListPanels,
  pendingServerInventoryPanels,
  API_LIST_PANEL_TTL_MS,
  GROQ_KEY_QUEUE_POLL_MS,
  HF_KEY_QUEUE_POLL_MS,
  pollGroqKeyQueue,
  pollHfKeyQueue,
  refreshExecutorNameCache,
  replyTargetTracker,
  pruneMemberFactsCache,
  pruneBlacklistExpiry,
  pruneProviderOutages,
  pruneRateLimitBuckets,
  pruneCooldowns,
  registerSlashCommands,
  TOKEN,
  slashCommands,
  processExpiredTempBans,
  startResponseLeaderboard,
} = {}) {
  let timers = [];

  function every(fn, ms) {
    timers.push({ kind: 'interval', id: setInterval(fn, ms) });
  }

  function after(fn, ms) {
    timers.push({ kind: 'timeout', id: setTimeout(fn, ms) });
  }

  function clearTimers() {
    for (const timer of timers) {
      if (timer.kind === 'interval') clearInterval(timer.id);
      else clearTimeout(timer.id);
    }
    timers = [];
  }

  function runSafely(fn) {
    if (typeof fn !== 'function') return;
    try {
      const result = fn();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {}
  }

  function pruneExpiredPanels(panels, ttlMs, now) {
    if (!panels) return;
    for (const [id, entry] of panels.entries()) {
      if (!entry?.createdAt || now - entry.createdAt > ttlMs) {
        panels.delete(id);
      }
    }
  }

  let watchdogRunning = false;
  async function runAiWatchdog() {
    if (watchdogRunning) return;
    watchdogRunning = true;
    try {
      const now = Date.now();
      for (const [messageId, entry] of aiInFlight.entries()) {
        const msg = entry?.message;
        if (!msg || !msg.channel || now - entry.startedAt >= AI_INFLIGHT_MAX_AGE_MS) {
          aiInFlight.delete(messageId);
          continue;
        }

        const nudgeAfter = entry?.isLightChat ? AI_NUDGE_AFTER_LIGHTCHAT_MS : AI_NUDGE_AFTER_MS;
        if (!entry.nudged && now - entry.startedAt >= nudgeAfter) {
          entry.nudged = true;
          await safeReply(msg, {
            content: 'gimme a sec…',
            allowedMentions: allowedMentionsSafe(),
          });
        }
      }
    } finally {
      watchdogRunning = false;
    }
  }

  function runHousekeeping() {
    const now = Date.now();
    const panelTtlMs = API_LIST_PANEL_TTL_MS || 600_000;
    pruneExpiredPanels(pendingApiListPanels, panelTtlMs, now);
    pruneExpiredPanels(pendingServerInventoryPanels, panelTtlMs, now);
    runSafely(() => replyTargetTracker?.prune?.());
    runSafely(pruneRateLimitBuckets);
    runSafely(pruneProviderOutages);
    runSafely(pruneMemberFactsCache);
    runSafely(pruneBlacklistExpiry);
    runSafely(pruneCooldowns);
  }

  return async function onReady() {
    console.log(`Logged in as ${client.user.tag}`);
    clearTimers();

    every(runAiWatchdog, AI_WATCHDOG_INTERVAL_MS);

    setNextPresence();
    every(setNextPresence, 5000);

    every(runHousekeeping, HOUSEKEEPING_INTERVAL_MS);

    const groqQueuePollMs = Math.max(5000, Number(GROQ_KEY_QUEUE_POLL_MS) || 120_000);
    const hfQueuePollMs = Math.max(5000, Number(HF_KEY_QUEUE_POLL_MS) || groqQueuePollMs);
    if (pollGroqKeyQueue) {
      after(() => runSafely(() => pollGroqKeyQueue({ reason: 'startup' })), 2000);
      every(() => runSafely(() => pollGroqKeyQueue({ reason: 'interval' })), groqQueuePollMs);
    }
    if (pollHfKeyQueue) {
      after(() => runSafely(() => pollHfKeyQueue({ reason: 'startup' })), 2500);
      every(() => runSafely(() => pollHfKeyQueue({ reason: 'interval' })), hfQueuePollMs);
    }

    if (typeof refreshExecutorNameCache === 'function') {
      const refresh = (opts) => refreshExecutorNameCache(opts).catch((err) => {
        console.error('[weao] executor name cache refresh failed:', err?.message || err);
      });
      after(() => refresh({ force: true }), 3500);
      every(() => refresh(), 6 * 60 * 60 * 1000);
    }

    try {
      await registerSlashCommands({
        token: TOKEN,
        client,
        commands: slashCommands,
      });
      console.log('Slash commands registered.');
    } catch (err) {
      console.error('Failed to register slash commands:', err);
    }

    if (typeof processExpiredTempBans === 'function') {
      await processExpiredTempBans();
      every(() => runSafely(processExpiredTempBans), 60_000);
    }

    if (typeof startResponseLeaderboard === 'function') {
      startResponseLeaderboard();
    }
  };
}

module.exports = {
  createReadyHandler,
};
