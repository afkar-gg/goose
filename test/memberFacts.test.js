const test = require('node:test');
const assert = require('node:assert/strict');

const {
  shouldIncludeAuthorFactsTarget,
  buildMemberFactsFallbackText,
  buildMemberFactsBlock,
  extractAskedMemberTargets,
  looksLikeMemberInfoDisclosureText,
  looksUnsafeMemberFactsText,
  isExplicitMemberFactsRequestText,
  isExplicitMemberPermissionRequestText,
} = require('../src/ai/memberFacts');

test('does not auto-include author when target is bot facts', () => {
  const include = shouldIncludeAuthorFactsTarget({
    enabled: true,
    wantsMemberFacts: true,
    askedMemberTargets: [{ id: 'bot1', lookupSource: 'bot' }],
  });

  assert.equal(include, false);
});

test('does not auto-include author when explicit mention target exists', () => {
  const include = shouldIncludeAuthorFactsTarget({
    enabled: true,
    wantsMemberFacts: true,
    askedMemberTargets: [{ id: 'u2', lookupSource: 'mention' }],
  });

  assert.equal(include, false);
});

test('keeps author include available for self-only target', () => {
  const include = shouldIncludeAuthorFactsTarget({
    enabled: true,
    wantsMemberFacts: true,
    askedMemberTargets: [{ id: 'u1', lookupSource: 'self' }],
  });

  assert.equal(include, true);
});

test('does not include author when there are no resolvable targets', () => {
  const include = shouldIncludeAuthorFactsTarget({
    enabled: true,
    wantsMemberFacts: true,
    askedMemberTargets: [{ id: '', lookupSource: 'not_found' }],
  });

  assert.equal(include, false);
});

