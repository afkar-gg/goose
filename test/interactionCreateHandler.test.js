const test = require('node:test');
const assert = require('node:assert/strict');

const { createInteractionCreateHandler } = require('../src/discord/interactionCreateHandler');

function buildDeps(overrides = {}) {
  return {
    pendingApiListPanels: new Map(),
    API_LIST_PANEL_TTL_MS: 30_000,
    buildModelListPagePayload: () => ({}),
    buildApiListPagePayload: () => ({}),
    mentionReviewSubsystem: {
      handleButtonInteraction: async () => false,
    },
    sayDraftSubsystem: {
      handleButtonInteraction: async () => false,
      handleModalSubmit: async () => false,
    },
    getGuildConfig: () => ({ prefix: 's.' }),
    config: {},
    DEFAULT_PREFIX: 's.',
    MODERATION_SLASH_COMMANDS: ['setprefix'],
    client: { guilds: { fetch: async () => null }, ws: { ping: 10 } },
    buildHelpText: () => 'help',
    buildHelpEmbeds: () => [{ title: 'help' }],
    dmHelp: async () => {},
    handleModerationSlashCommand: async () => false,
    hasBanPermission: () => true,
    hasModPermission: () => true,
    parseDurationToMs: () => null,
    parseDurationToSeconds: () => null,
    normalizeBanDeleteSeconds: () => null,
    formatDuration: () => '1h',
    getRandomTriggerPercentForGuild: () => 5,
    clampRandomTriggerPercent: (n) => n,
    formatPercent: (n) => String(n),
    EXEMPT_USER_ID: 'x',
    saveConfig: () => {},
    buildModLogEmbed: () => ({}),
    sendLogEmbed: async () => {},
    PermissionsBitField: { Flags: {} },
    hasCreatorWhitelistAccess: () => false,
    pickRoast: () => 'no',
    neutralizeMentions: (v) => v,
    allowedMentionsAiSafe: () => ({}),
    parseUserIdToken: (v) => v,
    CREATOR_USER_ID: 'creator',
    sendWithMentionReview: async () => ({ reviewed: false, sent: true }),
    allowedMentionsSafe: () => ({}),
    toEmbedFieldValue: (v) => String(v || ''),
    isUserAiBlacklisted: () => false,
    ...overrides,
  };
}

test('api list button replies with expiration when panel is missing', async () => {
  let replied = null;
  const handler = createInteractionCreateHandler(buildDeps());

  await handler({
    isButton: () => true,
    isChatInputCommand: () => false,
    customId: 'apilist:abc:1',
    user: { id: 'u1' },
    reply: async (payload) => {
      replied = payload;
    },
    update: async () => {},
  });

  assert.equal(String(replied?.content || '').includes('expired'), true);
});

test('api list select menu switches provider and status', async () => {
  const pendingApiListPanels = new Map([
    ['abc', {
      ownerId: 'u1',
      panelType: 'api-keys',
      createdAt: Date.now(),
      providerStates: {
        groq: { ready: [{ masked: 'g1', stats: {} }], rl: [] },
        huggingface: { ready: [], rl: [{ masked: 'h1', stats: {}, blockedUntilAt: Date.now() + 1000 }] },
        gemini: { ready: [{ masked: 'gm1', stats: {} }], rl: [] },
      },
      providerOptions: [{ provider: 'huggingface', status: 'rl', label: 'HF rate-limited', description: '1 cooling key' }],
      selectedProvider: 'groq',
      selectedStatus: 'ready',
      entries: [{ masked: 'g1', stats: {} }],
      providerLabel: 'Groq',
    }],
  ]);
  let payload = null;
  const handler = createInteractionCreateHandler(buildDeps({
    pendingApiListPanels,
    buildApiListPagePayload: (input) => {
      payload = input;
      return { content: 'updated' };
    },
  }));

  await handler({
    isButton: () => false,
    isStringSelectMenu: () => true,
    isChatInputCommand: () => false,
    customId: 'apilistselect:abc',
    values: ['huggingface:rl'],
    user: { id: 'u1' },
    update: async () => {},
  });

  assert.equal(payload.selectedProvider, 'huggingface');
  assert.equal(payload.selectedStatus, 'rl');
  assert.equal(payload.providerLabel, 'Hugging Face (Rate Limited)');
});

