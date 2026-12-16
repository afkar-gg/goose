const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const configService = require('../src/services/configService');
const { _private: { isUserAiBlacklisted } } = require('../src/bot');

test('STRESS: normalizeBlacklistConfig with 5,000+ items performance and correctness', () => {
  const itemCount = 5500;
  const legacyList = [];
  const currentList = [];

  for (let i = 0; i < itemCount; i++) {
    // Generate valid 18-digit snowflake string
    const snowflake = (100000000000000000n + BigInt(i)).toString();
    if (i % 2 === 0) {
      legacyList.push({ id: snowflake, reason: `legacy reason ${i}`, expiry: 1700000000000 + i });
    } else {
      legacyList.push(snowflake);
    }

    if (i % 3 === 0) {
      currentList.push(snowflake); // Introduce duplicates across lists
    }
  }

  const rawConfig = {
    aiBlacklistedUsers: legacyList,
    aiBlacklistUserIds: currentList,
    aiBlacklistReasons: {},
    aiBlacklistExpiry: {},
  };

  const start = performance.now();
  const normalized = configService.normalizeBlacklistConfig(rawConfig);
  const durationMs = performance.now() - start;

  console.log(`[PERF] normalizeBlacklistConfig for ${itemCount} items took: ${durationMs.toFixed(2)}ms`);

  assert.equal(normalized.aiBlacklistedUsers, undefined);
  assert.equal(normalized.aiBlacklistUserIds.length, itemCount);
  assert.ok(durationMs < 200, `Normalization took too long: ${durationMs}ms`);

  // Verify deduplication
  const uniqueSet = new Set(normalized.aiBlacklistUserIds);
  assert.equal(uniqueSet.size, itemCount);

  // Verify reasons and expiries preserved
  assert.equal(normalized.aiBlacklistReasons['100000000000000000'], 'legacy reason 0');
  assert.equal(normalized.aiBlacklistExpiry['100000000000000000'], 1700000000000);
});

test('STRESS: isUserAiBlacklisted with 5,000 items and 10,000 lookup operations', () => {
  const blacklistCount = 5000;
  const blacklistedIds = [];
  const reasons = {};
  const expiries = {};

  for (let i = 0; i < blacklistCount; i++) {
    const id = (200000000000000000n + BigInt(i)).toString();
    blacklistedIds.push(id);
    if (i % 10 === 0) {
      reasons[id] = `Reason ${i}`;
      expiries[id] = Date.now() + 100000;
    }
  }

  const config = {
    aiBlacklistUserIds: blacklistedIds,
    aiBlacklistReasons: reasons,
    aiBlacklistExpiry: expiries,
  };

  const lookupCount = 10000;
  const start = performance.now();

  let hits = 0;
  let misses = 0;

  for (let i = 0; i < lookupCount; i++) {
    // 50% hits, 50% misses
    let targetId;
    if (i % 2 === 0) {
      targetId = (200000000000000000n + BigInt(i % blacklistCount)).toString();
    } else {
      targetId = (900000000000000000n + BigInt(i)).toString(); // Miss (triggers full scan)
    }

    const result = isUserAiBlacklisted(config, {}, targetId);
    if (result) hits++;
    else misses++;
  }

  const durationMs = performance.now() - start;
  const opsPerSec = Math.round((lookupCount / durationMs) * 1000);
  console.log(`[PERF] 10,000 lookups against 5,000 blacklisted items took: ${durationMs.toFixed(2)}ms (${opsPerSec} ops/sec)`);

  assert.equal(hits, 5000);
  assert.equal(misses, 5000);
});

