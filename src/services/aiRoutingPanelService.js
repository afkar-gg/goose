const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');

const MIN_WORD_THRESHOLD = 1;
const MAX_WORD_THRESHOLD = 1000;

const DEFAULT_AI_CIRCUMSTANCE_ROUTING = Object.freeze({
  enabled: true,
  longProvider: 'groq',
  longSecondaryProvider: 'huggingface',
  shortProvider: 'gemini',
  shortSecondaryProvider: 'groq',
  summarizeProvider: 'groq',
  summarizeSecondaryProvider: 'huggingface',
  translateProvider: 'huggingface',
  translateSecondaryProvider: 'groq',
  wordThreshold: 125,
});

const PROVIDER_OPTIONS = [
  { label: 'Google Gemini', value: 'gemini', description: 'Google Gemini API' },
  { label: 'Groq', value: 'groq', description: 'Fast inference provider with multiple models' },
  { label: 'HuggingFace', value: 'huggingface', description: 'HuggingFace router models' },
];

function buildSelectOptions(primary, secondary) {
  return PROVIDER_OPTIONS.map((opt) => {
    const isPrimary = opt.value === primary;
    const isSecondary = Boolean(secondary && opt.value === secondary && !isPrimary);
    let desc = opt.description;
    if (isPrimary) {
      desc = `[1st Primary] ${opt.description}`;
    } else if (isSecondary) {
      desc = `[2nd Secondary] ${opt.description}`;
    }
    return {
      ...opt,
      default: isPrimary || isSecondary,
      description: desc.length > 100 ? `${desc.slice(0, 97)}...` : desc,
    };
  });
}

function buildAiRoutingPanelPayload(config) {
  const routing = config?.aiCircumstanceRouting || DEFAULT_AI_CIRCUMSTANCE_ROUTING;

  const shortPrimary = String(routing.shortProvider || 'gemini').toLowerCase();
  const shortSecondary = String(routing.shortSecondaryProvider || '').toLowerCase();
  const longPrimary = String(routing.longProvider || 'groq').toLowerCase();
  const longSecondary = String(routing.longSecondaryProvider || '').toLowerCase();
  const summarizePrimary = String(routing.summarizeProvider || 'groq').toLowerCase();
  const summarizeSecondary = String(routing.summarizeSecondaryProvider || '').toLowerCase();
  const translatePrimary = String(routing.translateProvider || 'huggingface').toLowerCase();
  const translateSecondary = String(routing.translateSecondaryProvider || '').toLowerCase();
  const wordThreshold = Number(routing.wordThreshold) || 125;

  const container = new ContainerBuilder().setAccentColor(0x5865F2);

  const formatPair = (pri, sec) => (sec && sec !== pri ? `\`${pri}\` (1st) → \`${sec}\` (2nd)` : `\`${pri}\` (1st)`);

  const lines = [
    '## AI Routing Configuration',
    'Other providers are only used when the picked ones have no ready keys.',
    '',
    `**Short Context (< ${wordThreshold} words):** ${formatPair(shortPrimary, shortSecondary)}`,
    `**Long Context (≥ ${wordThreshold} words):** ${formatPair(longPrimary, longSecondary)}`,
    `**Summarize Provider:** ${formatPair(summarizePrimary, summarizeSecondary)}`,
    `**Translation Provider:** ${formatPair(translatePrimary, translateSecondary)}`,
    `**Word Threshold:** \`${wordThreshold}\` words`,
  ];

  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')));
  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

  const shortSelect = new StringSelectMenuBuilder()
    .setCustomId('airouting_short')
    .setMinValues(1)
    .setMaxValues(2)
    .setPlaceholder(`Short (< ${wordThreshold}w): 1st: ${shortPrimary}${shortSecondary ? `, 2nd: ${shortSecondary}` : ''}`)
    .addOptions(buildSelectOptions(shortPrimary, shortSecondary));

  const longSelect = new StringSelectMenuBuilder()
    .setCustomId('airouting_long')
    .setMinValues(1)
    .setMaxValues(2)
    .setPlaceholder(`Long (≥ ${wordThreshold}w): 1st: ${longPrimary}${longSecondary ? `, 2nd: ${longSecondary}` : ''}`)
    .addOptions(buildSelectOptions(longPrimary, longSecondary));

  const summarizeSelect = new StringSelectMenuBuilder()
    .setCustomId('airouting_summarize')
    .setMinValues(1)
    .setMaxValues(2)
    .setPlaceholder(`Summarize: 1st: ${summarizePrimary}${summarizeSecondary ? `, 2nd: ${summarizeSecondary}` : ''}`)
    .addOptions(buildSelectOptions(summarizePrimary, summarizeSecondary));

  const translateSelect = new StringSelectMenuBuilder()
    .setCustomId('airouting_translate')
    .setMinValues(1)
    .setMaxValues(2)
    .setPlaceholder(`Translation: 1st: ${translatePrimary}${translateSecondary ? `, 2nd: ${translateSecondary}` : ''}`)
    .addOptions(buildSelectOptions(translatePrimary, translateSecondary));

  const threshBtn = new ButtonBuilder()
    .setCustomId('airouting_thresh_edit')
    .setLabel('Set Word Threshold')
    .setStyle(ButtonStyle.Secondary);

  const resetBtn = new ButtonBuilder()
    .setCustomId('airouting_reset')
    .setLabel('Reset Defaults')
    .setStyle(ButtonStyle.Danger);

  const row1 = new ActionRowBuilder().addComponents(shortSelect);
  const row2 = new ActionRowBuilder().addComponents(longSelect);
  const row3 = new ActionRowBuilder().addComponents(summarizeSelect);
  const row4 = new ActionRowBuilder().addComponents(translateSelect);
  const row5 = new ActionRowBuilder().addComponents(threshBtn, resetBtn);

  container.addActionRowComponents(row1, row2, row3, row4, row5);

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

function buildWordThresholdModal(currentThreshold) {
  return new ModalBuilder()
    .setCustomId('airouting_thresh_modal')
    .setTitle('Word Threshold')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('airouting_thresh_value')
          .setLabel(`Words (${MIN_WORD_THRESHOLD}-${MAX_WORD_THRESHOLD})`)
          .setStyle(TextInputStyle.Short)
          .setMinLength(1)
          .setMaxLength(4)
          .setValue(String(Number(currentThreshold) || DEFAULT_AI_CIRCUMSTANCE_ROUTING.wordThreshold))
          .setRequired(true),
      ),
    );
}

function parseWordThreshold(raw) {
  const text = String(raw || '').trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value >= MIN_WORD_THRESHOLD && value <= MAX_WORD_THRESHOLD ? value : null;
}

module.exports = {
  buildAiRoutingPanelPayload,
  buildWordThresholdModal,
  parseWordThreshold,
  DEFAULT_AI_CIRCUMSTANCE_ROUTING,
  MIN_WORD_THRESHOLD,
  MAX_WORD_THRESHOLD,
};