test('api list select menu switches to google gemini provider', async () => {
  const pendingApiListPanels = new Map([
    ['abc', {
      ownerId: 'u1',
      panelType: 'api-keys',
      createdAt: Date.now(),
      providerStates: {
        groq: { ready: [{ masked: 'g1', stats: {} }], rl: [] },
        huggingface: { ready: [{ masked: 'h1', stats: {} }], rl: [] },
        gemini: { ready: [{ masked: 'gm1', stats: {} }], rl: [] },
      },
      providerOptions: [{ provider: 'gemini', status: 'ready', label: 'Google Gemini ready', description: '1 ready key' }],
      selectedProvider: 'huggingface',
      selectedStatus: 'ready',
      entries: [{ masked: 'h1', stats: {} }],
      providerLabel: 'Hugging Face',
    }],
  ]);
  let payload = null;
  const handler = createInteractionCreateHandler(buildDeps({
    pendingApiListPanels,
    buildApiListPagePayload: (input) => {
      payload = input;
      return { content: 'updated' };
    },
  }));

  await handler({
    isButton: () => false,
    isStringSelectMenu: () => true,
    isChatInputCommand: () => false,
    customId: 'apilistselect:abc',
    values: ['gemini:ready'],
    user: { id: 'u1' },
    update: async () => {},
  });

  assert.equal(payload.selectedProvider, 'gemini');
  assert.equal(payload.selectedStatus, 'ready');
  assert.equal(payload.providerLabel, 'Google Gemini');
});

test('say draft buttons are routed through say draft subsystem', async () => {
  let sayButtonCalls = 0;
  const handler = createInteractionCreateHandler(buildDeps({
    sayDraftSubsystem: {
      handleButtonInteraction: async () => {
        sayButtonCalls += 1;
        return true;
      },
      handleModalSubmit: async () => false,
    },
  }));

  await handler({
    isButton: () => true,
    isChatInputCommand: () => false,
    customId: 'sayDraft:confirm:d1',
  });

  assert.equal(sayButtonCalls, 1);
});

test('say reply modals are routed through say draft subsystem', async () => {
  let sayModalCalls = 0;
  const handler = createInteractionCreateHandler(buildDeps({
    sayDraftSubsystem: {
      handleButtonInteraction: async () => false,
      handleModalSubmit: async () => {
        sayModalCalls += 1;
        return true;
      },
    },
  }));

  await handler({
    isButton: () => false,
    isModalSubmit: () => true,
    isChatInputCommand: () => false,
    customId: 'sayReply:d1',
  });

  assert.equal(sayModalCalls, 1);
});

test('blacklisted slash command users are blocked before command handling', async () => {
  let moderationCalls = 0;
  let replyPayload = null;
  const handler = createInteractionCreateHandler(buildDeps({
    isUserAiBlacklisted: () => true,
    handleModerationSlashCommand: async () => {
      moderationCalls += 1;
      return false;
    },
  }));

  await handler({
    isButton: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => true,
    guildId: 'g1',
    user: { id: 'blocked' },
    commandName: 'ping',
    reply: async (payload) => {
      replyPayload = payload;
    },
  });

  assert.equal(moderationCalls, 0);
  assert.match(String(replyPayload?.content || ''), /blacklisted/i);
  assert.equal(replyPayload?.ephemeral, true);
});

