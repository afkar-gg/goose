const test = require('node:test');
const assert = require('node:assert/strict');
const { MessageFlags } = require('discord.js');

const {
  buildServerInventoryPanelPayload,
  sortGuilds,
  filterGuilds,
  SORT_OPTIONS,
} = require('../src/services/serverInventoryPanelService');
const { createInteractionCreateHandler } = require('../src/discord/interactionCreateHandler');

const mockGuilds = [
  { id: '100000000000000001', name: 'Alpha Guild', memberCount: 150, joinedTimestamp: 1700000000000 },
  { id: '200000000000000002', name: 'Zeta Guild', memberCount: 5000, joinedTimestamp: 1600000000000 },
  { id: '300000000000000003', name: 'Beta Server', memberCount: 30, joinedTimestamp: 1750000000000 },
  { id: '400000000000000004', name: 'Gamma Community', memberCount: 800, joinedTimestamp: 1650000000000 },
];

test('buildServerInventoryPanelPayload builds Discord Component v2 container with correct structure', () => {
  const payload = buildServerInventoryPanelPayload({
    guildsList: mockGuilds,
    panelId: 'test_panel_1',
    page: 1,
    selectedSort: 'recently_joined',
    itemsPerPage: 2,
  });

  assert.equal(payload.flags, MessageFlags.IsComponentsV2);
  assert.ok(payload.components && payload.components.length === 1);

  const containerJson = payload.components[0].toJSON();
  assert.equal(containerJson.type, 17); // ContainerBuilder

  const textComponents = containerJson.components.filter((c) => c.type === 10);
  assert.ok(textComponents.length >= 2);

  // Header text
  assert.match(textComponents[0].content, /## Server Inventory/);
  assert.match(textComponents[0].content, /Total Servers:\*\* 4/);
  assert.match(textComponents[0].content, /Page:\*\* 1\/2/);

  // Action rows
  const actionRows = containerJson.components.filter((c) => c.type === 1);
  assert.equal(actionRows.length, 2);

  // Row 1: Sort selector
  const sortMenu = actionRows[0].components[0];
  assert.equal(sortMenu.custom_id, 'serverinv_sort:test_panel_1');
  assert.equal(sortMenu.options.length, SORT_OPTIONS.length);

  // Row 2: Buttons
  const buttons = actionRows[1].components;
  const prevBtn = buttons.find((b) => b.custom_id?.startsWith('serverinv_page:test_panel_1:0'));
  const nextBtn = buttons.find((b) => b.custom_id?.startsWith('serverinv_page:test_panel_1:2'));
  const searchBtn = buttons.find((b) => b.custom_id === 'serverinv_search:test_panel_1');
  const refreshBtn = buttons.find((b) => b.custom_id === 'serverinv_refresh:test_panel_1');

  assert.ok(prevBtn);
  assert.equal(prevBtn.disabled, true); // on page 1, prev is disabled
  assert.ok(nextBtn);
  assert.equal(nextBtn.disabled, false);
  assert.ok(searchBtn);
  assert.ok(refreshBtn);
});

test('sortGuilds sorts guilds by various criteria accurately', () => {
  // Recently joined (descending joinedTimestamp)
  const byRecent = sortGuilds(mockGuilds, 'recently_joined');
  assert.equal(byRecent[0].name, 'Beta Server'); // 1750000000000
  assert.equal(byRecent[byRecent.length - 1].name, 'Zeta Guild'); // 1600000000000

  // Oldest joined (ascending joinedTimestamp)
  const byOldest = sortGuilds(mockGuilds, 'oldest_joined');
  assert.equal(byOldest[0].name, 'Zeta Guild');
  assert.equal(byOldest[byOldest.length - 1].name, 'Beta Server');

  // Member count descending
  const byMembersDesc = sortGuilds(mockGuilds, 'member_count_desc');
  assert.equal(byMembersDesc[0].name, 'Zeta Guild'); // 5000
  assert.equal(byMembersDesc[byMembersDesc.length - 1].name, 'Beta Server'); // 30

  // Member count ascending
  const byMembersAsc = sortGuilds(mockGuilds, 'member_count_asc');
  assert.equal(byMembersAsc[0].name, 'Beta Server'); // 30
  assert.equal(byMembersAsc[byMembersAsc.length - 1].name, 'Zeta Guild'); // 5000

  // Alphabetical A-Z
  const byAlphaAsc = sortGuilds(mockGuilds, 'name_asc');
  assert.equal(byAlphaAsc[0].name, 'Alpha Guild');
  assert.equal(byAlphaAsc[byAlphaAsc.length - 1].name, 'Zeta Guild');

  // Alphabetical Z-A
  const byAlphaDesc = sortGuilds(mockGuilds, 'name_desc');
  assert.equal(byAlphaDesc[0].name, 'Zeta Guild');
  assert.equal(byAlphaDesc[byAlphaDesc.length - 1].name, 'Alpha Guild');
});

test('filterGuilds searches by name and snowflake ID', () => {
  const matchBeta = filterGuilds(mockGuilds, 'beta');
  assert.equal(matchBeta.length, 1);
  assert.equal(matchBeta[0].name, 'Beta Server');

  const matchId = filterGuilds(mockGuilds, '300000000000000003');
  assert.equal(matchId.length, 1);
  assert.equal(matchId[0].name, 'Beta Server');

  const matchPartialId = filterGuilds(mockGuilds, '400000');
  assert.equal(matchPartialId.length, 1);
  assert.equal(matchPartialId[0].name, 'Gamma Community');

  const noMatch = filterGuilds(mockGuilds, 'nonexistent');
  assert.equal(noMatch.length, 0);
});

test('buildServerInventoryPanelPayload shows clear button and empty notice on no match', () => {
  const payload = buildServerInventoryPanelPayload({
    guildsList: mockGuilds,
    panelId: 'test_panel_empty',
    page: 1,
    searchQuery: 'nonexistent',
  });

  const containerJson = payload.components[0].toJSON();
  const textComponents = containerJson.components.filter((c) => c.type === 10);
  assert.match(textComponents[1].content, /No servers found matching/);

  const actionRows = containerJson.components.filter((c) => c.type === 1);
  const buttons = actionRows[1].components;
  const clearBtn = buttons.find((b) => b.custom_id === 'serverinv_clear_search:test_panel_empty');
  assert.ok(clearBtn);
});

test('interactionCreateHandler handles serverinv pagination, sorting, search and clear', async () => {
  const pendingServerInventoryPanels = new Map();
  const panelId = 'panel_123';
  pendingServerInventoryPanels.set(panelId, {
    ownerId: 'creator1',
    createdAt: Date.now(),
    page: 1,
    selectedSort: 'recently_joined',
    searchQuery: '',
  });

  const mockClient = {
    guilds: {
      cache: new Map(mockGuilds.map((g) => [g.id, g])),
      fetch: async () => null,
    },
  };

  let updatedPayload = null;
  let shownModal = null;

  const handler = createInteractionCreateHandler({
    pendingServerInventoryPanels,
    client: mockClient,
    config: { creatorWhitelistUserIds: ['creator1'] },
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {},
  });

  // 1. Pagination button: next page
  await handler({
    isButton: () => true,
    isChatInputCommand: () => false,
    customId: `serverinv_page:${panelId}:2`,
    user: { id: 'creator1' },
    update: async (p) => { updatedPayload = p; },
  });
  assert.equal(pendingServerInventoryPanels.get(panelId).page, 2);
  assert.ok(updatedPayload);

  // 2. Sort dropdown selection
  await handler({
    isStringSelectMenu: () => true,
    isButton: () => false,
    isChatInputCommand: () => false,
    customId: `serverinv_sort:${panelId}`,
    values: ['member_count_desc'],
    user: { id: 'creator1' },
    update: async (p) => { updatedPayload = p; },
  });
  assert.equal(pendingServerInventoryPanels.get(panelId).selectedSort, 'member_count_desc');
  assert.equal(pendingServerInventoryPanels.get(panelId).page, 1);

  // 3. Search button opens modal
  await handler({
    isButton: () => true,
    isChatInputCommand: () => false,
    customId: `serverinv_search:${panelId}`,
    user: { id: 'creator1' },
    showModal: async (m) => { shownModal = m; },
  });
  assert.ok(shownModal);
  assert.equal(shownModal.data.custom_id, `serverinv_search_modal:${panelId}`);

  // 4. Modal submit applies search query
  await handler({
    isModalSubmit: () => true,
    isButton: () => false,
    isChatInputCommand: () => false,
    customId: `serverinv_search_modal:${panelId}`,
    user: { id: 'creator1' },
    fields: {
      getTextInputValue: (fieldId) => (fieldId === 'query' ? 'Alpha' : ''),
    },
    update: async (p) => { updatedPayload = p; },
  });
  assert.equal(pendingServerInventoryPanels.get(panelId).searchQuery, 'Alpha');
  assert.equal(pendingServerInventoryPanels.get(panelId).page, 1);

  // 5. Clear search resets query
  await handler({
    isButton: () => true,
    isChatInputCommand: () => false,
    customId: `serverinv_clear_search:${panelId}`,
    user: { id: 'creator1' },
    update: async (p) => { updatedPayload = p; },
  });
  assert.equal(pendingServerInventoryPanels.get(panelId).searchQuery, '');

  // 6. Refresh button
  await handler({
    isButton: () => true,
    isChatInputCommand: () => false,
    customId: `serverinv_refresh:${panelId}`,
    user: { id: 'creator1' },
    update: async (p) => { updatedPayload = p; },
  });
  assert.ok(updatedPayload);
});
