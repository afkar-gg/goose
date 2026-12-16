const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const GRAPH_STATS_FILE = path.join(require('../src/services/dataDir'), 'graphStats.json');
const svc = require('../src/services/graphStatsService');

function withCleanStore(run) {
  const backup = fs.existsSync(GRAPH_STATS_FILE) ? fs.readFileSync(GRAPH_STATS_FILE, 'utf8') : null;
  try {
    fs.rmSync(GRAPH_STATS_FILE, { force: true });
    return run();
  } finally {
    if (backup === null) {
      fs.rmSync(GRAPH_STATS_FILE, { force: true });
    } else {
      fs.writeFileSync(GRAPH_STATS_FILE, backup, 'utf8');
    }
  }
}

test('dayKeyFrom formats a UTC calendar day', () => {
  assert.equal(svc.dayKeyFrom(Date.UTC(2026, 8, 25, 13, 30)), '2026-09-25');
});

test('recordGuildJoin and recordSuccessfulReply count into separate buckets', () => {
  withCleanStore(() => {
    svc.recordGuildJoin();
    svc.recordGuildJoin();
    svc.recordSuccessfulReply();

    const joins = svc.getDailySeries('joins', 7);
    const replies = svc.getDailySeries('replies', 7);

    assert.equal(joins.total, 2);
    assert.equal(replies.total, 1);
    assert.equal(joins.series[joins.series.length - 1].value, 2);
    assert.equal(replies.series[replies.series.length - 1].value, 1);
  });
});

test('series is dense and ends on the current day', () => {
  withCleanStore(() => {
    const stats = svc.getDailySeries('joins', 14);
    const today = svc.dayKeyFrom();

    assert.equal(stats.series.length, 14);
    assert.equal(stats.series[stats.series.length - 1].day, today);
    assert.equal(stats.total, 0);
    assert.equal(stats.series.every((p) => p.value === 0), true);
  });
});

test('window size is clamped to the supported range', () => {
  withCleanStore(() => {
    assert.equal(svc.getDailySeries('joins', 0).windowDays, 14);
    assert.equal(svc.getDailySeries('joins', -3).windowDays, 1);
    assert.equal(svc.getDailySeries('joins', 500).windowDays, 90);
    assert.equal(svc.getDailySeries('joins', 5).series.length, 5);
  });
});

test('corrupt store is treated as empty instead of throwing', () => {
  withCleanStore(() => {
    fs.mkdirSync(path.dirname(GRAPH_STATS_FILE), { recursive: true });
    fs.writeFileSync(GRAPH_STATS_FILE, '{ not json', 'utf8');

    const stats = svc.getDailySeries('joins', 7);

    assert.equal(stats.total, 0);
    assert.equal(svc.getAllTimeTotal('joins'), 0);
  });
});

test('hostile keys and values in the store are ignored', () => {
  withCleanStore(() => {
    fs.mkdirSync(path.dirname(GRAPH_STATS_FILE), { recursive: true });
    fs.writeFileSync(
      GRAPH_STATS_FILE,
      JSON.stringify({ joins: { '2026-09-25': '9', evil: 5, '2026-13-99': 3, '2026-09-24': -4 }, replies: [] }),
      'utf8',
    );

    const stats = svc.getDailySeries('joins', 7, Date.UTC(2026, 8, 25));

    assert.equal(stats.total, 9);
  });
});