test('member facts fallback removes id/tag metadata and defaults to roles-only summary', () => {
  const block = [
    'Member facts:',
    '- goose (id 123456789012345678) | tag goose#0001: roles helper, mod; perms admin no, manage guild yes',
  ].join('\n');

  const out = buildMemberFactsFallbackText(block);
  assert.match(out, /goose has roles helper, mod/i);
  assert.doesNotMatch(out, /key perms:/i);
  assert.doesNotMatch(out, /\(id\s+\d+/i);
  assert.doesNotMatch(out, /\|\s*tag\s+/i);
});

test('member facts fallback includes permissions when explicitly enabled', () => {
  const block = [
    'Member facts:',
    '- goose (id 123456789012345678) | tag goose#0001: roles helper, mod; perms admin no, manage guild yes',
  ].join('\n');

  const out = buildMemberFactsFallbackText(block, { includePermissions: true });
  assert.match(out, /goose has roles helper, mod/i);
  assert.match(out, /key perms: admin no, manage guild yes/i);
});

test('member facts fallback renders unresolved target conversationally', () => {
  const block = [
    'Member facts:',
    '- alex: multiple members match that name; use @mention or id',
  ].join('\n');

  const out = buildMemberFactsFallbackText(block);
  assert.match(out, /multiple members/i);
  assert.match(out, /@mention or id/i);
});

test('detects unsafe and public member info disclosure text', () => {
  assert.equal(looksUnsafeMemberFactsText('alex (id 123456789012345678) | tag alex#0001'), true);
  assert.equal(looksLikeMemberInfoDisclosureText('goose has roles helper, mod'), true);
  assert.equal(looksLikeMemberInfoDisclosureText('user id is 123456789012345678'), true);
  assert.equal(looksLikeMemberInfoDisclosureText('roles in software teams are useful'), false);
});

test('detects explicit permission-detail member requests', () => {
  assert.equal(isExplicitMemberPermissionRequestText('what perms does goose have'), true);
  assert.equal(isExplicitMemberPermissionRequestText('is goose admin or can timeout people?'), true);
  assert.equal(isExplicitMemberPermissionRequestText('what roles does goose have'), false);
});

test('detects explicit member-facts requests but ignores generic identity prompts', () => {
  assert.equal(isExplicitMemberFactsRequestText('what roles does goose have'), true);
  assert.equal(isExplicitMemberFactsRequestText('show goose display name and user id'), true);
  assert.equal(isExplicitMemberFactsRequestText('who is goose'), false);
  assert.equal(isExplicitMemberFactsRequestText('tell me about goose'), false);
});

test('ignores creative non-query prompts mentioning perms/roles', () => {
  assert.equal(isExplicitMemberPermissionRequestText('write a formal letter to ask for embed perms'), false);
  assert.equal(isExplicitMemberFactsRequestText('draft an email about roles and perms for goose'), false);
});

test('still detects explicit perms query with mention', () => {
  assert.equal(isExplicitMemberPermissionRequestText('can @goose manage guild and ban?'), true);
});

test('ignores creative non-query prompts mentioning perms', () => {
  assert.equal(isExplicitMemberPermissionRequestText('write a formal letter to ask for embed perms'), false);
  assert.equal(isExplicitMemberFactsRequestText('draft an email about roles and perms for goose'), false);
});

test('still detects explicit perms query with mention', () => {
  assert.equal(isExplicitMemberPermissionRequestText('can @goose manage guild and ban?'), true);
});

test('detects who is with explicit mention or id as member facts request', () => {
  assert.equal(isExplicitMemberFactsRequestText('who is <@123456789012345678>'), true);
  assert.equal(isExplicitMemberFactsRequestText("who's <@123456789012345678>?"), true);
  assert.equal(isExplicitMemberFactsRequestText('tell me about <@123456789012345678>'), true);
  assert.equal(isExplicitMemberFactsRequestText('who is 123456789012345678'), true);
  assert.equal(isExplicitMemberFactsRequestText('<@123456789012345678>'), true);
  assert.equal(isExplicitMemberFactsRequestText('info on <@123456789012345678>'), true);
  assert.equal(isExplicitMemberFactsRequestText('check <@123456789012345678>'), true);
  assert.equal(isExplicitMemberFactsRequestText('is <@123456789012345678> mod'), true);
  assert.equal(isExplicitMemberFactsRequestText('<@123456789012345678>?'), true);
});

test('extractAskedMemberTargets extracts mentions and snowflakes correctly', async () => {
  const targets = await extractAskedMemberTargets({
    content: 'who is <@123456789012345678> and 987654321098765432?',
  });

  assert.equal(targets.length, 2);
  assert.equal(targets[0].id, '123456789012345678');
  assert.equal(targets[0].lookupSource, 'mention');
  assert.equal(targets[1].id, '987654321098765432');
  assert.equal(targets[1].lookupSource, 'id');
});

test('extractAskedMemberTargets excludes bot ID from extracted targets', async () => {
  const targets = await extractAskedMemberTargets({
    content: '<@999999999999999999> who is <@123456789012345678>',
    client: { user: { id: '999999999999999999' } },
  });

  assert.equal(targets.length, 1);
  assert.equal(targets[0].id, '123456789012345678');
});

test('buildMemberFactsBlock formats member facts and filters @everyone / spam roles', async () => {
  const mockGuild = {
    id: 'g1',
    members: {
      fetch: async (id) => ({
        id,
        displayName: 'GooseMaster',
        user: { username: 'goosemaster', tag: 'goosemaster#0001' },
        roles: {
          cache: new Map([
            ['g1', { id: 'g1', name: '@everyone', position: 0 }],
            ['r1', { id: 'r1', name: 'Admin', position: 10 }],
            ['r2', { id: 'r2', name: 'Moderator', position: 8 }],
            ['r3', { id: 'r3', name: 'VIP', position: 5 }],
            ['r4', { id: 'r4', name: 'Level 50', position: 2 }],
            ['r5', { id: 'r5', name: 'Color Red', position: 1 }],
          ]),
        },
        permissions: {
          has: (perm) => perm === 'Administrator' || perm === 'ManageGuild',
        },
      }),
    },
  };

  const block = await buildMemberFactsBlock(mockGuild, [{ id: '123456789012345678', lookupSource: 'mention' }]);
  assert.match(block, /Member facts:/);
  assert.match(block, /GooseMaster \(id 123456789012345678\)/);
  assert.match(block, /roles Admin, Moderator, VIP/);
  assert.doesNotMatch(block, /@everyone/);
  assert.match(block, /admin yes, manage guild yes, manage messages no/);
});
