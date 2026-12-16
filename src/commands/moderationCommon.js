const { formatAutoRespondTriggerList } = require('../utils/autorespond');
const { getPermissions } = require('../utils/permissions');

const NO_EMBED_PERM_MESSAGE = "I don't have permission to send embeds in this channel.";

const KNOWLEDGE_MAX_LINES = 25;
const KNOWLEDGE_MAX_LINE_CHARS = 300;
const KNOWLEDGE_MAX_TOTAL_CHARS = 3000;

function hasManageGuildPermission(source, PermissionsBitField) {
  const perms = getPermissions(source);
  const flags = PermissionsBitField?.Flags || {};
  return !!(
    perms?.has?.(flags.Administrator) ||
    perms?.has?.(flags.ManageGuild) ||
    perms?.has?.('ADMINISTRATOR') ||
    perms?.has?.('MANAGE_GUILD') ||
    perms?.has?.('ManageGuild')
  );
}

const KNOWLEDGE_TAGS = new Set(['fact', 'warning', 'reminder', 'joke']);

function normalizeKnowledgeLine(line = '') {
  const text = String(line || '').trim();
  if (!text) return '';

  const match = text.match(/^\[(fact|warning|reminder|joke)\]\s*(.+)$/i);
  if (match) {
    const tag = String(match[1]).toLowerCase();
    const body = String(match[2] || '').trim();
    if (!body) return '';
    return `[${tag}] ${body}`;
  }

  const directMatch = text.match(/^(fact|warning|reminder|joke)\s*:\s*(.+)$/i);
  if (directMatch) {
    const tag = String(directMatch[1]).toLowerCase();
    const body = String(directMatch[2] || '').trim();
    if (!body) return '';
    return `[${tag}] ${body}`;
  }

  return text;
}

function parseKnowledgeLines(raw) {
  return String(raw || '')
    .split(/\r?\n/g)
    .map((line) => normalizeKnowledgeLine(line))
    .filter(Boolean);
}

function buildKnowledgeUsageEmbed(prefix = '/') {
  const p = prefix === '/' ? '/' : `${prefix}`;
  return {
    color: 0x5865f2,
    title: 'Knowledge Command Help',
    description: [
      `Use \`${p}knowledge\` to manage server AI knowledge (admin only).`,
      '',
      `- \`${p}knowledge add <text or multiline text>\``,
      `- \`${p}knowledge remove <lineNumber>\``,
      `- \`${p}knowledge list\``,
      `- \`${p}knowledge clear\``,
      `- \`${p}knowledge help\``,
      '',
      `**Limits:** Max ${KNOWLEDGE_MAX_LINES} lines, max ${KNOWLEDGE_MAX_LINE_CHARS} chars/line, max ${KNOWLEDGE_MAX_TOTAL_CHARS} total chars.`,
    ].join('\n'),
  };
}

function buildKnowledgeListEmbed(lines = [], { maxLines = KNOWLEDGE_MAX_LINES, maxChars = KNOWLEDGE_MAX_TOTAL_CHARS } = {}) {
  const body = lines.length
    ? lines.map((line, idx) => `${idx + 1}. ${line}`).join('\n')
    : '(empty)';
  const totalChars = lines.join('\n').length;
  const lineLimit = maxLines || KNOWLEDGE_MAX_LINES;
  const charLimit = maxChars || KNOWLEDGE_MAX_TOTAL_CHARS;

  return {
    color: 0x57f287,
    title: 'Server Knowledge',
    description: body.length > 3900 ? `${body.slice(0, 3897)}...` : body,
    footer: { text: `${lines.length}/${lineLimit} lines • ${totalChars}/${charLimit} chars` },
  };
}

function buildAutorespondUsageEmbed(prefix = '/') {
  const p = prefix === '/' ? '/' : `${prefix}`;
  return {
    color: 0x5865f2,
    title: 'Autorespond Command Help',
    description: [
      `Use \`${p}autorespond\` to configure a server auto-response (mods only).`,
      '',
      `- \`${p}autorespond add <match-text>\``,
      `- \`${p}autorespond remove <index|exact text>\``,
      `- \`${p}autorespond set <match-text>\` (replace all triggers)`,
      `- \`${p}autorespond off\``,
      `- \`${p}autorespond show\``,
      `- \`${p}autorespond ignore <@user|id|@role>\``,
      `- \`${p}autorespond ignore role <roleId>\``,
      `- \`${p}autorespond unignore <@user|id|@role>\``,
      `- \`${p}autorespond unignore role <roleId>\``,
      `- \`${p}autorespond ignored\``,
      `- \`${p}autorespond help\``,
    ].join('\n'),
  };
}

function buildAutorespondStatusEmbed({ enabled, triggers, ignoredUserCount, ignoredRoleCount }) {
  const ignoredSummary = `Ignored users: **${ignoredUserCount || 0}**\nIgnored roles: **${ignoredRoleCount || 0}**`;
  const body = formatAutoRespondTriggerList(triggers);
  return {
    color: enabled ? 0x57f287 : 0xed4245,
    title: 'Server Autorespond',
    description: enabled
      ? `Status: **enabled**\n\nTriggers (case-insensitive includes):\n${body}\n\n${ignoredSummary}`
      : `Status: **disabled**\n\nTriggers:\n${body}\n\n${ignoredSummary}`,
  };
}

module.exports = {
  NO_EMBED_PERM_MESSAGE,
  KNOWLEDGE_MAX_LINES,
  KNOWLEDGE_MAX_LINE_CHARS,
  KNOWLEDGE_MAX_TOTAL_CHARS,
  hasManageGuildPermission,
  parseKnowledgeLines,
  buildKnowledgeUsageEmbed,
  buildKnowledgeListEmbed,
  buildAutorespondUsageEmbed,
  buildAutorespondStatusEmbed,
};