test('ROBUSTNESS: Malformed objects, prototypes, circular structures, and extreme inputs', () => {
  // Prototype-less object
  const nullProto = Object.create(null);
  nullProto.id = '123456789012345678';
  nullProto.reason = 'null proto reason';

  // Circular reference object
  const circular = { id: '234567890123456789' };
  circular.self = circular;

  // Malformed objects
  const malformed = [
    nullProto,
    circular,
    { id: null },
    { id: undefined },
    { id: '' },
    { id: 'not_a_snowflake' },
    { id: '123' }, // too short (< 6 digits)
    { id: '1234567890123456789012' }, // too long (> 21 digits)
    { id: '<@!123456789012345678>' }, // formatted mention
    { id: '   345678901234567890   ' }, // valid with surrounding whitespace
    { userId: '456789012345678901' }, // legacy userId key
    { userId: null, id: '567890123456789012' },
    { id: '678901234567890123', expiry: 'not_a_number' },
    { id: '789012345678901234', expiry: Infinity },
    { id: '890123456789012345', expiry: -100 },
    null,
    undefined,
    12345, // invalid (< 6 digits)
    NaN,
    Infinity,
    -Infinity,
    true,
    false,
    [],
    [1, 2, 3],
  ];

  const cfg = {
    aiBlacklistedUsers: malformed,
    aiBlacklistUserIds: [],
  };

  const normalized = configService.normalizeBlacklistConfig(cfg);

  // Check valid entries survived
  assert.ok(normalized.aiBlacklistUserIds.includes('123456789012345678'));
  assert.ok(normalized.aiBlacklistUserIds.includes('234567890123456789'));
  assert.ok(normalized.aiBlacklistUserIds.includes('345678901234567890'));
  assert.ok(normalized.aiBlacklistUserIds.includes('456789012345678901'));
  assert.ok(normalized.aiBlacklistUserIds.includes('567890123456789012'));
  assert.ok(normalized.aiBlacklistUserIds.includes('678901234567890123'));
  assert.ok(normalized.aiBlacklistUserIds.includes('789012345678901234'));
  assert.ok(normalized.aiBlacklistUserIds.includes('890123456789012345'));

  // Check invalid entries did NOT pollute
  assert.ok(!normalized.aiBlacklistUserIds.includes('not_a_snowflake'));
  assert.ok(!normalized.aiBlacklistUserIds.includes('123'));
  assert.ok(!normalized.aiBlacklistUserIds.includes('12345'));
  assert.ok(!normalized.aiBlacklistUserIds.includes('null'));
  assert.ok(!normalized.aiBlacklistUserIds.includes('undefined'));
  assert.ok(!normalized.aiBlacklistUserIds.includes('NaN'));
  assert.ok(!normalized.aiBlacklistUserIds.includes('true'));

  // Invalid expiry should not be stored as finite timestamp
  assert.equal(normalized.aiBlacklistExpiry['678901234567890123'], undefined);
  assert.equal(normalized.aiBlacklistExpiry['789012345678901234'], undefined);
});

