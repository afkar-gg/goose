const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildGuildJoinNoticeEmbed,
  findAnnounceChannel,
  sendGuildJoinNotice,
  hasBeenWelcomed,
  markWelcomed,
} = require('../src/commands/guildJoinNotice');

function makeGuild({ channels, me = { id: 'bot' } } = {}) {
  return {
    name: 'Test Server',
    memberCount: 42,
    members: { me },
    channels: { fetch: async () => new Map(channels || []) },
  };
}

function makeChannel(id, perms) {
  return {
    id,
    isTextBased: () => true,
    isThread: () => false,
    isDMBased: () => false,
    permissionsFor: () => ({ has: (needed) => needed.every((p) => (perms || []).includes(p)) }),
    send: async (payload) => ({ id: 'sent1', payload }),
  };
}

test('join notice embed greets and points at /guide', () => {
  const embed = buildGuildJoinNoticeEmbed({ name: 'Test Server', memberCount: 42 });

  assert.equal(embed.color, 0x5865f2);
  assert.match(embed.title, /bestie/i);
  assert.match(embed.description, /Test Server/);
  assert.match(embed.description, /\/guide/);
  assert.match(JSON.stringify(embed), /42/);
});

test('join notice embed contains no user or role mention markup', () => {
  const embed = buildGuildJoinNoticeEmbed({ name: 'Test Server', memberCount: 7 });
  const serialized = JSON.stringify(embed);

  assert.equal(/<@!?\d+>/.test(serialized), false);
  assert.equal(/<@&\d+>/.test(serialized), false);
  assert.equal(/@everyone/.test(serialized), false);
});

test('join notice embed survives a guild with no memberCount', () => {
  const embed = buildGuildJoinNoticeEmbed({ name: 'Nameless Count' });

  assert.match(embed.description, /Nameless Count/);
  assert.equal(/undefined/.test(JSON.stringify(embed)), false);
});

test('findAnnounceChannel picks a channel that allows messages and embeds', async () => {
  const guild = makeGuild({
    channels: [
      ['bad', makeChannel('bad', ['ViewChannel'])],
      ['good', makeChannel('good', ['ViewChannel', 'SendMessages', 'EmbedLinks'])],
    ],
  });

  const channel = await findAnnounceChannel(guild);

  assert.equal(channel.id, 'good');
});

test('findAnnounceChannel returns null when no channel can receive the embed', async () => {
  const guild = makeGuild({ channels: [['bad', makeChannel('bad', ['ViewChannel'])]] });

  const channel = await findAnnounceChannel(guild);

  assert.equal(channel, null);
});

test('sendGuildJoinNotice posts the embed with mentions disabled', async () => {
  const good = makeChannel('good', ['ViewChannel', 'SendMessages', 'EmbedLinks']);
  const guild = makeGuild({ channels: [['bad', makeChannel('bad', ['ViewChannel'])], ['good', good]] });
  let received = null;
  good.send = async (payload) => { received = payload; return { id: 'sent1' }; };

  const sent = await sendGuildJoinNotice(guild);

  assert.equal(sent.id, 'sent1');
  assert.deepEqual(received.allowedMentions, { parse: [] });
  assert.equal(received.embeds.length, 1);
});

test('sendGuildJoinNotice returns null and sends nothing when no channel qualifies', async () => {
  let sendCalled = false;
  const bad = makeChannel('bad', ['ViewChannel']);
  bad.send = async () => { sendCalled = true; return { id: 'nope' }; };
  const guild = makeGuild({ channels: [['bad', bad]] });

  const sent = await sendGuildJoinNotice(guild);

  assert.equal(sent, null);
  assert.equal(sendCalled, false);
});

test('markWelcomed makes hasBeenWelcomed true so a restart cannot repost', () => {
  const guildId = `test-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  assert.equal(hasBeenWelcomed(guildId), false);
  markWelcomed(guildId);
  assert.equal(hasBeenWelcomed(guildId), true);
});

test('hasBeenWelcomed is false for a guild that was never welcomed', () => {
  assert.equal(hasBeenWelcomed(`never-seen-${Math.random().toString(16).slice(2)}`), false);
});

test('hasBeenWelcomed is false when no guild id is supplied', () => {
  assert.equal(hasBeenWelcomed(null), false);
  assert.equal(hasBeenWelcomed(undefined), false);
});
