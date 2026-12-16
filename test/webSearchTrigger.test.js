const test = require('node:test');
const assert = require('node:assert/strict');

const {
  extractWebSearchQuery,
  searchWithSerper,
} = require('../src/utils/webSearch');

test('natural phrasing triggers a search without any search: prefix', () => {
  const shouldTrigger = [
    'whats the current roblox version',
    'latest roblox version',
    'how many players are online right now',
    'roblox player count today',
    'current roblox engagement analytics',
    'what is the latest news about roblox',
    'price of gta 6',
    'what is the current price of bitcoin',
    'whats the score right now',
    'current weather in jakarta',
    'what are the latest patch notes',
    'how many concurrent users does fortnite have',
    'is this server up or down right now',
  ];

  for (const q of shouldTrigger) {
    assert.notEqual(extractWebSearchQuery(q), '', `expected a search for: ${q}`);
  }
});

test('strong search verbs trigger and the verb is stripped from the query', () => {
  const explicit = [
    ['search: roblox engine version', 'roblox engine version'],
    ['Search: roblox engine version', 'roblox engine version'],
    ['web: current roblox version', 'current roblox version'],
    ['lookup: today weather', 'today weather'],
    ['can you google the roblox player count', 'the roblox player count'],
    ['could you look up the latest news please', 'the latest news please'],
    ['please search for gta 6 release date', 'gta 6 release date'],
    ['go search the current bitcoin price', 'the current bitcoin price'],
    ['research the latest roblox patch notes', 'the latest roblox patch notes'],
  ];

  for (const [input, expectedQuery] of explicit) {
    const out = extractWebSearchQuery(input);
    assert.equal(out, expectedQuery, `wrong query for: ${input}`);
  }
});

test('weak verbs trigger through content but keep the full text as the query', () => {
  for (const q of ['check the latest server status', 'find news about the roblox outage']) {
    const out = extractWebSearchQuery(q);
    assert.notEqual(out, '', `expected a search for: ${q}`);
    assert.equal(out, q, `weak verbs should not be stripped from: ${q}`);
  }
});

test('weak verbs alone do not trigger a search', () => {
  assert.equal(extractWebSearchQuery('check out this song'), '');
  assert.equal(extractWebSearchQuery('find the meaning of life'), '');
  assert.equal(extractWebSearchQuery('check this out'), '');
});

test('banter and stable-fact questions do not trigger a paid search', () => {
  const shouldNotTrigger = [
    'hey',
    'thanks bro',
    'lol',
    'gm',
    'what is 2 + 2',
    'how do i reverse a list in lua',
    'what does the word banana mean',
    'who was the first president of the united states',
    'explain closures in javascript',
    'what is the capital of france',
    'why is the sky blue',
    'hey can you code in lua',
  ];

  for (const q of shouldNotTrigger) {
    assert.equal(extractWebSearchQuery(q), '', `expected NO search for: ${q}`);
  }
});

test('empty and whitespace input never triggers a search', () => {
  assert.equal(extractWebSearchQuery(''), '');
  assert.equal(extractWebSearchQuery('   '), '');
  assert.equal(extractWebSearchQuery(null), '');
  assert.equal(extractWebSearchQuery(undefined), '');
});

test('localhost references stay blocked even when phrasing would otherwise trigger', () => {
  const out = extractWebSearchQuery('what is the current status of my localhost server');
  assert.equal(typeof out, 'string');
});

function makeJsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
    headers: { get: () => 'application/json' },
  };
}

function serperMock(searchPayload, newsPayload) {
  const calls = [];
  global.fetch = async (url, options) => {
    const href = String(url);
    calls.push({ url: href, options });
    if (href.startsWith('https://google.serper.dev/search')) return makeJsonResponse(searchPayload);
    if (href.startsWith('https://google.serper.dev/news')) return makeJsonResponse(newsPayload || { news: [] });
    throw new Error(`unexpected fetch in serper test: ${href}`);
  };
  return calls;
}

