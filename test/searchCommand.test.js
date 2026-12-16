const test = require('node:test');
const assert = require('node:assert/strict');

const { createSearchCommand } = require('../src/commands/searchCommand');

function searchInteraction(query) {
  const interaction = {
    guildId: null,
    user: { id: 'u1' },
    options: { getString: () => query },
    edits: [],
    replies: [],
    deferReply: async () => { interaction.deferred = true; },
    editReply: async (payload) => { interaction.edits.push(payload); },
    reply: async (payload) => { interaction.replies.push(payload); },
  };
  return interaction;
}

test('/search answers from the results and lists sources without embeds', async () => {
  let prompt = null;
  const search = createSearchCommand({
    performWebSearch: async () => [
      { title: 'Result one', url: 'https://example.com/a', snippet: 'alpha', publishedAt: '2026-10-01' },
      { title: 'Result two', url: 'https://example.com/b', snippet: 'beta' },
    ],
    callAiInference: async ({ messages }) => { prompt = messages; return 'the answer is alpha'; },
  });
  const interaction = searchInteraction('what is alpha');
  await search.handleSlash(interaction);

  assert.match(prompt[1].content, /Question: what is alpha/);
  assert.match(prompt[1].content, /Result one/);
  const content = interaction.edits[0].content;
  assert.match(content, /the answer is alpha/);
  assert.match(content, /\[Result one\]\(<https:\/\/example\.com\/a>\)/);
  assert.deepEqual(interaction.edits[0].allowedMentions, { parse: [] });
});

test('/search reports empty results and still lists sources if the answer fails', async () => {
  const empty = createSearchCommand({ performWebSearch: async () => [], callAiInference: async () => 'x' });
  const first = searchInteraction('nothing');
  await empty.handleSlash(first);
  assert.match(first.edits[0].content, /no results found/);

  const failing = createSearchCommand({
    performWebSearch: async () => [{ title: 'Only', url: 'https://example.com/only' }],
    callAiInference: async () => { throw new Error('down'); },
  });
  const second = searchInteraction('something');
  await failing.handleSlash(second);
  assert.match(second.edits[0].content, /here are the top results/);
  assert.match(second.edits[0].content, /example\.com\/only/);
});

test('/search respects the server web search setting', async () => {
  let searched = false;
  const search = createSearchCommand({
    performWebSearch: async () => { searched = true; return []; },
    callAiInference: async () => '',
    isSearchDisabled: () => true,
  });
  const interaction = searchInteraction('blocked');
  await search.handleSlash(interaction);
  assert.equal(searched, false);
  assert.equal(interaction.replies[0].flags, 64);
});
