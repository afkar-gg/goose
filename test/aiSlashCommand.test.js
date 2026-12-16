const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createAiSlashCommand,
  AI_SLASH_REPLY_BUTTON_PREFIX,
  AI_SLASH_REPLY_MODAL_PREFIX,
  AI_SLASH_REPLY_INPUT_ID,
} = require('../src/commands/aiSlashCommand');

function slashInteraction(prompt) {
  const interaction = {
    guildId: null,
    user: { id: 'u1', username: 'tester' },
    options: { getString: () => prompt },
    edits: [],
    replies: [],
    deferReply: async () => { interaction.deferred = true; },
    editReply: async (payload) => { interaction.edits.push(payload); },
    reply: async (payload) => { interaction.replies.push(payload); },
  };
  return interaction;
}

test('/ai answers the prompt with a reply button', async () => {
  let seenMessages = null;
  const ai = createAiSlashCommand({
    callAiInference: async ({ messages }) => { seenMessages = messages; return 'hey bestie'; },
    buildSystemPrompt: () => 'system rules',
  });
  const interaction = slashInteraction('hello goose');
  await ai.handleSlash(interaction);

  assert.equal(seenMessages[0].content, 'system rules');
  assert.equal(seenMessages.at(-1).content, 'tester: hello goose');
  assert.match(interaction.edits[0].content, /hello goose[\s\S]*hey bestie/);
  const button = interaction.edits[0].components[0].toJSON().components[0];
  assert.equal(button.label, 'Reply');
  assert.ok(button.custom_id.startsWith(AI_SLASH_REPLY_BUTTON_PREFIX));
  assert.deepEqual(interaction.edits[0].allowedMentions, { parse: [] });
});

test('reply button opens a modal and the modal continues the same conversation', async () => {
  const calls = [];
  const ai = createAiSlashCommand({
    callAiInference: async ({ messages }) => { calls.push(messages); return `answer ${calls.length}`; },
  });
  const first = slashInteraction('first question');
  await ai.handleSlash(first);
  const buttonId = first.edits[0].components[0].toJSON().components[0].custom_id;
  const sessionId = buttonId.slice(AI_SLASH_REPLY_BUTTON_PREFIX.length);

  let modal = null;
  const handledButton = await ai.handleComponent({
    customId: buttonId,
    isButton: () => true,
    showModal: async (value) => { modal = value.toJSON(); },
  });
  assert.equal(handledButton, true);
  assert.equal(modal.custom_id, `${AI_SLASH_REPLY_MODAL_PREFIX}${sessionId}`);

  const followUp = slashInteraction('');
  Object.assign(followUp, {
    customId: modal.custom_id,
    client: { user: { id: 'bot' } },
    message: { author: { id: 'bot' }, content: first.edits[0].content },
    isButton: () => false,
    isModalSubmit: () => true,
    fields: { getTextInputValue: (id) => (id === AI_SLASH_REPLY_INPUT_ID ? 'second question' : '') },
  });
  await ai.handleComponent(followUp);

  const history = calls[1].map((message) => message.content);
  assert.ok(history.includes(first.edits[0].content));
  assert.match(followUp.edits[0].content, /answer 2/);
});

test('expired conversations and failures answer instead of hanging', async () => {
  let clock = 0;
  const ai = createAiSlashCommand({
    callAiInference: async () => { throw new Error('down'); },
    now: () => clock,
  });
  const interaction = slashInteraction('hi');
  await ai.handleSlash(interaction);
  assert.match(interaction.edits[0].content, /couldnt reach the ai/);
  assert.equal(ai.sessionCount(), 0);

  const expired = { customId: `${AI_SLASH_REPLY_BUTTON_PREFIX}missing`, isButton: () => true, replies: [] };
  expired.reply = async (payload) => { expired.replies.push(payload); };
  await ai.handleComponent(expired);
  assert.match(expired.replies[0].content, /expired/);
});

test('sessions are pruned after the TTL so memory stays bounded', async () => {
  let clock = 0;
  const ai = createAiSlashCommand({ callAiInference: async () => 'ok', now: () => clock });
  await ai.handleSlash(slashInteraction('a'));
  await ai.handleSlash(slashInteraction('b'));
  assert.equal(ai.sessionCount(), 2);
  clock += 120_000;
  ai.prune();
  assert.equal(ai.sessionCount(), 0);
});

test('rate limited users get an ephemeral notice', async () => {
  let called = false;
  const ai = createAiSlashCommand({
    callAiInference: async () => { called = true; return 'ok'; },
    checkRateLimit: () => false,
  });
  const interaction = slashInteraction('hi');
  await ai.handleSlash(interaction);
  assert.equal(called, false);
  assert.equal(interaction.replies[0].flags, 64);
});

test('/ai includes an optional attachment in the prompt', async () => {
  let seen = null;
  const ai = createAiSlashCommand({
    callAiInference: async ({ messages }) => { seen = messages; return 'nice pic'; },
    describeAttachments: async (list) => `[attachment image: ${list[0].name} | caption: a sunset]`,
  });
  const interaction = slashInteraction('what is this');
  interaction.options.getAttachment = () => ({ name: 'photo.png', url: 'https://cdn/photo.png' });
  await ai.handleSlash(interaction);
  assert.match(seen.at(-1).content, /a sunset/);
  assert.match(interaction.edits[0].content, /photo\.png/);
});

test('Ask-Goose replies to the selected message with a reply button', async () => {
  let seen = null;
  const ai = createAiSlashCommand({
    callAiInference: async ({ messages }) => { seen = messages; return 'that take is wild'; },
  });
  const interaction = slashInteraction('');
  interaction.targetMessage = {
    content: 'pineapple belongs on pizza',
    author: { username: 'friend' },
    attachments: new Map(),
  };
  await ai.handleAskMessage(interaction);
  assert.match(seen.at(-1).content, /message from friend/);
  assert.match(seen.at(-1).content, /pineapple belongs on pizza/);
  assert.match(interaction.edits[0].content, /friend:\*\* pineapple/);
  assert.match(interaction.edits[0].content, /that take is wild/);
  assert.ok(interaction.edits[0].components.length === 1);
});

test('Ask-Goose refuses empty messages', async () => {
  const ai = createAiSlashCommand({ callAiInference: async () => 'x' });
  const interaction = slashInteraction('');
  interaction.targetMessage = { content: '', author: { username: 'a' }, attachments: new Map() };
  await ai.handleAskMessage(interaction);
  assert.equal(interaction.replies[0].flags, 64);
});
