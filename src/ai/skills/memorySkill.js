"use strict";
const fs = require("fs");
const path = require("path");

const MEMORY_FILE = path.join(require('../../services/dataDir'), 'userMemory.json');

let store = null;

function load() {
  if (store) return store;
  try {
    const raw = fs.readFileSync(MEMORY_FILE, "utf8");
    store = raw ? JSON.parse(raw) : {};
  } catch {
    store = {};
  }
  return store;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(MEMORY_FILE), { recursive: true });
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(store, null, 2), "utf8");
  } catch (err) {
    console.error("[userMemory] write failed:", err.message);
  }
}

function keyFor(guildId, userId) {
  return `${String(guildId || "")}:${String(userId || "")}`;
}

function readUserMemory(guildId, userId) {
  const fileMemory = load()[keyFor(guildId, userId)] || {};
  return {
    ...fileMemory,
    updatedAt: fileMemory.updatedAt || Date.now(),
  };
}

function writeUserMemory(guildId, userId, patch) {
  load();
  const k = keyFor(guildId, userId);
  const next = {
    ...(store[k] || {}),
    ...(patch || {}),
    updatedAt: Date.now(),
  };
  store[k] = next;
  save();
  return next;
}

const NUM_RE = /(?:save(?:\s+(?:this|that|the|our))?\s+(?:num(?:ber)?|number)\s*(?:is|=|:|-{1,2}>|=>)?\s*([0-9,.\-]+)|(?:remember|save)\s+(?:this|that|the)\s+(?:num(?:ber)?|number)\s*(?:is|=|:|-{1,2}>|=>)?\s*([0-9,.\-]+))/i;
const NUM_ASK_RE = /(?:what(?:'s|\s+(?:was|is|were|are))?\s*(?:the|that|our|this)?\s*(?:num(?:ber)?|number)\b|(?:remind me|tell me)\s+(?:the|our|this)?\s*(?:num(?:ber)?|number)\b)/i;
const WORD_SAVE_RE = /(?:remember|save|note)\s+(?:this|that|the|our)?\s*(?:word|value|thing|text|name)\s*(?:is|=|:|-{1,2}>|=>)?\s*(?:"([^"]+)"|'([^']+)'|“([^”]+)”|([A-Za-z0-9][A-Za-z0-9_\- ]{0,40}))(?:[.!?]|\s|$)/i;
const WORD_ASK_RE = /(?:what(?:'s|\s+(?:was|is|were|are))?\s*(?:the|that|our|this)?\s*(?:word|value|thing|text|name)\b|(?:remind me|tell me)\s+(?:the|our|this)?\s*(?:word|value|thing|text|name)\b)/i;
const IDENTITY_SAVE_RE = /(?:remember|save|note)\s+(?:that\s+)?(?:i\s+(?:am|is)|i'm|i am|i\s+am\s+)(?:called|named|a|an|the)?\s*([A-Za-z][A-Za-z0-9_\- ]{0,40})/i;
const IDENTITY_ASK_RE = /(?:who\s+am\s+i|what\s+am\s+i|who\s+am\s+i\s*\?|what\s+am\s+i\s*\?)/i;
const LIKES_SAVE_RE = /(?:remember|save|note)\s+(?:that\s+)?(?:i\s+like\s+(?:to\s+)?eat|i\s+eat|i\s+like|i\s+love|i\s+enjoy)\s+(.{1,80})/i;
const LIKES_ASK_RE = /(?:what\s+do\s+i\s+like\s+to\s+eat|what\s+do\s+i\s+eat|what\s+am\s+i\s+eating|what\s+do\s+i\s+like|what\s+i\s+like|what\s+do\s+i\s+like\s+and\s+what\s+is\s+the\s+number|what\s+i\s+like\s+and\s+what\s+is\s+the\s+number)/i;
const COMBINED_LIKE_AND_NUMBER_RE = /(?:what\s+i\s+like\b.*\b(?:number|num)\b|\b(?:number|num)\b.*\bwhat\s+i\s+like\b)/i;

function randomReply(options = []) {
  const list = Array.isArray(options) && options.length > 0 ? options : ['noted'];
  return list[Math.floor(Math.random() * list.length)];
}

function buildUserMemoryContext(memory) {
  const m = memory || {};
  const parts = [];
  if (m.savedNum !== undefined) parts.push(`savedNum: ${m.savedNum}`);
  if (m.savedWord !== undefined) parts.push(`savedWord: ${m.savedWord}`);
  if (m.savedValue !== undefined) parts.push(`savedValue: ${m.savedValue}`);
  if (m.identity !== undefined) parts.push(`identity: ${m.identity}`);
  if (m.favoriteFood !== undefined) parts.push(`favoriteFood: ${m.favoriteFood}`);
  if (m.note) parts.push(`note: ${m.note}`);
  if (m.name) parts.push(`name: ${m.name}`);
  return parts.length ? `User memory context:\n${parts.join("\n")}` : "";
}

function handleMemoryIntent(messageText, memory, guildId, userId) {
  const text = String(messageText || "").trim();
  const lowerText = text.toLowerCase();

  if (COMBINED_LIKE_AND_NUMBER_RE.test(text)) {
    const current = memory && Object.keys(memory).length > 0 ? memory : readUserMemory(guildId, userId);
    const favoriteFood = current?.favoriteFood;
    const savedNum = current?.savedNum;
    const likeText = favoriteFood ? `you like ${favoriteFood}` : "you haven't told me what you like yet";
    const numberText = savedNum ? `the number is ${savedNum}` : "there is no saved number yet";
    return {
      source: "ask_combined_memory",
      reply: `${likeText} and ${numberText}`,
      memory: current,
    };
  }

  const numMatch = text.match(NUM_RE);
  if (numMatch) {
    const value = String(numMatch[1] || numMatch[2] || "").replace(/,/g, "").trim();
    if (!value) return null;
    const saved = writeUserMemory(guildId, userId, { savedNum: value });
    return {
      source: "save_num",
      reply: randomReply([
        `got it, saved ${saved.savedNum}`,
        `noted, ${saved.savedNum} is saved`,
        `saved: ${saved.savedNum}`,
      ]),
      memory: saved,
    };
  }

  const wordMatch = text.match(WORD_SAVE_RE);
  if (wordMatch) {
    const value = String(wordMatch[1] || wordMatch[2] || wordMatch[3] || wordMatch[4] || "").trim();
    if (!value) return null;
    const saved = writeUserMemory(guildId, userId, { savedWord: value, savedValue: value });
    return {
      source: "save_word",
      reply: randomReply([
        `noted, “${saved.savedWord}” is saved`,
        `got it, ${saved.savedWord} is in memory`,
        `saved the word: ${saved.savedWord}`,
      ]),
      memory: saved,
    };
  }

  const identityMatch = text.match(IDENTITY_SAVE_RE);
  if (identityMatch) {
    const value = String(identityMatch[1] || "").trim();
    if (!value) return null;
    const saved = writeUserMemory(guildId, userId, { identity: value });
    return {
      source: "save_identity",
      reply: randomReply([
        `got it, you’re ${saved.identity}`,
          `noted, you’re ${saved.identity}`,
        `understood, you are ${saved.identity}`,
      ]),
      memory: saved,
    };
  }

  const likesMatch = text.match(LIKES_SAVE_RE);
  if (likesMatch) {
    const value = String(likesMatch[1] || "").trim().replace(/[.!?]+$/, "");
    if (!value) return null;
    const saved = writeUserMemory(guildId, userId, { favoriteFood: value });
    return {
      source: "save_food",
      reply: randomReply([
        `got it, you like ${saved.favoriteFood}`,
        `noted, ${saved.favoriteFood} is your thing`,
        `saved: you like ${saved.favoriteFood}`,
      ]),
      memory: saved,
    };
  }

  if (NUM_ASK_RE.test(text)) {
    const current = memory && Object.keys(memory).length > 0 ? memory : readUserMemory(guildId, userId);
    const value = current?.savedNum;
    return {
      source: "ask_num",
      reply: value
        ? randomReply([`the number was ${value}`, `it was ${value}`, `saved number: ${value}`])
        : randomReply(["i don't have a number saved for you yet", "no number is saved for you yet"]),
      memory: current,
    };
  }

  if (WORD_ASK_RE.test(text)) {
    const current = memory && Object.keys(memory).length > 0 ? memory : readUserMemory(guildId, userId);
    const value = current?.savedWord || current?.savedValue;
    return {
      source: "ask_word",
      reply: value
        ? randomReply([`the word was ${value}`, `it was ${value}`, `saved word: ${value}`])
        : randomReply(["i don't have a word saved for you yet", "nothing word-like is saved for you yet"]),
      memory: current,
    };
  }

  if (IDENTITY_ASK_RE.test(text)) {
    const current = memory && Object.keys(memory).length > 0 ? memory : readUserMemory(guildId, userId);
    const value = current?.identity;
    return {
      source: "ask_identity",
      reply: value
        ? randomReply([`you are ${value}`, `you’re ${value}`, `last I knew, you were ${value}`])
        : randomReply(["I don't know who you are yet", "I don't have that saved yet"]),
      memory: current,
    };
  }

  if (LIKES_ASK_RE.test(text)) {
    const current = memory && Object.keys(memory).length > 0 ? memory : readUserMemory(guildId, userId);
    const value = current?.favoriteFood;
    return {
      source: "ask_food",
      reply: value
        ? randomReply([`you like ${value}`, `you’re into ${value}`, `your thing is ${value}`])
        : randomReply(["I don't know what you like to eat yet", "nothing food-related is saved for you yet"]),
      memory: current,
    };
  }

  return null;
}

function formatUserMemory(memory) {
  return buildUserMemoryContext(memory).replace(/^User memory context:\n/, "").trim();
}

function extractMemorySaveInstruction(text) {
  const raw = String(text || "");
  const match = raw.match(/MEMORY_SAVE\s*:\s*(\{[\s\S]*?\})/i);
  if (!match) return null;

  try {
    const parsed = JSON.parse(match[1]);
    if (!parsed || typeof parsed !== "object") return null;
    const type = String(parsed.type || parsed.kind || "").trim().toLowerCase();
    const value = parsed.value ?? parsed.val ?? parsed["favoriteFood"] ?? parsed["savedNum"] ?? parsed["savedWord"] ?? parsed["identity"] ?? null;
    if (!type || value === null || value === undefined || value === "") return null;
    return { type, value: String(value).trim() };
  } catch {
    return null;
  }
}

function applyMemorySaveInstruction(text, guildId, userId, sourceUserText = '') {
  const source = String(sourceUserText || '').trim();
  const explicitlyRequested = /\b(?:remember|save|note)\b/i.test(source)
    && !/\b(?:don't|dont|do not|never)\s+(?:remember|save|note)\b/i.test(source);
  if (!explicitlyRequested) return null;

  const instruction = extractMemorySaveInstruction(text);
  if (!instruction) return null;

  const { type, value } = instruction;
  const normalizedValue = String(value).trim().replace(/[.!?]+$/, "");
  if (!normalizedValue) return null;

  let nextMemory = null;
  if (type === "favoritefood" || type === "food" || type === "favorite_food") {
    nextMemory = writeUserMemory(guildId, userId, { favoriteFood: normalizedValue });
  } else if (type === "identity" || type === "name") {
    nextMemory = writeUserMemory(guildId, userId, { identity: normalizedValue });
  } else if (type === "savednum" || type === "number") {
    nextMemory = writeUserMemory(guildId, userId, { savedNum: normalizedValue });
  } else if (type === "savedword" || type === "word" || type === "value") {
    nextMemory = writeUserMemory(guildId, userId, { savedWord: normalizedValue, savedValue: normalizedValue });
  }

  if (!nextMemory) return null;
  return {
    source: "ai_memory_save",
    memory: nextMemory,
    value: normalizedValue,
  };
}

function stripMemorySaveInstruction(text) {
  return String(text || "").replace(/\s*MEMORY_SAVE\s*:\s*\{[\s\S]*?\}\s*/gi, "").trim();
}

module.exports = {
  readUserMemory,
  writeUserMemory,
  handleMemoryIntent,
  formatUserMemory,
  buildUserMemoryContext,
  extractMemorySaveInstruction,
  applyMemorySaveInstruction,
  stripMemorySaveInstruction,
  _private: { load, save, keyFor },
};
