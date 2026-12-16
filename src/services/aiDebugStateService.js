const records = new Map();

function clearServerAiDebug(guildId) {
  clearTimeout(records.get(guildId)?.timer);
  records.delete(guildId);
}

function recordServerAiDebug(guildId, { provider, model, skillsUsed, durationMs }) {
  clearServerAiDebug(guildId);
  const data = {
    provider, model, durationMs, timestamp: Date.now(),
    skillsUsed: skillsUsed.map(({ name }) => ({ name })),
  };
  const timer = setTimeout(() => records.delete(guildId), 120_000);
  timer.unref();
  records.set(guildId, { data, timer });
}

function getServerAiDebug(guildId) {
  const data = records.get(guildId)?.data;
  if (data && Date.now() - data.timestamp >= 120_000) {
    clearServerAiDebug(guildId);
    return null;
  }
  return data || null;
}

function formatServerDebugOutput(guildId, guildCfg = {}) {
  const title = 'AI Debug Information (Current Server)\n';
  if (!guildCfg.aiDebugEnabled) return title + 'AI Debug Mode is disabled.';
  const debug = getServerAiDebug(guildId);
  if (!debug) return title + 'AI Debug Mode is enabled. No recent diagnostics.';
  const skills = debug.skillsUsed.map(skill => skill.name).join(', ') || 'none';
  return [
    title + 'AI Debug Mode is enabled.',
    `Provider ${debug.provider || 'unknown'} / ${debug.model || 'unknown'}`,
    `Duration ${debug.durationMs} ms`,
    `Skills used: ${skills}`,
  ].join('\n');
}

module.exports = { recordServerAiDebug, getServerAiDebug, clearServerAiDebug, formatServerDebugOutput };
