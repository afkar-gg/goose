function registerClientEvents({
  client,
  onError,
  onReady,
  onMessageCreate,
  onInteractionCreate,
  onGuildCreate,
  onGuildDelete,
} = {}) {
  if (!client) throw new Error('registerClientEvents requires client');

  if (typeof onError === 'function') {
    client.on('error', onError);
  }

  if (typeof onReady === 'function') {
    client.once('ready', onReady);
  }

  if (typeof onMessageCreate === 'function') {
    client.on('messageCreate', onMessageCreate);
  }

  if (typeof onInteractionCreate === 'function') {
    client.on('interactionCreate', onInteractionCreate);
  }

  if (typeof onGuildDelete === 'function') {
    client.on('guildDelete', onGuildDelete);
  }

  if (typeof onGuildCreate === 'function') {
    client.on('guildCreate', onGuildCreate);
  }
}

module.exports = {
  registerClientEvents,
};
