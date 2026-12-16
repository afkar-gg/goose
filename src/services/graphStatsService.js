const fs = require("fs");
const path = require("path");

const DATA_DIR = require('./dataDir');
const GRAPH_STATS_FILE = path.join(DATA_DIR, "graphStats.json");
const DEFAULT_WINDOW_DAYS = 14;
const MAX_WINDOW_DAYS = 90;

function dayKeyFrom(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function readStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(GRAPH_STATS_FILE, "utf8"));
    const out = { joins: {}, replies: {} };
    for (const kind of ["joins", "replies"]) {
      const bucket = parsed?.[kind];
      if (bucket && typeof bucket === "object" && !Array.isArray(bucket)) {
        for (const [key, value] of Object.entries(bucket)) {
          const n = Number(value);
          if (/^\d{4}-\d{2}-\d{2}$/.test(key) && Number.isFinite(n) && n > 0) {
            out[kind][key] = Math.floor(n);
          }
        }
      }
    }
    return out;
  } catch {
    return { joins: {}, replies: {} };
  }
}

function writeStore(store) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(GRAPH_STATS_FILE, JSON.stringify(store, null, 2), "utf8");
    return true;
  } catch {
    return false;
  }
}

function bump(kind, now = Date.now()) {
  const key = kind === "replies" ? "replies" : "joins";
  const store = readStore();
  const day = dayKeyFrom(now);
  store[key][day] = Math.max(0, Number(store[key][day] || 0)) + 1;
  writeStore(store);
  return store[key][day];
}

function recordGuildJoin(now = Date.now()) {
  return bump("joins", now);
}

function recordSuccessfulReply(now = Date.now()) {
  return bump("replies", now);
}

// Charting needs a dense series, so missing days are filled with zero instead of
// being skipped, otherwise the x axis would lie about the timeline.
function getDailySeries(kind, days = DEFAULT_WINDOW_DAYS, now = Date.now()) {
  const key = kind === "replies" ? "replies" : "joins";
  const window = Math.min(MAX_WINDOW_DAYS, Math.max(1, Math.floor(Number(days) || DEFAULT_WINDOW_DAYS)));
  const store = readStore();
  const end = new Date(now);
  const series = [];

  for (let offset = window - 1; offset >= 0; offset -= 1) {
    const d = new Date(end.getTime() - offset * 86400000);
    const day = dayKeyFrom(d.getTime());
    series.push({ day, value: Math.max(0, Number(store[key][day] || 0)) });
  }

  const total = series.reduce((sum, point) => sum + point.value, 0);
  return {
    kind: key,
    series,
    total,
    peak: series.reduce((best, p) => (p.value > best.value ? p : best), series[0] || { day: "", value: 0 }),
    windowDays: window,
  };
}

function getAllTimeTotal(kind) {
  const key = kind === "replies" ? "replies" : "joins";
  const store = readStore();
  return Object.values(store[key]).reduce((sum, n) => sum + Number(n || 0), 0);
}

module.exports = {
  GRAPH_STATS_FILE,
  DEFAULT_WINDOW_DAYS,
  recordGuildJoin,
  recordSuccessfulReply,
  getDailySeries,
  getAllTimeTotal,
  dayKeyFrom,
};
