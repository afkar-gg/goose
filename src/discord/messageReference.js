function parseSnowflakeToken(token) {
  const raw = String(token || '').trim();
  if (!raw) return '';
  const match = raw.match(/^(\d{6,})$/);
  return match ? match[1] : '';
}

function parseDiscordMessageReferenceToken(token) {
  const raw = String(token || '').trim();
  if (!raw) return null;

  const urlMatch = raw.match(
    /^https?:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/channels\/(\d{6,}|@me)\/(\d{6,})\/(\d{6,})(?:[/?#].*)?$/i
  );
  if (urlMatch) {
    return {
      guildId: urlMatch[1] === '@me' ? null : urlMatch[1],
      channelId: urlMatch[2],
      messageId: urlMatch[3],
    };
  }

  const messageId = parseSnowflakeToken(raw);
  return messageId ? { guildId: null, channelId: null, messageId } : null;
}

function parseUserIdToken(token) {
  const raw = String(token || '').trim();
  if (!raw) return '';
  const match = raw.match(/^<@!?(\d+)>$/);
  if (match) return match[1];
  return parseSnowflakeToken(raw);
}

function parseChannelId(token) {
  const raw = String(token || '').trim();
  if (!raw) return '';
  const match = raw.match(/^<#(\d+)>$/);
  if (match) return match[1];
  return parseSnowflakeToken(raw);
}

module.exports = {
  parseSnowflakeToken,
  parseDiscordMessageReferenceToken,
  parseUserIdToken,
  parseChannelId,
};
