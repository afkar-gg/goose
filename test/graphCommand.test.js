const test = require('node:test');
const assert = require('node:assert/strict');

const { buildGraphEmbed, buildGraphTextFallback, buildGraphAttachment } = require('../src/commands/graphCommand');

const stats = {
  kind: 'joins',
  windowDays: 14,
  total: 12,
  peak: { day: '2026-09-20', value: 5 },
  series: [
    { day: '2026-09-24', value: 0 },
    { day: '2026-09-25', value: 5 },
  ],
};

test('joined graph embed reports window total, peak and all time', () => {
  const [embed] = buildGraphEmbed({ kind: 'joined', stats });

  assert.match(embed.title, /joined per day/i);
  assert.match(embed.description, /welcomed into a server/i);
  assert.match(embed.description, /Last 14 days: \*\*12\*\*/);
  assert.match(embed.description, /Best day: \*\*5\*\*/);
  assert.match(embed.description, /All time tracked/);
  assert.equal(embed.fields, undefined);
});

test('replies graph embed describes reply deliveries', () => {
  const [embed] = buildGraphEmbed({ kind: 'replies', stats: { ...stats, total: 40 } });

  assert.match(embed.title, /replies per day/i);
  assert.match(embed.description, /sends a reply in a server/i);
  assert.match(embed.description, /Last 14 days: \*\*40\*\*/);
});

test('graph embed is a single plain embed with no extra fields', () => {
  const embeds = buildGraphEmbed({ kind: 'joined', stats: { ...stats, total: 0 } });

  assert.equal(embeds.length, 1);
  assert.equal(typeof embeds[0].description, 'string');
  assert.match(embeds[0].footer.text, /creator only/i);
});

test('graph attachment is a png buffer with a matching filename', () => {
  const payload = buildGraphAttachment({ kind: 'joined', stats });

  assert.equal(payload.file.name, 'goose-joins.png');
  assert.equal(Buffer.isBuffer(payload.file.attachment), true);
  assert.equal(payload.file.attachment.subarray(1, 4).toString('ascii'), 'PNG');

  const replies = buildGraphAttachment({ kind: 'replies', stats });
  assert.equal(replies.file.name, 'goose-replies.png');
});

test('discord.js can resolve the graph file into an uploadable payload', async () => {
  const { MessagePayload } = require('discord.js');
  const payload = buildGraphAttachment({ kind: 'joined', stats });

  const resolved = await MessagePayload.resolveFile(payload.file);

  assert.equal(resolved.name, 'goose-joins.png');
  assert.equal(Buffer.isBuffer(resolved.data), true);
  assert.equal(resolved.data.subarray(1, 4).toString('ascii'), 'PNG');
});

test('text fallback lists each day and the total', () => {
  const text = buildGraphTextFallback({ kind: 'joined', stats });

  assert.match(text, /2026-09-24: 0/);
  assert.match(text, /2026-09-25: 5/);
  assert.match(text, /total: 12 over 14 days/);
});
