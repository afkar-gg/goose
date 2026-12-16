const test = require('node:test');
const assert = require('node:assert/strict');

const { createReadyHandler } = require('../src/discord/readyLifecycle');

test('ready lifecycle schedules startup tasks and nudges stuck ai requests', async () => {
  const originalSetInterval = global.setInterval;
  const originalSetTimeout = global.setTimeout;

  const intervals = [];
  const timeouts = [];

  global.setInterval = (fn, ms) => {
    intervals.push({ fn, ms });
    return intervals.length;
  };
  global.setTimeout = (fn, ms) => {
    timeouts.push({ fn, ms });
    return timeouts.length;
  };

  try {
    const aiInFlight = new Map();
    aiInFlight.set('m1', {
      message: { channel: { id: 'c1' } },
      startedAt: Date.now() - 20_000,
      nudged: false,
      isLightChat: false,
    });

    let safeReplyCalls = 0;
    let setPresenceCalls = 0;
    let pruneTrackerCalls = 0;
    let pruneFactsCalls = 0;
    let slashCalls = 0;
    let tempBanCalls = 0;

    const onReady = createReadyHandler({
      client: { user: { tag: 'bot#1' } },
      aiInFlight,
      safeReply: async () => {
        safeReplyCalls += 1;
      },
      allowedMentionsSafe: () => ({}),
      setNextPresence: () => {
        setPresenceCalls += 1;
      },
      pendingApiListPanels: new Map(),
      API_LIST_PANEL_TTL_MS: 30_000,
      GROQ_KEY_QUEUE_POLL_MS: 120_000,
      HF_KEY_QUEUE_POLL_MS: 120_000,
      pollGroqKeyQueue: () => {},
      pollHfKeyQueue: () => {},
      replyTargetTracker: {
        prune: () => {
          pruneTrackerCalls += 1;
        },
      },
      pruneMemberFactsCache: () => {
        pruneFactsCalls += 1;
      },
      registerSlashCommands: async () => {
        slashCalls += 1;
      },
      TOKEN: 'token',
      slashCommands: [{ name: 'ping' }],
      processExpiredTempBans: async () => {
        tempBanCalls += 1;
      },
    });

    await onReady();

    assert.equal(slashCalls, 1);
    assert.equal(tempBanCalls, 1);
    assert.equal(setPresenceCalls, 1);

    const timeoutMsList = timeouts.map((entry) => entry.ms);
    assert.equal(timeoutMsList.includes(2000), true);
    assert.equal(timeoutMsList.includes(2500), true);

    assert.equal(intervals.length >= 5, true);

    await intervals[0].fn();
    assert.equal(safeReplyCalls, 1);
    assert.equal(aiInFlight.get('m1').nudged, true);

    const housekeeping = intervals.find((entry) => entry.ms === 60_000);
    housekeeping.fn();
    assert.equal(pruneTrackerCalls, 1);
    assert.equal(pruneFactsCalls, 1);
  } finally {
    global.setInterval = originalSetInterval;
    global.setTimeout = originalSetTimeout;
  }
});

test('pruneRateLimitBuckets purges expired timestamps and empty user buckets', () => {
  const { _private } = require('../src/bot');
  const { pruneRateLimitBuckets } = _private;

  const now = Date.now();
  const buckets = new Map();
  buckets.set('user_active', [now - 10_000, now - 5_000]);
  buckets.set('user_expired', [now - 120_000, now - 90_000]);
  buckets.set('user_mixed', [now - 100_000, now - 2_000]);

  pruneRateLimitBuckets(buckets, 60_000);

  assert.equal(buckets.has('user_active'), true);
  assert.equal(buckets.get('user_active').length, 2);

  assert.equal(buckets.has('user_expired'), false);

  assert.equal(buckets.has('user_mixed'), true);
  assert.equal(buckets.get('user_mixed').length, 1);
});

test('pruneProviderOutages removes stale guild outages', () => {
  const { _private } = require('../src/bot');
  const { pruneProviderOutages } = _private;

  const now = Date.now();
  const outages = new Map();
  outages.set('guild_recent', { replyCount: 2, lastUpdated: now - 30_000 });
  outages.set('guild_stale', { replyCount: 3, lastUpdated: now - 600_000 });

  pruneProviderOutages(outages, 300_000);

  assert.equal(outages.has('guild_recent'), true);
  assert.equal(outages.has('guild_stale'), false);
});


test('a second ready clears the previous timers instead of stacking them', async () => {
  const originals = {
    setInterval: global.setInterval,
    setTimeout: global.setTimeout,
    clearInterval: global.clearInterval,
    clearTimeout: global.clearTimeout,
  };
  const active = new Set();
  let nextId = 0;
  global.setInterval = () => { nextId += 1; active.add(nextId); return nextId; };
  global.setTimeout = () => { nextId += 1; active.add(nextId); return nextId; };
  global.clearInterval = (id) => active.delete(id);
  global.clearTimeout = (id) => active.delete(id);

  try {
    const onReady = createReadyHandler({
      client: { user: { tag: 'bot#1' } },
      aiInFlight: new Map(),
      safeReply: async () => {},
      allowedMentionsSafe: () => ({}),
      setNextPresence: () => {},
      pollGroqKeyQueue: () => {},
      pollHfKeyQueue: () => {},
      registerSlashCommands: async () => {},
    });

    await onReady();
    const afterFirst = active.size;
    await onReady();
    assert.equal(active.size, afterFirst);
  } finally {
    Object.assign(global, originals);
  }
});

test('ai watchdog skips a tick while the previous nudge is still sending', async () => {
  const originalSetInterval = global.setInterval;
  const intervals = [];
  global.setInterval = (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; };
  const originalSetTimeout = global.setTimeout;
  global.setTimeout = () => 0;

  try {
    let release;
    let sends = 0;
    const aiInFlight = new Map([
      ['m1', { message: { channel: {} }, startedAt: Date.now() - 20_000 }],
      ['m2', { message: { channel: {} }, startedAt: Date.now() - 20_000 }],
    ]);
    const onReady = createReadyHandler({
      client: { user: { tag: 'bot#1' } },
      aiInFlight,
      safeReply: () => {
        sends += 1;
        return sends === 1 ? new Promise((resolve) => { release = resolve; }) : Promise.resolve();
      },
      allowedMentionsSafe: () => ({}),
      setNextPresence: () => {},
      pollGroqKeyQueue: () => {},
      pollHfKeyQueue: () => {},
      registerSlashCommands: async () => {},
    });
    await onReady();

    const watchdog = intervals.find((entry) => entry.ms === 1000).fn;
    const firstTick = watchdog();
    await watchdog();
    assert.equal(sends, 1);
    release();
    await firstTick;
  } finally {
    global.setInterval = originalSetInterval;
    global.setTimeout = originalSetTimeout;
  }
});
