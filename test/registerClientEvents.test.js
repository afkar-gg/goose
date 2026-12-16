const test = require('node:test');
const assert = require('node:assert/strict');

const { registerClientEvents } = require('../src/discord/registerClientEvents');

test('registerClientEvents wires provided handlers to discord client events', () => {
  const seen = [];
  const client = {
    on: (eventName) => {
      seen.push(`on:${eventName}`);
    },
    once: (eventName) => {
      seen.push(`once:${eventName}`);
    },
  };

  registerClientEvents({
    client,
    onError: () => {},
    onReady: async () => {},
    onMessageCreate: async () => {},
    onInteractionCreate: async () => {},
    onGuildCreate: async () => {},
  });

  assert.deepEqual(seen, [
    'on:error',
    'once:ready',
    'on:messageCreate',
    'on:interactionCreate',
    'on:guildCreate',
  ]);
});