test('blacklisted button and modal users are blocked before subsystem routing', async () => {
  let buttonCalls = 0;
  let modalCalls = 0;
  const replies = [];
  const handler = createInteractionCreateHandler(buildDeps({
    isUserAiBlacklisted: () => true,
    sayDraftSubsystem: {
      handleButtonInteraction: async () => {
        buttonCalls += 1;
        return true;
      },
      handleModalSubmit: async () => {
        modalCalls += 1;
        return true;
      },
    },
  }));

  await handler({
    isButton: () => true,
    isModalSubmit: () => false,
    isChatInputCommand: () => false,
    guildId: 'g1',
    user: { id: 'blocked' },
    customId: 'sayDraft:confirm:d1',
    reply: async (payload) => {
      replies.push(payload);
    },
  });

  await handler({
    isButton: () => false,
    isModalSubmit: () => true,
    isChatInputCommand: () => false,
    guildId: 'g1',
    user: { id: 'blocked' },
    customId: 'sayReply:d1',
    reply: async (payload) => {
      replies.push(payload);
    },
  });

  assert.equal(buttonCalls, 0);
  assert.equal(modalCalls, 0);
  assert.equal(replies.length, 2);
  assert.equal(replies.every((payload) => payload.ephemeral === true), true);
});

test('guild-only slash commands are rejected in dms', async () => {
  let moderationCalls = 0;
  let replyPayload = null;
  const handler = createInteractionCreateHandler(buildDeps({
    handleModerationSlashCommand: async () => {
      moderationCalls += 1;
      return false;
    },
  }));

  await handler({
    isButton: () => false,
    isChatInputCommand: () => true,
    guildId: null,
    commandName: 'setprefix',
    reply: async (payload) => {
      replyPayload = payload;
    },
  });

  assert.equal(String(replyPayload?.content || '').includes('only be used in a server'), true);
  assert.equal(moderationCalls, 0);
});

test('disabled slash commands are blocked before dispatch', async () => {
  let moderationCalls = 0;
  let replyPayload = null;
  const handler = createInteractionCreateHandler(buildDeps({
    getGuildConfig: () => ({ prefix: 's.', disabledCommands: ['setprefix'] }),
    MODERATION_SLASH_COMMANDS: ['setprefix'],
    handleModerationSlashCommand: async () => {
      moderationCalls += 1;
      return true;
    },
  }));

  await handler({
    isButton: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => true,
    guildId: 'g1',
    guild: { id: 'g1' },
    user: { id: 'u1' },
    commandName: 'setprefix',
    reply: async (payload) => {
      replyPayload = payload;
    },
  });

  assert.equal(moderationCalls, 0);
  assert.match(String(replyPayload?.content || ''), /disabled/i);
  assert.equal(replyPayload?.ephemeral, true);
});

test('creator command dms the full help list to creator-whitelisted users', async () => {
  const dmCalls = [];
  let replyPayload = null;
  const handler = createInteractionCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => true,
    dmHelp: async (user, prefix, options) => {
      dmCalls.push({ userId: user?.id, prefix, options });
    },
  }));

  await handler({
    isButton: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => true,
    guildId: null,
    guild: null,
    user: { id: 'creator1' },
    commandName: 'creator',
    reply: async (payload) => {
      replyPayload = payload;
    },
  });

  assert.deepEqual(dmCalls, [{ userId: 'creator1', prefix: 's.', options: { includeAll: true } }]);
  assert.equal(replyPayload?.ephemeral, true);
  assert.match(String(replyPayload?.content || ''), /DM/i);
});

test('creator command is denied for non-whitelisted users', async () => {
  let dmCalls = 0;
  let replyPayload = null;
  const handler = createInteractionCreateHandler(buildDeps({
    hasCreatorWhitelistAccess: () => false,
    dmHelp: async () => {
      dmCalls += 1;
    },
  }));

  await handler({
    isButton: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => true,
    guildId: null,
    guild: null,
    user: { id: 'u1' },
    commandName: 'creator',
    reply: async (payload) => {
      replyPayload = payload;
    },
  });

  assert.equal(dmCalls, 0);
  assert.equal(replyPayload?.ephemeral, true);
  assert.match(String(replyPayload?.content || ''), /creators and whitelisted/i);
});

test('creator bypass can run disabled slash commands', async () => {
  let moderationCalls = 0;
  const handler = createInteractionCreateHandler(buildDeps({
    getGuildConfig: () => ({ prefix: 's.', disabledCommands: ['setprefix'] }),
    MODERATION_SLASH_COMMANDS: ['setprefix'],
    CREATOR_USER_ID: 'creator-id',
    handleModerationSlashCommand: async () => {
      moderationCalls += 1;
      return true;
    },
  }));

  await handler({
    isButton: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => true,
    guildId: 'g1',
    guild: { id: 'g1' },
    user: { id: 'creator-id' },
    commandName: 'setprefix',
    reply: async () => {},
  });

  assert.equal(moderationCalls, 1);
});

