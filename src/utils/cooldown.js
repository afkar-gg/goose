function createCooldownTracker({ cooldownMs, maxEntries = 5000 } = {}) {
  const lastUsed = new Map();

  function prune(now = Date.now()) {
    for (const [key, at] of lastUsed) {
      if (now - at >= cooldownMs) lastUsed.delete(key);
    }
  }

  function hit(key, now = Date.now()) {
    const id = String(key || '');
    if (!id) return true;
    const previous = lastUsed.get(id);
    if (previous !== undefined && now - previous < cooldownMs) return false;
    if (lastUsed.size >= maxEntries) prune(now);
    lastUsed.delete(id);
    lastUsed.set(id, now);
    if (lastUsed.size > maxEntries) {
      lastUsed.delete(lastUsed.keys().next().value);
    }
    return true;
  }

  return {
    hit,
    prune,
    size: () => lastUsed.size,
  };
}

module.exports = {
  createCooldownTracker,
};
