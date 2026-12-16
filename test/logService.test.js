const test = require('node:test');
const assert = require('node:assert/strict');
const { sendLogEmbed, buildModLogEmbed } = require('../src/services/logService');

test('sendLogEmbed sends to global log by default when configured', async () => {
  let guildSent = false;
  let globalSent = false;

  const fakeGuild = {
    id: 'guild1',
    name: 'Test Guild',
    channels: {
      fetch: async (id) => ({
        isTextBased: () => true,
        send: async () => {
          if (id === 'guildLogChannel') guildSent = true;
          if (id === 'globalLogChannel') globalSent = true;
        },
      }),
    },
  };

  const fakeConfig = {
    globalLogChannelId: 'globalLogChannel',
  };

  const getGuildConfig = () => ({
    logChannelId: 'guildLogChannel',
  });

  const fakeClient = {
    channels: {
      fetch: async (id) => ({
        isTextBased: () => true,
        send: async () => {
          if (id === 'globalLogChannel') globalSent = true;
        },
      }),
    },
  };

  const embed = buildModLogEmbed({ title: 'Test Log', reason: 'Test reason' });
  await sendLogEmbed({ guild: fakeGuild, config: fakeConfig, getGuildConfig, client: fakeClient }, embed);

  assert.equal(guildSent, true);
  assert.equal(globalSent, true);
});

test('sendLogEmbed skips global log when skipGlobalLog is true', async () => {
  let guildSent = false;
  let globalSent = false;

  const fakeGuild = {
    id: 'guild1',
    name: 'Test Guild',
    channels: {
      fetch: async (id) => ({
        isTextBased: () => true,
        send: async () => {
          if (id === 'guildLogChannel') guildSent = true;
          if (id === 'globalLogChannel') globalSent = true;
        },
      }),
    },
  };

  const fakeConfig = {
    globalLogChannelId: 'globalLogChannel',
  };

  const getGuildConfig = () => ({
    logChannelId: 'guildLogChannel',
  });

  const fakeClient = {
    channels: {
      fetch: async (id) => ({
        isTextBased: () => true,
        send: async () => {
          if (id === 'globalLogChannel') globalSent = true;
        },
      }),
    },
  };

  const embed = buildModLogEmbed({ title: 'Honeypot Triggered', reason: 'Honeypot softban' });
  await sendLogEmbed({ guild: fakeGuild, config: fakeConfig, getGuildConfig, client: fakeClient, skipGlobalLog: true }, embed);

  assert.equal(guildSent, true);
  assert.equal(globalSent, false);
});

test('buildModLogEmbed handles invalid extraFields and objects without throwing', () => {
  // Regression test: ensure shapeshift validation errors are never thrown
  const embed = buildModLogEmbed({
    title: 'AI output blocked',
    moderator: { username: 'testuser', tag: 'testuser#1234' },
    target: null,
    reason: 'Sanitized (leak)'.repeat(100), // very long reason
    extraFields: [
      { name: 'Normal', value: 'hello' },
      { name: 'ObjectValue', value: { maxLength: 1024 } }, // the exact bug from production!
      { name: 'EmptyValue', value: '' },
      { name: '', value: 'empty name' },
      null, // null entry in array
      { name: 'LongValue', value: 'x'.repeat(2000) },
      { name: 'LongName'.repeat(50), value: 'test' },
    ],
  });

  assert.ok(embed);
  const data = embed.toJSON();
  assert.ok(data.title);
  assert.ok(Array.isArray(data.fields));

  // Verify all fields conform to Discord limits: name <= 256, value <= 1024, non-empty
  for (const field of data.fields) {
    assert.equal(typeof field.name, 'string');
    assert.equal(typeof field.value, 'string');
    assert.ok(field.name.length >= 1 && field.name.length <= 256);
    assert.ok(field.value.length >= 1 && field.value.length <= 1024);
  }

  // Verify the object value was converted to JSON string and not left as object
  const objectField = data.fields.find((f) => f.name === 'ObjectValue');
  assert.ok(objectField);
  assert.equal(objectField.value, '{"maxLength":1024}');

  // Verify empty value received safe fallback '-'
  const emptyValField = data.fields.find((f) => f.name === 'EmptyValue');
  assert.ok(emptyValField);
  assert.equal(emptyValField.value, '-');
});

test('buildModLogEmbed caps total fields at 25', () => {
  const extraFields = [];
  for (let i = 0; i < 30; i++) {
    extraFields.push({ name: `Field ${i}`, value: `Val ${i}` });
  }
  const embed = buildModLogEmbed({
    title: 'Many fields',
    reason: 'Testing field limit',
    extraFields,
  });
  const data = embed.toJSON();
  assert.ok(data.fields.length <= 25);
});
