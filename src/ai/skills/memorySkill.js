function stripMemorySaveInstruction(text) {
  return String(text || "").replace(/\s*MEMORY_SAVE\s*:\s*\{[\s\S]*?\}\s*/gi, "").trim();
}

module.exports = { stripMemorySaveInstruction };