test('ocrtemperature set updates global config for creator-whitelist users', async () => {
  const sentEmbeds = [];
  let replyPayload = null;
  const config = { ocrTemperature: 0.1 };
  const handler = createInteractionCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {},
    buildModLogEmbed: (payload) => payload,
    sendLogEmbed: async (_ctx, embed) => {
      sentEmbeds.push(embed);
    },
  }));

  await handler({
    isButton: () => false,
    isChatInputCommand: () => true,
    guildId: 'g1',
    guild: { id: 'g1' },
    user: { id: 'u1' },
    commandName: 'ocrtemperature',
    options: {
      getString: (name) => (name === 'action' ? 'set' : null),
      getNumber: (name) => (name === 'value' ? 0.65 : null),
    },
    reply: async (payload) => {
      replyPayload = payload;
    },
  });

  assert.equal(config.ocrTemperature, 0.65);
  assert.equal(String(replyPayload?.content || '').includes('0.65'), true);
  assert.equal(sentEmbeds.length, 1);
  assert.equal(sentEmbeds[0].title, 'Global OCR temperature updated');
});

test('blacklist add stores a timed expiry for creator-whitelist users', async () => {
  const config = { aiBlacklistUserIds: [], aiBlacklistExpiry: {} };
  const handler = createInteractionCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    parseDurationToMs: (value) => value === '1mo' ? 28 * 24 * 60 * 60 * 1000 : null,
    saveConfig: () => {},
  }));

  await handler({
    isButton: () => false,
    isChatInputCommand: () => true,
    guildId: 'g1',
    guild: { id: 'g1' },
    user: { id: 'creator' },
    commandName: 'blacklist',
    options: {
      getString: (name) => ({ action: 'add', duration: '1mo', userid: 'target' })[name] || null,
      getUser: () => null,
    },
    reply: async () => {},
  });

  assert.deepEqual(config.aiBlacklistUserIds, ['target']);
  assert.ok(config.aiBlacklistExpiry.target > Date.now());
});

test('global log user ID button reveals the ID only to moderators', async () => {
  let moderatorReply = null;
  const moderatorHandler = createInteractionCreateHandler(buildDeps({
    hasModPermission: () => true,
  }));
  await moderatorHandler({
    isButton: () => true,
    isChatInputCommand: () => false,
    customId: 'loguserid:123456789',
    user: { id: 'mod' },
    reply: async (payload) => { moderatorReply = payload; },
  });
  assert.equal(moderatorReply.content, 'User ID: `123456789`');
  assert.equal(moderatorReply.ephemeral, true);

  let deniedReply = null;
  const regularHandler = createInteractionCreateHandler(buildDeps({
    hasModPermission: () => false,
    hasCreatorWhitelistAccess: () => false,
  }));
  await regularHandler({
    isButton: () => true,
    isChatInputCommand: () => false,
    customId: 'loguserid:123456789',
    user: { id: 'user' },
    reply: async (payload) => { deniedReply = payload; },
  });
  assert.match(deniedReply.content, /moderator permissions/i);
  assert.equal(deniedReply.ephemeral, true);
});

test('airouting threshold button opens a modal and the modal saves the typed value', async () => {
  const config = {
    aiCircumstanceRouting: { enabled: true, longProvider: 'groq', shortProvider: 'gemini', wordThreshold: 125 },
  };
  let modal = null;
  let updatedPayload = null;
  const handler = createInteractionCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
  }));

  await handler({
    isButton: () => true,
    isChatInputCommand: () => false,
    customId: 'airouting_thresh_edit',
    user: { id: 'creator1' },
    showModal: async (value) => { modal = value.toJSON(); },
  });
  assert.equal(modal.custom_id, 'airouting_thresh_modal');

  const submit = (value) => handler({
    isButton: () => false,
    isModalSubmit: () => true,
    isChatInputCommand: () => false,
    customId: 'airouting_thresh_modal',
    user: { id: 'creator1' },
    fields: { getTextInputValue: () => value },
    update: async (payload) => { updatedPayload = payload; },
    reply: async () => {},
  });

  await submit('300');
  assert.equal(config.aiCircumstanceRouting.wordThreshold, 300);
  assert.ok(updatedPayload);

  await submit('nope');
  assert.equal(config.aiCircumstanceRouting.wordThreshold, 300);
});

