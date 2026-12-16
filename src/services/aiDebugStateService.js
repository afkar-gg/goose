const serverAiDebugMap = new Map();

function extractThinking(text) {
  if (!text) return '';
  const str = String(text);

  const thinkBlocks = [...str.matchAll(/<think>([\s\S]*?)<\/think>/gi)].map((m) => m[1].trim());
  const analysisBlocks = [...str.matchAll(/<analysis>([\s\S]*?)<\/analysis>/gi)].map((m) => m[1].trim());
  const combined = [...thinkBlocks, ...analysisBlocks].filter(Boolean);
  if (combined.length > 0) {
    return combined.join('\n---\n');
  }

  const match = str.match(/^(?:thought|thinking|analysis|reasoning)\s*:\s*([\s\S]*?)(?:\n\n|\n[A-Z]|$)/i);
  if (match) return match[1].trim();

  return '';
}

function recordServerAiDebug(guildId, data = {}) {
  if (!guildId) return;
  serverAiDebugMap.set(String(guildId), {
    timestamp: Date.now(),
    ...data,
  });
}

function getServerAiDebug(guildId) {
  if (!guildId) return null;
  return serverAiDebugMap.get(String(guildId)) || null;
}

function clearServerAiDebug(guildId) {
  if (!guildId) return;
  serverAiDebugMap.delete(String(guildId));
}

function formatServerDebugOutput(guildId, guildCfg = {}) {
  const isDebugOn = !!guildCfg.aiDebugEnabled;
  const debug = getServerAiDebug(guildId);

  const lines = [
    '**AI Debug Information (Current Server)**',
    `• **Debug Mode:** \`${isDebugOn ? 'enabled' : 'disabled'}\``,
  ];

  if (!debug) {
    lines.push('• **Latest Interaction:** None recorded yet for this server.');
    return lines.join('\n');
  }

  const timeAgoSec = Math.max(0, Math.round((Date.now() - debug.timestamp) / 1000));
  lines.push(`• **Recorded:** ${timeAgoSec}s ago`);
  if (debug.author?.username || debug.author?.id) {
    lines.push(`• **Author:** ${debug.author.username || 'unknown'} (\`${debug.author.id || 'n/a'}\`)`);
  }
  if (debug.provider || debug.model) {
    lines.push(`• **Inference:** \`${debug.provider || 'unknown'}\` / \`${debug.model || 'unknown'}\``);
  }

  const skills = Array.isArray(debug.skillsUsed) ? debug.skillsUsed : [];
  lines.push(`• **Skills Used (${skills.length}):**`);
  if (skills.length === 0) {
    lines.push('  *(none)*');
  } else {
    for (const skill of skills) {
      const argsSummary = skill.args ? JSON.stringify(skill.args) : '{}';
      const truncatedArgs = argsSummary.length > 100 ? `${argsSummary.slice(0, 97)}...` : argsSummary;
      lines.push(`  - \`${skill.name}\` args: \`${truncatedArgs}\``);
    }
  }

  const thinking = debug.thinking || extractThinking(debug.rawOutput);
  lines.push('• **Bot Thinking / Reasoning:**');
  if (thinking) {
    const truncatedThinking = thinking.length > 900 ? `${thinking.slice(0, 897)}...` : thinking;
    lines.push('```');
    lines.push(truncatedThinking);
    lines.push('```');
  } else {
    lines.push('  *(no internal thinking captured)*');
  }

  if (debug.finalReply) {
    const truncatedReply = debug.finalReply.length > 300
      ? `${debug.finalReply.slice(0, 297)}...`
      : debug.finalReply;
    lines.push(`• **Output Snippet:** ${truncatedReply.replace(/\n+/g, ' ')}`);
  }

  return lines.join('\n');
}

module.exports = {
  extractThinking,
  recordServerAiDebug,
  getServerAiDebug,
  clearServerAiDebug,
  formatServerDebugOutput,
  _serverAiDebugMap: serverAiDebugMap,
};
