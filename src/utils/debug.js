function createDebugLogger(tag, enabled) {
  return (...args) => {
    if (enabled) {
      const timestamp = new Date().toISOString();
      console.log(`[${tag} DEBUG ${timestamp}]`, ...args);
    }
  };
}

module.exports = {
  createDebugLogger,
};