test('airouting select menu supports primary and secondary toggle selection', async () => {
  const config = {
    creatorWhitelistUserIds: ['creator1'],
    aiCircumstanceRouting: {
      enabled: true,
      shortProvider: 'gemini',
      shortSecondaryProvider: 'groq',
      longProvider: 'groq',
      longSecondaryProvider: 'huggingface',
      wordThreshold: 125,
    },
  };

  const handler = createInteractionCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    saveConfig: () => {},
  }));

  // Selecting two options with existing primary retains primary and sets new one as secondary
  await handler({
    isButton: () => false,
    isChatInputCommand: () => false,
    isStringSelectMenu: () => true,
    customId: 'airouting_short',
    user: { id: 'creator1' },
    values: ['gemini', 'huggingface'],
    update: async () => {},
  });
  assert.equal(config.aiCircumstanceRouting.shortProvider, 'gemini');
  assert.equal(config.aiCircumstanceRouting.shortSecondaryProvider, 'huggingface');

  // Selecting single option sets it as primary and clears secondary
  await handler({
    isButton: () => false,
    isChatInputCommand: () => false,
    isStringSelectMenu: () => true,
    customId: 'airouting_short',
    user: { id: 'creator1' },
    values: ['huggingface'],
    update: async () => {},
  });
  assert.equal(config.aiCircumstanceRouting.shortProvider, 'huggingface');
  assert.equal(config.aiCircumstanceRouting.shortSecondaryProvider, '');
});

test('translate slash command defers interaction and edits reply with result', async () => {
  let deferred = false;
  let editedReply = null;

  const mockAiInference = async () => JSON.stringify({
    sourceLanguage: 'Spanish',
    sourceLangCode: 'ES',
    targetLanguage: 'English',
    targetLangCode: 'EN',
    langPair: 'ES-EN',
    translatedText: 'Hello friend',
    slangNotes: '',
  });

  const handler = createInteractionCreateHandler(buildDeps({
    callAiInference: mockAiInference,
  }));

  const interaction = {
    isButton: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => true,
    guildId: 'g1',
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    user: { id: 'u1' },
    commandName: 'translate',
    deferred: false,
    replied: false,
    options: {
      getString: (name) => {
        if (name === 'text') return 'Hola amigo';
        if (name === 'target_language') return 'English';
        return null;
      },
      getBoolean: () => null,
    },
    deferReply: async () => {
      deferred = true;
      interaction.deferred = true;
    },
    editReply: async (payload) => {
      editedReply = payload;
      interaction.replied = true;
      return payload;
    },
    reply: async () => {
      throw new Error('Should not call reply when deferred');
    },
  };

  await handler(interaction);

  assert.equal(deferred, true);
  assert.ok(editedReply && editedReply.embeds);
  assert.equal(editedReply.embeds[0].data.title, 'AI Translation [Spanish -> English]');
  assert.equal(editedReply.embeds[0].data.fields[0].value, 'Hola amigo');
  assert.equal(editedReply.embeds[0].data.fields[1].value, 'Hello friend');
});

