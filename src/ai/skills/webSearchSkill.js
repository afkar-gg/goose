const { BaseSkill } = require('./baseSkill');
const {
  performWebSearch,
  fetchWebPageText,
  isBlockedWebUrl,
} = require('../../utils/webSearch');

function formatWebSearchResults(query, results) {
  const dated = results.filter((r) => r.publishedAt || r.approxDate).length;
  const header = `Search results for "${query}" `
    + `(${results.length} found, ${dated} with a date):`;

  const formatted = results.slice(0, 5).map((r, i) => {
    const published = r.publishedAt
      ? `Published: ${r.publishedAt}`
      : (r.approxDate ? `Published: ${r.approxDate}` : 'Published: UNKNOWN, treat as possibly outdated');
    const source = r.source ? `Source: ${r.source}` : '';
    const snippet = r.snippet ? `Snippet: ${r.snippet}` : '';
    const content = r.content ? `Content: ${r.content.slice(0, 300)}...` : '';
    return [`${i + 1}. ${r.title || 'Untitled'} (${r.url || ''})`, published, source, snippet, content]
      .filter(Boolean)
      .join('\n');
  });

  const footer = dated === 0
    ? 'NOTE: no result carried a publication date, so these figures may be outdated. Say so.'
    : '';

  return [header, ...formatted, footer].filter(Boolean).join('\n\n');
}

class WebSearchSkill extends BaseSkill {
  constructor(deps = {}) {
    super({
      name: 'web_search',
      description:
        'Search the web for current, real-world information. You have a working search tool and you '
        + 'are expected to use it. You MUST call this tool, without being asked and without asking '
        + 'the user to do it themselves, whenever the answer depends on information that changes '
        + 'over time: any count, total, price, score, rank, statistic, engagement or analytics '
        + 'number; news and current events; schedules and release or version numbers; or anything '
        + 'that might postdate your training data. Never answer a question like "how many players '
        + 'are online right now", "what is the current price of X", or "what is the latest news '
        + 'about X" from memory, because your remembered numbers go stale silently and look '
        + 'confident while being wrong. Never tell the user to search, google it, or check it '
        + 'themselves, and never reply with "I cannot browse the internet": searching is your job, '
        + 'not theirs. If a tool result gives no dated or clearly-current source, say the figure is '
        + 'unverified rather than presenting it as fact. Only skip the search when the fact is '
        + 'genuinely stable, such as definitions, math, historical events, or how a well-known '
        + 'thing works.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query terms to search for on the web.',
          },
          url: {
            type: 'string',
            description:
              'Optional URL to directly fetch page content from instead of searching.',
          },
        },
      },
    });
    this.performWebSearchFn = deps.performWebSearch || performWebSearch;
    this.fetchWebPageTextFn = deps.fetchWebPageText || fetchWebPageText;
  }

  async execute(args = {}, context = {}) {
    if (context.guild && context.webSearchEnabled === false) {
      return 'Web search is disabled for this server.';
    }

    const directUrl = String(args.url || '').trim();
    const query = String(args.query || '').trim();

    if (directUrl) {
      if (isBlockedWebUrl(directUrl)) {
        return 'Error: That URL is restricted for security reasons.';
      }
      try {
        const content = await this.fetchWebPageTextFn(directUrl);
        if (!content) return `No readable text could be retrieved from ${directUrl}.`;
        return `Content from ${directUrl}:\n${content.slice(0, 1500)}`;
      } catch (err) {
        return `Failed to fetch URL ${directUrl}: ${err.message || err}`;
      }
    }

    if (!query) {
      return 'Error: Either a search query or a URL must be provided.';
    }

    try {
      const results = await this.performWebSearchFn(query);
      if (!Array.isArray(results) || results.length === 0) {
        return `No web results found for "${query}". Tell the user you could not verify this right `
          + 'now. Do not answer from memory and do not suggest the user search for it themselves.';
      }

      return formatWebSearchResults(query, results);
    } catch (err) {
      return `Failed to perform web search for "${query}": ${err.message || err}. `
        + 'Tell the user the lookup failed. Do not answer from memory.';
    }
  }
}

module.exports = {
  WebSearchSkill,
  formatWebSearchResults,
};
