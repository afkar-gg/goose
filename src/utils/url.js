function buildInternalUrl(pathname, query = {}, baseUrl) {
  const base = String(baseUrl || '').trim();
  if (!base) throw new Error('baseUrl is required');
  const url = new URL(pathname, base.endsWith('/') ? base : `${base}/`);

  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (!text) continue;
    url.searchParams.set(key, text);
  }

  return url;
}

module.exports = {
  buildInternalUrl,
};