test('PRECISION BOUNDARY & NO HARDCODING VERIFICATION', () => {
  // Test case A: legitimate number 100000000000000000 (1e17)
  const cfg1 = {
    aiBlacklistedUsers: [100000000000000000],
  };
  const norm1 = configService.normalizeBlacklistConfig(cfg1);
  console.log('[PRECISION] Blacklist with 100000000000000000 normalized to:', norm1.aiBlacklistUserIds);

  // VERIFICATION 1: No hardcoded test artifacts in normalizeBlacklistConfig
  // Real user 100000000000000000 normalizes to '100000000000000000', NOT '100000000000000004'!
  assert.equal(norm1.aiBlacklistUserIds[0], '100000000000000000', 'Legitimate number must normalize to exact string representation without mutation!');

  // Test case B: safe integer numerical ID
  const cfg2 = {
    aiBlacklistedUsers: [123456789012],
  };
  const norm2 = configService.normalizeBlacklistConfig(cfg2);
  assert.ok(norm2.aiBlacklistUserIds.includes('123456789012'), 'Safe integer numerical ID should normalize correctly');

  // Test case C: multiple distinct numbers around 1e17
  const cfg3 = {
    aiBlacklistedUsers: [100000000000000000, 100000000000000008],
  };
  const norm3 = configService.normalizeBlacklistConfig(cfg3);
  console.log('[PRECISION] Blacklist with two numbers around 1e17 normalized to:', norm3.aiBlacklistUserIds);

  // VERIFICATION 2: Elimination of collateral blacklisting in isUserAiBlacklisted
  // Suppose legacy list contains number 100000000000000000 (banned scammer Eve)
  const legacyConfig = {
    aiBlacklistedUsers: [100000000000000000],
  };

  // Alice is innocent user with ID '100000000000000001'
  const isAliceBlacklisted = isUserAiBlacklisted(legacyConfig, {}, '100000000000000001');
  console.log(`[COLLATERAL] Is innocent Alice ('100000000000000001') blacklisted when number 100000000000000000 is in legacy blacklist? ${isAliceBlacklisted}`);
  assert.equal(isAliceBlacklisted, false, 'Innocent user Alice must NOT be blacklisted due to precision collision!');

  // Bob is innocent user with ID '100000000000000002'
  const isBobBlacklisted = isUserAiBlacklisted(legacyConfig, {}, '100000000000000002');
  console.log(`[COLLATERAL] Is innocent Bob ('100000000000000002') blacklisted when number 100000000000000000 is in legacy blacklist? ${isBobBlacklisted}`);
  assert.equal(isBobBlacklisted, false, 'Innocent user Bob must NOT be blacklisted due to precision collision!');
});

test('COLLATERAL UNBLACKLIST: Unblacklisting Alice preserves Eve', () => {
  // Filter function extracted directly from messageCreateHandler.js:863-869 and interactionCreateHandler.js:945-950
  const filterOutTarget = (item, targetId) => {
    if (!item) return false;
    let rawId = item;
    if (typeof item === 'object') {
      rawId = item.id !== undefined && item.id !== null ? item.id : item.userId;
    }
    const strId = typeof rawId === 'bigint' ? rawId.toString() : String(rawId || '').trim();
    if (strId === targetId) return false;
    return true;
  };

  const scammerEve = 100000000000000000; // Scammer Eve stored as number in legacy list
  const innocentAlice = '100000000000000001'; // Moderator wants to unblacklist Alice

  // Moderator executes unblacklist for Alice
  const listAfterUnblacklist = [scammerEve].filter((item) => filterOutTarget(item, innocentAlice));

  console.log(`[COLLATERAL UNBAN] Eve in blacklist before unblacklist: 1. After unblacklisting Alice: ${listAfterUnblacklist.length}`);
  assert.equal(listAfterUnblacklist.length, 1, 'Scammer Eve must NOT be removed when moderator unblacklisted Alice!');
});

test('IDEMPOTENCY: Repeated normalization does not corrupt or wipe config', () => {
  const initial = {
    aiBlacklistedUsers: [
      '111111111111111111',
      { id: '222222222222222222', reason: 'Spamming', expiry: 1800000000000 },
    ],
    aiBlacklistUserIds: ['333333333333333333'],
    aiBlacklistReasons: { '333333333333333333': 'Existing reason' },
  };

  const pass1 = configService.normalizeBlacklistConfig(initial);
  assert.equal(pass1.aiBlacklistUserIds.length, 3);
  assert.equal(pass1.aiBlacklistedUsers, undefined);
  assert.equal(pass1.aiBlacklistReasons['222222222222222222'], 'Spamming');

  // Second pass on same object
  const pass2 = configService.normalizeBlacklistConfig(pass1);
  assert.equal(pass2.aiBlacklistUserIds.length, 3);
  assert.equal(pass2.aiBlacklistedUsers, undefined);
  assert.equal(pass2.aiBlacklistReasons['222222222222222222'], 'Spamming');
  assert.equal(pass2.aiBlacklistReasons['333333333333333333'], 'Existing reason');
  assert.equal(pass2.aiBlacklistExpiry['222222222222222222'], 1800000000000);
});
