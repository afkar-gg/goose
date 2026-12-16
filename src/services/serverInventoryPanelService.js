const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MessageFlags,
} = require('discord.js');

const SORT_OPTIONS = [
  { label: 'Recently Joined', value: 'recently_joined', description: 'Most recently joined servers first' },
  { label: 'Oldest Joined', value: 'oldest_joined', description: 'Oldest joined servers first' },
  { label: 'Member Count (High to Low)', value: 'member_count_desc', description: 'Largest member count first' },
  { label: 'Member Count (Low to High)', value: 'member_count_asc', description: 'Smallest member count first' },
  { label: 'Alphabetical (A-Z)', value: 'name_asc', description: 'Server name A to Z' },
  { label: 'Alphabetical (Z-A)', value: 'name_desc', description: 'Server name Z to A' },
];

function sortGuilds(guilds, sortMode) {
  const list = [...guilds];
  switch (sortMode) {
    case 'oldest_joined':
      return list.sort((a, b) => (a.joinedTimestamp || 0) - (b.joinedTimestamp || 0));
    case 'member_count_desc':
    case 'member_count':
      return list.sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
    case 'member_count_asc':
      return list.sort((a, b) => (a.memberCount || 0) - (b.memberCount || 0));
    case 'name_asc':
    case 'alphabetical':
      return list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    case 'name_desc':
    case 'alphabetical_desc':
      return list.sort((a, b) => String(b.name || '').localeCompare(String(a.name || '')));
    case 'recently_joined':
    default:
      return list.sort((a, b) => (b.joinedTimestamp || 0) - (a.joinedTimestamp || 0));
  }
}

function filterGuilds(guilds, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return guilds;
  return guilds.filter((g) => {
    const name = String(g.name || '').toLowerCase();
    const id = String(g.id || '').toLowerCase();
    return name.includes(q) || id.includes(q);
  });
}

function buildServerInventoryPanelPayload({
  client,
  guildsList,
  panelId,
  page = 1,
  selectedSort = 'recently_joined',
  searchQuery = '',
  itemsPerPage = 6,
} = {}) {
  const rawGuilds = Array.isArray(guildsList)
    ? guildsList
    : Array.from(client?.guilds?.cache?.values() || []);

  const totalGuildsCount = rawGuilds.length;
  const totalMembersCount = rawGuilds.reduce((sum, g) => sum + (Number(g.memberCount) || 0), 0);

  const filtered = filterGuilds(rawGuilds, searchQuery);
  const sorted = sortGuilds(filtered, selectedSort);

  const totalPages = Math.max(1, Math.ceil(sorted.length / itemsPerPage));
  const currentPage = Math.max(1, Math.min(page, totalPages));

  const startIdx = (currentPage - 1) * itemsPerPage;
  const pageItems = sorted.slice(startIdx, startIdx + itemsPerPage);

  const sortOpt = SORT_OPTIONS.find((opt) => (
    opt.value === selectedSort ||
    (selectedSort === 'member_count' && opt.value === 'member_count_desc') ||
    (selectedSort === 'alphabetical' && opt.value === 'name_asc')
  )) || SORT_OPTIONS[0];

  const container = new ContainerBuilder().setAccentColor(0x5865F2);

  const headerLines = [
    '## Server Inventory',
    `**Total Servers:** ${totalGuildsCount} • **Total Members:** ${totalMembersCount.toLocaleString()}`,
    `**Page:** ${currentPage}/${totalPages} • **Sort:** ${sortOpt.label}${searchQuery ? ` • **Search:** "${searchQuery}" (${filtered.length} found)` : ''}`,
  ];

  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(headerLines.join('\n')));
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

  if (pageItems.length === 0) {
    const emptyMsg = searchQuery
      ? `No servers found matching **"${searchQuery}"**.\nClick **Clear** to see all servers.`
      : 'No servers joined yet.';
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(emptyMsg));
  } else {
    const itemLines = pageItems.map((g, i) => {
      const idx = startIdx + i + 1;
      const joinedTs = g.joinedTimestamp ? Math.floor(g.joinedTimestamp / 1000) : null;
      const joinedStr = joinedTs ? `<t:${joinedTs}:R>` : 'Unknown';
      const members = Number(g.memberCount) || 0;
      return `**${idx}. ${g.name}**\nID: \`${g.id}\` • Members: **${members.toLocaleString()}** • Joined: ${joinedStr}`;
    });
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(itemLines.join('\n\n')));
  }

  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

  // Row 1: Sort selector
  const sortSelect = new StringSelectMenuBuilder()
    .setCustomId(`serverinv_sort:${panelId}`)
    .setPlaceholder(`Sort: ${sortOpt.label}`)
    .addOptions(
      SORT_OPTIONS.map((opt) => ({
        ...opt,
        default: opt.value === sortOpt.value,
      }))
    );

  // Row 2: Control buttons
  const prevBtn = new ButtonBuilder()
    .setCustomId(`serverinv_page:${panelId}:${currentPage - 1}`)
    .setLabel('Prev')
    .setStyle(ButtonStyle.Primary)
    .setDisabled(currentPage <= 1);

  const pageIndicatorBtn = new ButtonBuilder()
    .setCustomId(`serverinv_noop:${panelId}`)
    .setLabel(`${currentPage}/${totalPages}`)
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(true);

  const nextBtn = new ButtonBuilder()
    .setCustomId(`serverinv_page:${panelId}:${currentPage + 1}`)
    .setLabel('Next')
    .setStyle(ButtonStyle.Primary)
    .setDisabled(currentPage >= totalPages);

  const searchBtn = new ButtonBuilder()
    .setCustomId(`serverinv_search:${panelId}`)
    .setLabel('Search')
    .setStyle(ButtonStyle.Secondary);

  const clearSearchBtn = new ButtonBuilder()
    .setCustomId(`serverinv_clear_search:${panelId}`)
    .setLabel('Clear')
    .setStyle(ButtonStyle.Secondary);

  const refreshBtn = new ButtonBuilder()
    .setCustomId(`serverinv_refresh:${panelId}`)
    .setLabel('Refresh')
    .setStyle(ButtonStyle.Secondary);

  const buttonRow = new ActionRowBuilder();
  buttonRow.addComponents(prevBtn, pageIndicatorBtn, nextBtn, searchBtn);
  if (searchQuery) {
    buttonRow.addComponents(clearSearchBtn);
  } else {
    buttonRow.addComponents(refreshBtn);
  }

  const row1 = new ActionRowBuilder().addComponents(sortSelect);

  container.addActionRowComponents(row1, buttonRow);

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

module.exports = {
  SORT_OPTIONS,
  sortGuilds,
  filterGuilds,
  buildServerInventoryPanelPayload,
};