test('translate slash command enables notes when the notes option is true', async () => {
  let editedReply = null;

  const handler = createInteractionCreateHandler(buildDeps({
    callAiInference: async () => 'LANG: Spanish\n---\nHello friend\nNOTES: "hola" is just hello',
  }));

  const interaction = {
    isButton: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => true,
    guildId: 'g1',
    guild: { id: 'g1' },
    channel: { id: 'c1' },
    user: { id: 'u1' },
    commandName: 'translate',
    deferred: false,
    replied: false,
    options: {
      getString: (name) => {
        if (name === 'text') return 'Hola amigo';
        if (name === 'target_language') return 'English';
        return null;
      },
      getBoolean: (name) => (name === 'notes' ? true : null),
    },
    deferReply: async () => {
      interaction.deferred = true;
    },
    editReply: async (payload) => {
      editedReply = payload;
      interaction.replied = true;
      return payload;
    },
    reply: async () => {
      throw new Error('Should not call reply when deferred');
    },
  };

  await handler(interaction);

  const fields = editedReply.embeds[0].data.fields;
  assert.equal(fields[1].value, 'Hello friend');
  assert.ok(fields.some((f) => f.name === 'Slang & Nuance Notes'), 'notes field should be present');
});

test('/blacklist list chunks output and uses followUp when list exceeds single message limit', async () => {
  const aiBlacklistUserIds = Array.from({ length: 150 }, (_, i) => `10000000000000000${i}`);
  const config = {
    creatorWhitelistUserIds: ['creator1'],
    aiBlacklistUserIds,
  };

  let initialReply = null;
  const followUps = [];

  const handler = createInteractionCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
  }));

  const interaction = {
    isButton: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => true,
    guildId: 'g1',
    user: { id: 'creator1' },
    commandName: 'blacklist',
    options: {
      getString: (name) => {
        if (name === 'action') return 'list';
        return null;
      },
      getUser: () => null,
    },
    reply: async (payload) => {
      initialReply = payload;
      interaction.replied = true;
    },
    followUp: async (payload) => {
      followUps.push(payload);
    },
  };

  await handler(interaction);

  assert.ok(initialReply);
  assert.ok(initialReply.embeds[0].title.includes('[1/'));
  assert.ok(followUps.length > 0);
  for (const page of [initialReply, ...followUps]) {
    assert.ok(page.embeds[0].description.length <= 4096);
  }
});

test('/blacklist add stores the reason and replies with a result embed', async () => {
  const config = { aiBlacklistUserIds: [] };
  const dms = [];
  let replyPayload = null;
  const handler = createInteractionCreateHandler(buildDeps({
    config,
    hasCreatorWhitelistAccess: () => true,
    client: {
      guilds: { fetch: async () => null },
      users: { fetch: async () => ({ send: async (text) => { dms.push(text); } }) },
    },
  }));

  await handler({
    isButton: () => false,
    isChatInputCommand: () => true,
    user: { id: 'creator' },
    commandName: 'blacklist',
    options: {
      getString: (name) => ({ action: 'add', userid: '123456789012', reason: 'spamming' })[name] || null,
      getUser: () => null,
    },
    reply: async (payload) => { replyPayload = payload; },
  });

  assert.deepEqual(config.aiBlacklistUserIds, ['123456789012']);
  assert.equal(config.aiBlacklistReasons['123456789012'], 'spamming');
  assert.equal(replyPayload.embeds[0].title, 'User blacklisted');
  assert.ok(replyPayload.embeds[0].fields.some((field) => field.name === 'Reason' && field.value === 'spamming'));
  assert.match(dms[0], /Reason: spamming/);
});

test('replyInteraction truncates payloads exceeding 2000 chars to avoid DiscordAPIError 50035', async () => {
  let repliedPayload = null;
  const handler = createInteractionCreateHandler(buildDeps({
    pickRoast: () => 'A'.repeat(2500),
    hasCreatorWhitelistAccess: () => false,
  }));

  const interaction = {
    isButton: () => false,
    isModalSubmit: () => false,
    isChatInputCommand: () => true,
    guildId: 'g1',
    user: { id: 'unauthorized_user' },
    commandName: 'blacklist',
    options: {
      getString: () => 'list',
      getUser: () => null,
    },
    reply: async (payload) => {
      repliedPayload = payload;
      interaction.replied = true;
    },
  };

  await handler(interaction);

  assert.ok(repliedPayload);
  assert.ok(repliedPayload.content.length <= 2000);
  assert.ok(repliedPayload.content.endsWith('...'));
});
