const test = require('node:test');
const assert = require('node:assert/strict');

const {
  extractUrls,
  extractPublishedDate,
  hasBlockedLocalReference,
  isBlockedWebUrl,
  performWebSearch,
} = require('../src/utils/webSearch');

function ddgResultLink(url, title) {
  return `<a class="result__a" href="${url}">${title}</a>`;
}

function ddgSnippet(text) {
  return `<a class="result__snippet">${text}</a>`;
}

function makeHtmlResponse(html, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => html,
    headers: { get: () => 'text/html' },
  };
}

let originalFetch;
let originalConsoleError;

test.beforeEach(() => {
  originalFetch = global.fetch;
  originalConsoleError = console.error;
  console.error = () => {};
});

test.afterEach(() => {
  global.fetch = originalFetch;
  console.error = originalConsoleError;
});

test('web search blocks localhost and private network URLs', async () => {
  assert.equal(isBlockedWebUrl('http://localhost:3000/config'), true);
  assert.equal(isBlockedWebUrl('http://127.0.0.1:3000/config'), true);
  assert.equal(isBlockedWebUrl('http://192.168.1.5/admin'), true);
  assert.equal(isBlockedWebUrl('http://10.0.0.2/admin'), true);
  assert.equal(isBlockedWebUrl('https://example.com/page'), false);

  assert.deepEqual(extractUrls('read http://localhost:3000 and https://example.com'), ['https://example.com']);
  assert.equal(hasBlockedLocalReference('search: localhost admin panel'), true);
  assert.deepEqual(await performWebSearch('localhost admin panel'), []);
});

test('extractPublishedDate reads common meta tag formats', () => {
  assert.equal(
    extractPublishedDate('<meta property="article:published_time" content="2026-05-01T10:00:00Z">'),
    new Date('2026-05-01T10:00:00Z').toISOString(),
  );
  assert.equal(
    extractPublishedDate('<time datetime="2026-06-02">Some date</time>'),
    new Date('2026-06-02').toISOString(),
  );
  assert.equal(extractPublishedDate('<p>no date here</p>'), null);
  assert.equal(extractPublishedDate(''), null);
});

test('performWebSearch ranks snippet-bearing results first and dedupes by domain', async () => {
  // Each linked result is immediately followed by its own snippet, mirroring
  // real DuckDuckGo markup. The snippet-less result is placed last so the
  // "nearest following snippet" lookup has nothing else to (mis)match.
  const html = [
    ddgResultLink('https://other.com/page', 'Other Has Snippet'),
    ddgSnippet('Snippet for other'),
    ddgResultLink('https://dup.com/second', 'Dup Has Snippet'),
    ddgSnippet('Snippet for dup second'),
    ddgResultLink('https://dup.com/first', 'Dup No Snippet'),
  ].join('\n');

  global.fetch = async (url) => {
    if (String(url).includes('duckduckgo.com')) return makeHtmlResponse(html);
    return makeHtmlResponse('<html><body>page text</body></html>');
  };

  const results = await performWebSearch('test query');

  // Only one result per domain, even though two links share dup.com.
  const domains = results.map((r) => new URL(r.url).hostname);
  assert.equal(new Set(domains).size, domains.length);

  // The snippet-bearing dup.com link should win over the snippet-less one.
  const dupResult = results.find((r) => r.url.includes('dup.com'));
  assert.equal(dupResult.url, 'https://dup.com/second');

  // Snippet-bearing results are ranked ahead of snippet-less ones.
  assert.equal(results[0].snippet.length > 0, true);
});

test('performWebSearch attaches freshness (publishedAt) from fetched pages', async () => {
  const html = ddgResultLink('https://news.example.com/story', 'A Story') + ddgSnippet('A snippet');

  global.fetch = async (url) => {
    if (String(url).includes('duckduckgo.com')) return makeHtmlResponse(html);
    return makeHtmlResponse(
      '<html><head><meta property="article:published_time" content="2026-07-04T00:00:00Z"></head><body>Body text</body></html>',
    );
  };

  const results = await performWebSearch('story query');
  assert.equal(results[0].publishedAt, new Date('2026-07-04T00:00:00Z').toISOString());
});

test('performWebSearch retries once on a transient search failure then succeeds', async () => {
  const html = ddgResultLink('https://retry.example.com/page', 'Retried Result') + ddgSnippet('Snippet');
  let searchAttempts = 0;

  global.fetch = async (url) => {
    if (String(url).includes('duckduckgo.com')) {
      searchAttempts += 1;
      if (searchAttempts === 1) {
        return { ok: false, status: 503, text: async () => '' };
      }
      return makeHtmlResponse(html);
    }
    return makeHtmlResponse('<html><body>page text</body></html>');
  };

  const results = await performWebSearch('retry query');
  assert.equal(searchAttempts, 2);
  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://retry.example.com/page');
});

test('performWebSearch throws after exhausting retries on a persistent search failure', async () => {
  global.fetch = async (url) => {
    if (String(url).includes('duckduckgo.com')) {
      return { ok: false, status: 500, text: async () => '' };
    }
    return makeHtmlResponse('<html></html>');
  };

  await assert.rejects(() => performWebSearch('failing query'), /HTTP 500/);
});

test('performWebSearch keeps ranked results beyond the page-fetch budget instead of dropping them', async () => {
  const html = [
    ddgResultLink('https://one.example.com/a', 'One'),
    ddgSnippet('Snippet one'),
    ddgResultLink('https://two.example.com/b', 'Two'),
    ddgSnippet('Snippet two'),
    ddgResultLink('https://three.example.com/c', 'Three'),
    ddgSnippet('Snippet three'),
  ].join('\n');

  global.fetch = async (url) => {
    if (String(url).includes('duckduckgo.com')) return makeHtmlResponse(html);
    return makeHtmlResponse('<html><body>page text</body></html>');
  };

  const results = await performWebSearch('budget query');
  // MAX_WEB_RESULTS is 3 but MAX_WEB_PAGES is 2 by default — the 3rd result
  // should still be present, just without fetched page content.
  assert.equal(results.length, 3);
  assert.equal(results[2].content, '');
});
