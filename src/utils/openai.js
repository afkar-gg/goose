function parseOpenAiText(content) {
  if (typeof content === 'string') return content.trim();
  if (content && typeof content === 'object' && !Array.isArray(content)) {
    const partType = String(content?.type || '').toLowerCase();
    if (partType && partType !== 'text' && partType !== 'output_text') return '';
    const single = content?.text || content?.output_text || content?.content || '';
    if (typeof single === 'string') return single.trim();
    return '';
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (!part || typeof part !== 'object') return '';
        const partType = String(part?.type || '').toLowerCase();
        if (partType && partType !== 'text' && partType !== 'output_text') return '';
        return part?.text || part?.output_text || part?.content || '';
      })
      .join(' ')
      .trim();
  }
  return '';
}

module.exports = {
  parseOpenAiText,
};
