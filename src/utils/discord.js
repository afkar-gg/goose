function defaultCommandAllowedMentions() {
  return {
    parse: [],
    roles: [],
    users: [],
    repliedUser: true,
  };
}

function toEmbedFieldValue(value, optionsOrFallback = '-') {
  let fallback = '-';
  let maxLength = 1024;

  if (typeof optionsOrFallback === 'string') {
    fallback = optionsOrFallback;
  } else if (typeof optionsOrFallback === 'number' && optionsOrFallback > 0) {
    maxLength = optionsOrFallback;
  } else if (optionsOrFallback && typeof optionsOrFallback === 'object') {
    if (typeof optionsOrFallback.fallback === 'string') {
      fallback = optionsOrFallback.fallback;
    }
    if (typeof optionsOrFallback.maxLength === 'number' && optionsOrFallback.maxLength > 0) {
      maxLength = optionsOrFallback.maxLength;
    }
  }

  let text = '';
  if (value !== null && value !== undefined) {
    if (typeof value === 'object') {
      try {
        text = JSON.stringify(value);
      } catch {
        text = String(value);
      }
    } else {
      text = String(value);
    }
  }

  text = text.trim();
  if (!text) {
    text = String(fallback ?? '-').trim() || '-';
  }

  if (text.length > maxLength) {
    return `${text.slice(0, Math.max(0, maxLength - 3))}...`;
  }
  return text;
}

module.exports = {
  defaultCommandAllowedMentions,
  toEmbedFieldValue,
};
