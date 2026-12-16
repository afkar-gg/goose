const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MessageFlags,
} = require('discord.js');

const { TERMS_URL, PRIVACY_URL } = require('./runtimeConfig');
const getTermsUrl = () => TERMS_URL;
const getPrivacyUrl = () => PRIVACY_URL;

function buildTermsAgreementPayload(userId) {
  const currentTermsUrl = getTermsUrl();
  const container = new ContainerBuilder().setAccentColor(0x5865F2);

  const headerText = [
    '## Terms of Service Agreement',
    currentTermsUrl ? `Before using the **/say** command, you must read and agree to the [Goose Terms of Service](${currentTermsUrl}).` : 'Before using **/say**, agree to the rules below.',
  ].join('\n');

  const acceptableUseText = [
    '### Acceptable Use Policy',
    'You must follow the acceptable use guidelines. You may **NOT** use Goose to:',
    '• Break Discord\'s rules, violate laws, or evade platform restrictions.',
    '• Harass, threaten, impersonate, spam, or abuse other people or communities.',
    '• Distribute malware, credential stealers, token stealers, or other harmful material.',
    '• Interfere with Goose, Discord, or any third-party provider used by the bot.',
    '',
    '*Access may be limited, blocked, or removed when abuse is detected.*',
  ].join('\n');

  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(headerText));
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(acceptableUseText));
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

  const agreeBtn = new ButtonBuilder()
    .setCustomId(`terms_agree:${userId || ''}`)
    .setLabel('I Agree')
    .setStyle(ButtonStyle.Success);

  const buttonRow = new ActionRowBuilder().addComponents(agreeBtn);
  if (currentTermsUrl) {
    buttonRow.addComponents(new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel('Read Terms')
      .setURL(currentTermsUrl));
  }
  container.addActionRowComponents(buttonRow);

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

function buildTermsAgreedSuccessPayload() {
  const currentTermsUrl = getTermsUrl();
  const container = new ContainerBuilder().setAccentColor(0x57f287);

  const successText = [
    '## Terms Agreed',
    currentTermsUrl ? `You have agreed to the [Goose Terms of Service](${currentTermsUrl}). You can now use the **/say** command.` : 'You agreed to the rules and can now use **/say**.',
  ].join('\n\n');

  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(successText));

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

module.exports = {
  TERMS_URL,
  PRIVACY_URL,
  getTermsUrl,
  getPrivacyUrl,
  buildTermsAgreementPayload,
  buildTermsAgreedSuccessPayload,
};
