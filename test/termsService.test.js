const test = require('node:test');
const assert = require('node:assert/strict');
process.env.TERMS_URL = 'https://example.org/terms/';
process.env.PRIVACY_URL = 'https://example.org/privacy/';
const { MessageFlags, ButtonStyle } = require('discord.js');

const {
  TERMS_URL,
  PRIVACY_URL,
  getTermsUrl,
  getPrivacyUrl,
  buildTermsAgreementPayload,
  buildTermsAgreedSuccessPayload,
} = require('../src/services/termsService');

const {
  hasUserAgreedTerms,
  recordUserTermsAgreement,
} = require('../src/services/configService');

const { createInteractionCreateHandler } = require('../src/discord/interactionCreateHandler');

test('buildTermsAgreementPayload builds Discord Component v2 container with correct structure and bold NOT', () => {
  const payload = buildTermsAgreementPayload('user_456');

  assert.equal(payload.flags, MessageFlags.IsComponentsV2);
  assert.ok(Array.isArray(payload.components));
  assert.equal(payload.components.length, 1);

  const containerJson = payload.components[0].toJSON();
  assert.equal(containerJson.type, 17); // ContainerBuilder

  const textComponents = containerJson.components.filter((c) => c.type === 10);
  assert.ok(textComponents.length >= 2);

  // Header / Agreement
  assert.match(textComponents[0].content, /## Terms of Service Agreement/);
  assert.match(textComponents[0].content, /https:\/\/example\.org\/terms\//);

  // Acceptable Use section with bold NOT
  assert.match(textComponents[1].content, /### Acceptable Use Policy/);
  assert.match(textComponents[1].content, /You may \*\*NOT\*\* use Goose to:/);
  assert.match(textComponents[1].content, /Break Discord's rules/);
  assert.match(textComponents[1].content, /Harass, threaten, impersonate/);
  assert.match(textComponents[1].content, /Distribute malware/);
  assert.match(textComponents[1].content, /Interfere with Goose/);

  // Action row and buttons
  const actionRows = containerJson.components.filter((c) => c.type === 1);
  assert.equal(actionRows.length, 1);

  const buttons = actionRows[0].components;
  assert.equal(buttons.length, 2);

  // Agree button
  assert.equal(buttons[0].custom_id, 'terms_agree:user_456');
  assert.equal(buttons[0].label, 'I Agree');
  assert.equal(buttons[0].style, ButtonStyle.Success);

  // Link button
  assert.equal(buttons[1].url, 'https://example.org/terms/');
  assert.equal(buttons[1].label, 'Read Terms');
});

test('buildTermsAgreedSuccessPayload returns Component v2 confirmation payload', () => {
  const payload = buildTermsAgreedSuccessPayload();

  assert.equal(payload.flags, MessageFlags.IsComponentsV2);
  assert.ok(payload.components && payload.components.length === 1);

  const containerJson = payload.components[0].toJSON();
  assert.equal(containerJson.type, 17);

  const textComponents = containerJson.components.filter((c) => c.type === 10);
  assert.equal(textComponents.length, 1);
  assert.match(textComponents[0].content, /## Terms Agreed/);
  assert.match(textComponents[0].content, /You have agreed to the \[Goose Terms of Service\]/);
});

test('hasUserAgreedTerms and recordUserTermsAgreement manage terms state properly', () => {
  const config = {
    termsAgreedUserIds: ['user_existing'],
  };

  assert.equal(hasUserAgreedTerms(config, 'user_existing'), true);
  assert.equal(hasUserAgreedTerms(config, 'user_new'), false);
  assert.equal(hasUserAgreedTerms(config, null), false);

  const recorded = recordUserTermsAgreement(config, 'user_new');
  assert.equal(recorded, true);
  assert.equal(hasUserAgreedTerms(config, 'user_new'), true);
  assert.ok(config.termsAgreedUserIds.includes('user_new'));

  // Duplicate record returns false
  const duplicate = recordUserTermsAgreement(config, 'user_new');
  assert.equal(duplicate, false);
});

test('/say command gates first-time users with ephemeral Component v2 Terms reminder', async () => {
  let repliedPayload = null;
  const config = {
    termsAgreedUserIds: [],
  };

  const handler = createInteractionCreateHandler({
    config,
    getGuildConfig: () => ({}),
    hasModPermission: () => true,
    hasUserAgreedTerms: (cfg, id) => hasUserAgreedTerms(cfg, id),
    recordUserTermsAgreement: (cfg, id) => recordUserTermsAgreement(cfg, id),
  });

  const mockInteraction = {
    commandName: 'say',
    user: { id: 'user_first_timer' },
    memberPermissions: { has: () => true },
    isChatInputCommand: () => true,
    isButton: () => false,
    isStringSelectMenu: () => false,
    options: {
      getString: (name) => (name === 'text' ? 'Hello server!' : null),
    },
    channel: { id: 'c1', isTextBased: () => true },
    reply: async (payload) => {
      repliedPayload = payload;
      return payload;
    },
  };

  await handler(mockInteraction);

  assert.ok(repliedPayload);
  assert.equal(repliedPayload.ephemeral, true);
  assert.equal(repliedPayload.flags, MessageFlags.IsComponentsV2 | 64);
  assert.ok(Array.isArray(repliedPayload.components));

  const containerJson = repliedPayload.components[0].toJSON();
  const textComponents = containerJson.components.filter((c) => c.type === 10);
  assert.match(textComponents[0].content, /## Terms of Service Agreement/);
  assert.match(textComponents[1].content, /You may \*\*NOT\*\* use Goose to:/);
});

test('terms_agree button records agreement and updates component in-place', async () => {
  let updatedPayload = null;
  let savedConfig = false;
  const config = {
    termsAgreedUserIds: [],
  };

  const handler = createInteractionCreateHandler({
    config,
    saveConfig: () => { savedConfig = true; },
    getGuildConfig: () => ({}),
    hasUserAgreedTerms: (cfg, id) => hasUserAgreedTerms(cfg, id),
    recordUserTermsAgreement: (cfg, id) => {
      if (!cfg.termsAgreedUserIds.includes(id)) {
        cfg.termsAgreedUserIds.push(id);
        savedConfig = true;
        return true;
      }
      return false;
    },
  });

  const mockButtonInteraction = {
    customId: 'terms_agree:user_123',
    user: { id: 'user_123' },
    isButton: () => true,
    isChatInputCommand: () => false,
    isStringSelectMenu: () => false,
    update: async (payload) => {
      updatedPayload = payload;
      return payload;
    },
  };

  await handler(mockButtonInteraction);

  assert.ok(updatedPayload);
  assert.equal(updatedPayload.flags, MessageFlags.IsComponentsV2);
  assert.ok(config.termsAgreedUserIds.includes('user_123'));
  assert.equal(savedConfig, true);

  const containerJson = updatedPayload.components[0].toJSON();
  const textComponents = containerJson.components.filter((c) => c.type === 10);
  assert.match(textComponents[0].content, /## Terms Agreed/);
});

test('terms_agree button rejects click if clicked by a different user', async () => {
  let replyPayload = null;
  const config = {
    termsAgreedUserIds: [],
  };

  const handler = createInteractionCreateHandler({
    config,
    getGuildConfig: () => ({}),
    hasUserAgreedTerms: (cfg, id) => hasUserAgreedTerms(cfg, id),
    recordUserTermsAgreement: (cfg, id) => recordUserTermsAgreement(cfg, id),
  });

  const mockButtonInteraction = {
    customId: 'terms_agree:user_original',
    user: { id: 'user_intruder' },
    isButton: () => true,
    isChatInputCommand: () => false,
    isStringSelectMenu: () => false,
    reply: async (payload) => {
      replyPayload = payload;
      return payload;
    },
  };

  await handler(mockButtonInteraction);

  assert.ok(replyPayload);
  assert.equal(replyPayload.ephemeral, true);
  assert.match(replyPayload.content, /belongs to another user/i);
  assert.equal(config.termsAgreedUserIds.includes('user_intruder'), false);
});

test('termsService exports TERMS_URL, PRIVACY_URL, getTermsUrl, and getPrivacyUrl from configuration', () => {
  assert.equal(TERMS_URL, 'https://example.org/terms/');
  assert.equal(PRIVACY_URL, 'https://example.org/privacy/');
  assert.equal(getTermsUrl(), 'https://example.org/terms/');
  assert.equal(getPrivacyUrl(), 'https://example.org/privacy/');
  assert.ok(TERMS_URL.endsWith('/'));
  assert.ok(PRIVACY_URL.endsWith('/'));
});
