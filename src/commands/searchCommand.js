const { formatWebSearchResults } = require('../ai/skills/webSearchSkill');

const SEARCH_QUERY_MAX = 300;
const SEARCH_MAX_SOURCES = 3;
const SEARCH_SYSTEM_PROMPT = [
  'Answer the question using only the search results below.',
  'Keep it to 2 to 5 short sentences in plain text, no emojis, no markdown headers.',
  'Reply in the same language as the question.',
  'If the results do not answer it, say you could not find a clear answer.',
  'If a figure has no date, say it may be outdated.',
].join(' ');

function extractCompletionText(result) {
  if (typeof result === 'string') return result;
  return String(result?.text || result?.content || '');
}

function formatSources(results) {
  return results
    .filter((result) => result?.url)
    .slice(0, SEARCH_MAX_SOURCES)
    .map((result, index) => `${index + 1}. [${String(result.title || result.url).slice(0, 80)}](<${result.url}>)`);
}

function createSearchCommand({
  performWebSearch,
  callAiInference,
  sanitizeOutput = (text) => text,
  checkRateLimit = () => true,
  isSearchDisabled = () => false,
} = {}) {
  async function handleSlash(interaction) {
    const query = String(interaction.options.getString('query', true) || '').trim().slice(0, SEARCH_QUERY_MAX);
    if (isSearchDisabled(interaction)) {
      await interaction.reply({ content: 'web search is turned off in this server', flags: 64 }).catch(() => {});
      return;
    }
    if (!checkRateLimit(interaction.user?.id)) {
      await interaction.reply({ content: 'slow down a bit, try again in a minute', flags: 64 }).catch(() => {});
      return;
    }
    await interaction.deferReply();

    let results = [];
    try {
      results = await performWebSearch(query);
    } catch (err) {
      console.error('[search] lookup failed:', err?.message || err);
    }
    if (!Array.isArray(results) || results.length === 0) {
      await interaction.editReply({ content: `no results found for **${query}**`, allowedMentions: { parse: [] } }).catch(() => {});
      return;
    }

    let answer = '';
    try {
      const raw = await callAiInference({
        messages: [
          { role: 'system', content: SEARCH_SYSTEM_PROMPT },
          { role: 'user', content: `Question: ${query}\n\n${formatWebSearchResults(query, results)}` },
        ],
        temperature: 0.2,
        maxTokens: 500,
        guildId: interaction.guildId || null,
      });
      answer = String(sanitizeOutput(extractCompletionText(raw).trim()) || '').slice(0, 1400);
    } catch (err) {
      console.error('[search] answer failed:', err?.message || err);
    }

    const sources = formatSources(results);
    const lines = [
      `**${query}**`,
      answer || 'couldnt write an answer right now, here are the top results:',
      '',
      '**Sources**',
      ...sources,
    ];
    await interaction.editReply({ content: lines.join('\n').slice(0, 2000), allowedMentions: { parse: [] } }).catch(() => {});
  }

  return { handleSlash };
}

module.exports = {
  createSearchCommand,
};