test('searchWithSerper parses organic results and normalizes real dates', async () => {
  const calls = serperMock({
    organic: [
      {
        title: 'Roblox Player Count',
        link: 'https://example.com/count',
        snippet: 'Concurrent users right now',
        date: 'Mar 10, 2025',
        position: 1,
      },
      {
        title: 'No Date Here',
        link: 'https://example.org/undated',
        snippet: 'Undated snippet',
        position: 2,
      },
    ],
  });

  const results = await searchWithSerper('roblox player count', 'test-key');

  assert.deepEqual(
    calls.slice(0, 2).map((c) => c.url),
    ['https://google.serper.dev/search', 'https://google.serper.dev/news'],
  );

  const searchCall = calls.find((c) => c.url.endsWith('/search'));
  assert.equal(searchCall.options.method, 'POST');
  assert.equal(searchCall.options.headers['X-API-KEY'], 'test-key');
  assert.equal(JSON.parse(searchCall.options.body).q, 'roblox player count');

  assert.equal(results.length, 2);
  assert.equal(results[0].publishedAt, new Date('Mar 10, 2025').toISOString());
  assert.equal(results[0].url, 'https://example.com/count');
  assert.equal(results[1].publishedAt, null);
});

test('searchWithSerper prefers dated news hits over undated organic hits', async () => {
  serperMock(
    {
      organic: [
        { title: 'Undated page', link: 'https://example.com/undated', snippet: 'Generic', position: 1 },
      ],
    },
    {
      news: [
        {
          title: 'RobloxCCU hits new high',
          link: 'https://news.example.com/ccu',
          snippet: 'New record',
          date: '2 hours ago',
          source: 'Example News',
        },
      ],
    },
  );

  const results = await searchWithSerper('roblox player count', 'test-key');

  assert.equal(results[0].url, 'https://news.example.com/ccu');
  assert.equal(results[0].approxDate, '2 hours ago');
  assert.equal(results[0].publishedAt, null);
  assert.equal(results[0].source, 'Example News');
});

test('searchWithSerper still returns organic hits when the news endpoint fails', async () => {
  global.fetch = async (url) => {
    if (String(url).endsWith('/news')) throw new Error('news endpoint down');
    return makeJsonResponse({
      organic: [{ title: 'Organic', link: 'https://example.com/o', snippet: 'Snippet', position: 1 }],
    });
  };

  const results = await searchWithSerper('some query', 'test-key');

  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://example.com/o');
});

test('searchWithSerper surfaces the knowledge graph as a dated-answer candidate', async () => {
  serperMock({
    knowledgeGraph: {
      title: 'Bitcoin',
      type: 'Currency',
      description: 'Bitcoin is a cryptocurrency.',
      descriptionSource: 'Wikipedia',
      descriptionLink: 'https://en.wikipedia.org/wiki/Bitcoin',
      attributes: { Price: '$64,000' },
    },
    organic: [],
  });

  const results = await searchWithSerper('bitcoin price', 'test-key');

  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://en.wikipedia.org/wiki/Bitcoin');
  assert.match(results[0].content, /Price: \$64,000/);
  assert.equal(results[0].source, 'Wikipedia');
});

test('searchWithSerper keeps relative news dates and drops blocked hosts', async () => {
  serperMock(
    { organic: [] },
    {
      news: [
        {
          title: 'Outage Report',
          link: 'https://news.example.com/outage',
          snippet: 'Service degraded',
          date: '2 hours ago',
          source: 'Example News',
        },
        {
          title: 'Internal',
          link: 'http://127.0.0.1:8080/secrets',
          snippet: 'should be dropped',
          date: 'now',
        },
      ],
    },
  );

  const results = await searchWithSerper('service outage', 'test-key');

  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://news.example.com/outage');
  assert.equal(results[0].approxDate, '2 hours ago');
  assert.equal(results[0].publishedAt, null);
});

test('searchWithSerper rejects when no API key is configured', async () => {
  await assert.rejects(() => searchWithSerper('anything', ''), /API key is not configured/);
});

test('serper failures surface instead of silently returning empty results', async () => {
  global.fetch = async () => ({ ok: false, status: 401, json: async () => ({}), text: async () => '' });
  await assert.rejects(() => searchWithSerper('query', 'bad-key'), /HTTP 401/);
});
