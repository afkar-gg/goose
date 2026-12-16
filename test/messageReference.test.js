const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseSnowflakeToken,
  parseDiscordMessageReferenceToken,
  parseUserIdToken,
  parseChannelId,
} = require('../src/discord/messageReference');
const {
  parseUserIdToken: handlerParseUserIdToken,
  parseChannelId: handlerParseChannelId,
} = require('../src/discord/messageCreateHandler');

test('parseSnowflakeToken extracts numeric snowflake of at least 6 digits', () => {
  assert.equal(parseSnowflakeToken('123456'), '123456');
  assert.equal(parseSnowflakeToken('123456789012345678'), '123456789012345678');
  assert.equal(parseSnowflakeToken(' 123456789012345678 '), '123456789012345678');
  assert.equal(parseSnowflakeToken('12345'), '');
  assert.equal(parseSnowflakeToken('abc'), '');
  assert.equal(parseSnowflakeToken(''), '');
  assert.equal(parseSnowflakeToken(null), '');
});

test('parseDiscordMessageReferenceToken parses message links and snowflakes', () => {
  assert.deepEqual(
    parseDiscordMessageReferenceToken('https://discord.com/channels/111111/222222/333333'),
    { guildId: '111111', channelId: '222222', messageId: '333333' }
  );
  assert.deepEqual(
    parseDiscordMessageReferenceToken('https://discordapp.com/channels/@me/222222/333333'),
    { guildId: null, channelId: '222222', messageId: '333333' }
  );
  assert.deepEqual(
    parseDiscordMessageReferenceToken('333333'),
    { guildId: null, channelId: null, messageId: '333333' }
  );
  assert.equal(parseDiscordMessageReferenceToken('invalid'), null);
});

test('parseUserIdToken extracts user ID from mentions and raw IDs', () => {
  assert.equal(parseUserIdToken('<@123456789012345678>'), '123456789012345678');
  assert.equal(parseUserIdToken('<@!123456789012345678>'), '123456789012345678');
  assert.equal(parseUserIdToken(' 123456789012345678 '), '123456789012345678');
  assert.equal(parseUserIdToken('123456'), '123456');
  assert.equal(parseUserIdToken('invalid'), '');
  assert.equal(parseUserIdToken(''), '');
  assert.equal(parseUserIdToken(null), '');
  assert.equal(parseUserIdToken, handlerParseUserIdToken);
});

test('parseChannelId extracts channel ID from channel mentions and raw IDs', () => {
  assert.equal(parseChannelId('<#123456789012345678>'), '123456789012345678');
  assert.equal(parseChannelId(' 123456789012345678 '), '123456789012345678');
  assert.equal(parseChannelId('123456'), '123456');
  assert.equal(parseChannelId('invalid'), '');
  assert.equal(parseChannelId(''), '');
  assert.equal(parseChannelId(null), '');
  assert.equal(parseChannelId, handlerParseChannelId);
});
