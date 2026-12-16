const MAX_AUTO_RESPOND_TRIGGERS = 25;
const MAX_AUTO_RESPOND_TRIGGER_CHARS = 1900;

function normalizeAutoRespondText(value) {
  return String(value || '').trim().slice(0, MAX_AUTO_RESPOND_TRIGGER_CHARS);
}

function normalizeAutoRespondMessages(value, legacyMessage = '') {
  const rawItems = Array.isArray(value) ? value : [];
  const legacy = normalizeAutoRespondText(legacyMessage);
  const out = [];
  const seen = new Set();

  for (const item of [...rawItems, legacy]) {
    const text = normalizeAutoRespondText(item);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= MAX_AUTO_RESPOND_TRIGGERS) break;
  }

  return out;
}

function addAutoRespondMessage(messages, text) {
  const triggers = normalizeAutoRespondMessages(messages);
  const nextText = normalizeAutoRespondText(text);
  if (!nextText) {
    return { triggers, added: false, reason: 'empty', text: '' };
  }

  const exists = triggers.some((trigger) => trigger.toLowerCase() === nextText.toLowerCase());
  if (exists) {
    return { triggers, added: false, reason: 'duplicate', text: nextText };
  }
  if (triggers.length >= MAX_AUTO_RESPOND_TRIGGERS) {
    return { triggers, added: false, reason: 'limit', text: nextText };
  }

  return { triggers: [...triggers, nextText], added: true, reason: '', text: nextText };
}

function removeAutoRespondMessage(messages, selector) {
  const triggers = normalizeAutoRespondMessages(messages);
  const raw = String(selector || '').trim();
  if (!raw) {
    return { triggers, removed: false, removedText: '', reason: 'empty' };
  }

  if (/^\d+$/.test(raw)) {
    const index = Number(raw);
    if (index < 1 || index > triggers.length) {
      return { triggers, removed: false, removedText: '', reason: 'not_found' };
    }
    const next = [...triggers];
    const [removedText] = next.splice(index - 1, 1);
    return { triggers: next, removed: true, removedText, reason: '' };
  }

  const matchIndex = triggers.findIndex((trigger) => trigger.toLowerCase() === raw.toLowerCase());
  if (matchIndex < 0) {
    return { triggers, removed: false, removedText: '', reason: 'not_found' };
  }

  const next = [...triggers];
  const [removedText] = next.splice(matchIndex, 1);
  return { triggers: next, removed: true, removedText, reason: '' };
}

function findAutoRespondMatch(messages, content) {
  const normalizedContent = String(content || '').trim().toLowerCase();
  if (!normalizedContent) return null;

  const triggers = normalizeAutoRespondMessages(messages);
  for (const trigger of triggers) {
    if (normalizedContent.includes(trigger.toLowerCase())) {
      return trigger;
    }
  }
  return null;
}

function getAutoRespondMessages(guildCfg) {
  return normalizeAutoRespondMessages(guildCfg?.autoRespondMessages, guildCfg?.autoRespondMessage);
}

function formatAutoRespondTriggerList(messages, maxChars = 3200) {
  const triggers = normalizeAutoRespondMessages(messages);
  if (triggers.length === 0) return '(empty)';

  const out = [];
  let used = 0;
  for (let i = 0; i < triggers.length; i += 1) {
    const line = `${i + 1}. ${triggers[i]}`;
    const nextLen = line.length + (out.length > 0 ? 1 : 0);
    if (used + nextLen > maxChars) {
      out.push(`... (${triggers.length - i} more trigger(s) not shown)`);
      break;
    }
    out.push(line);
    used += nextLen;
  }
  return out.join('\n');
}

function syncAutoRespondConfig(guildCfg, triggers) {
  const normalized = normalizeAutoRespondMessages(triggers);
  guildCfg.autoRespondMessages = normalized;
  guildCfg.autoRespondMessage = normalized[0] || '';
  return normalized;
}

module.exports = {
  MAX_AUTO_RESPOND_TRIGGERS,
  MAX_AUTO_RESPOND_TRIGGER_CHARS,
  addAutoRespondMessage,
  findAutoRespondMatch,
  formatAutoRespondTriggerList,
  getAutoRespondMessages,
  normalizeAutoRespondMessages,
  normalizeAutoRespondText,
  removeAutoRespondMessage,
  syncAutoRespondConfig,
};
