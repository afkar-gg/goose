const test = require('node:test');
const assert = require('node:assert/strict');
const { formatCpuTime, getCpuUsagePercent } = require('../src/utils/time');
const { hasEmbedLinksPermission } = require('../src/utils/permissions');

test('formatCpuTime converts microseconds to human-readable units', () => {
  assert.equal(formatCpuTime(500000), '500.0 ms');
  assert.equal(formatCpuTime(999000), '999.0 ms');
  assert.equal(formatCpuTime(1000000), '1.0 s');
  assert.equal(formatCpuTime(671678800), '671.7 s');
  assert.equal(formatCpuTime(59839000), '59.8 s');
});

test('getCpuUsagePercent calculates user, system, and total CPU percentages', () => {
  // 60 seconds of CPU user time, 6 seconds of CPU system time over 600 seconds uptime
  const sampleCpu = { user: 60_000_000, system: 6_000_000 };
  const res = getCpuUsagePercent(sampleCpu, 600);

  assert.equal(res.userPercent, '10.0%');
  assert.equal(res.systemPercent, '1.0%');
  assert.equal(res.totalPercent, '11.0%');

  // Handle 0 or invalid uptime gracefully
  const zeroRes = getCpuUsagePercent(sampleCpu, 0);
  assert.equal(zeroRes.totalPercent, '0.0%');
});

test('hasEmbedLinksPermission correctly evaluates channel permissions', () => {
  // DM or missing channel should return true
  assert.equal(hasEmbedLinksPermission(null), true);
  assert.equal(hasEmbedLinksPermission({}), true);

  // Guild channel with permission
  const channelWithPerm = {
    guild: { members: { me: { id: 'bot' } } },
    permissionsFor: () => ({
      has: (flag) => flag === 'EmbedLinks' || flag === 1024n || flag === 'Administrator' || flag === 8n,
    }),
  };
  assert.equal(hasEmbedLinksPermission(channelWithPerm), true);

  // Guild channel missing permission
  const channelWithoutPerm = {
    guild: { members: { me: { id: 'bot' } } },
    permissionsFor: () => ({
      has: () => false,
    }),
  };
  assert.equal(hasEmbedLinksPermission(channelWithoutPerm), false);
});
