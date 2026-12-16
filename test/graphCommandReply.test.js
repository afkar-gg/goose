const test = require('node:test');
const assert = require('node:assert/strict');

const { handleGraphSlash } = require('../src/commands/graphCommand');

function makeInteraction({ kind = 'joined', days = null, replyImpl } = {}) {
  const calls = { reply: [], followUp: [] };
  return {
    calls,
    options: {
      getString: () => kind,
      getInteger: () => days,
    },
    reply: async (payload) => {
      calls.reply.push(payload);
      if (replyImpl) return replyImpl(payload, calls.reply.length);
      return { id: 'r' };
    },
    followUp: async (payload) => {
      calls.followUp.push(payload);
      return { id: 'f' };
    },
  };
}

test('graph replies once, publicly, with a chart attachment and no ephemeral flag', async () => {
  const interaction = makeInteraction();

  const result = await handleGraphSlash({ interaction });

  assert.equal(result.sent, true);
  assert.equal(interaction.calls.reply.length, 1);
  assert.equal(interaction.calls.reply[0].ephemeral, undefined);
  assert.equal(interaction.calls.reply[0].flags, undefined);
  assert.equal(interaction.calls.reply[0].files.length, 1);
  assert.equal(interaction.calls.followUp.length, 0);
});

test('graph falls back to an embed free reply when the chart reply is rejected', async () => {
  const interaction = makeInteraction({
    replyImpl: (_payload, attempt) => {
      if (attempt === 1) throw Object.assign(new Error('Invalid Form Body'), { code: 50035 });
      return { id: 'r2' };
    },
  });

  const result = await handleGraphSlash({ interaction });

  assert.equal(result.sent, true);
  assert.equal(interaction.calls.reply.length, 2);
  assert.equal(interaction.calls.reply[0].files.length, 1);
  assert.equal(interaction.calls.reply[1].files, undefined);
  assert.match(interaction.calls.reply[1].content, /Chart could not be drawn/);
  assert.match(interaction.calls.reply[1].content, /total:/);
});

test('graph uses followUp when every reply attempt is rejected', async () => {
  const interaction = makeInteraction({
    replyImpl: () => {
      throw new Error('Missing Permissions');
    },
  });

  const result = await handleGraphSlash({ interaction });

  assert.equal(result.sent, false);
  assert.equal(interaction.calls.reply.length, 2);
  assert.equal(interaction.calls.followUp.length, 1);
  assert.match(interaction.calls.followUp[0].content, /check the bot logs/);
});

test('graph honors the requested day window and replies kind', async () => {
  const joined = makeInteraction({ kind: 'joined', days: 7 });
  const replies = makeInteraction({ kind: 'replies' });

  const joinedResult = await handleGraphSlash({ interaction: joined });
  const repliesResult = await handleGraphSlash({ interaction: replies });

  assert.equal(joinedResult.kind, 'joins');
  assert.equal(joinedResult.stats.windowDays, 7);
  assert.equal(repliesResult.kind, 'replies');
  assert.equal(repliesResult.stats.windowDays, 14);
});
