const { getGuildByokKey } = require('../services/configService');
const GUIDE_COLOR = 0x5865f2;

function onOff(value) {
  return value ? 'on' : 'off';
}

function buildGuideStatus(guildCfg, config, guildId) {
  const knowledgeCount = Array.isArray(guildCfg?.knowledgeLines) ? guildCfg.knowledgeLines.length : 0;
  const autoRespondEnabled = guildCfg?.autoRespondEnabled !== false;
  const disabledCount = Array.isArray(guildCfg?.disabledCommands) ? guildCfg.disabledCommands.length : 0;
  const honeypotCount = Array.isArray(guildCfg?.honeypots) ? guildCfg.honeypots.length : 0;
  let byok = null;
  if (guildId) {
    try {
      byok = getGuildByokKey(guildId);
    } catch {
      byok = null;
    }
  }

  return {
    logChannelId: guildCfg?.logChannelId || '',
    honeypotCount,
    randomTriggerPercent: Number.isFinite(guildCfg?.aiRandomTriggerPercent) ? guildCfg.aiRandomTriggerPercent : 0,
    lowNoiseThreshold: Number.isFinite(guildCfg?.aiBusyChannelThreshold) ? guildCfg.aiBusyChannelThreshold : 0,
    webSearchEnabled: guildCfg?.webSearchEnabled !== false,
    weaoEnabled: !!guildCfg?.weaoEnabled,
    attachmentsEnabled: !!config?.allowAttachments,
    knowledgeCount,
    autoRespondEnabled,
    disabledCount,
    byokActive: !!byok,
    byokProvider: byok?.provider || '',
  };
}

function buildGuidePages(status) {
  return [
    {
      title: 'Goose Setup Guide (1/5) - Welcome',
      description: [
        'Everything Goose does here is controlled with slash commands, there is no text prefix anymore.',
        '',
        'This guide walks through the settings worth checking on a new server. Nothing here is required, Goose works out of the box, but a few minutes of setup makes it fit your server better.',
        '',
        'Run `/help` any time for the full command list, or `/creator` if you have creator/whitelist access.',
      ].join('\n'),
    },
    {
      title: 'Goose Setup Guide (2/5) - Server Basics',
      description: 'Core settings that shape how Goose behaves in this server.',
      fields: [
        {
          name: '/setlogchannel',
          value: status.logChannelId
            ? `Logging to <#${status.logChannelId}>`
            : 'Not set. Moderation and error events are not being logged anywhere.',
        },
        {
          name: '/honeypot',
          value: status.honeypotCount > 0
            ? `${status.honeypotCount} honeypot trap(s) configured`
            : 'No honeypot traps configured',
        },
      ],
    },
    {
      title: 'Goose Setup Guide (3/5) - AI Behavior',
      description: 'Tune how often Goose jumps into conversation and what it can use to answer.',
      fields: [
        {
          name: '/setrandomtrigger <0-10>',
          value: `Currently ${status.randomTriggerPercent}% chance of an unprompted reply`,
        },
        {
          name: '/setlownoise <0-25>',
          value: `Currently ${status.lowNoiseThreshold} messages/min before random replies pause`,
        },
        {
          name: '/websearch <on|off>',
          value: `Automatic web search is ${onOff(status.webSearchEnabled)} for this server`,
        },
        {
          name: '/weao <on|off>',
          value: `WEAO API lookups are ${onOff(status.weaoEnabled)} for this server`,
        },
      ],
    },
    {
      title: 'Goose Setup Guide (4/5) - Knowledge and Access',
      description: 'Give Goose server context, and control who it responds to and which commands are active.',
      fields: [
        {
          name: '/knowledge add|list|remove',
          value: `${status.knowledgeCount} knowledge line(s) saved`,
        },
        {
          name: '/autorespond add|show|off',
          value: `Auto-respond is currently ${onOff(status.autoRespondEnabled)}`,
        },
        {
          name: '/disable <command>',
          value: status.disabledCount > 0
            ? `${status.disabledCount} command(s) disabled in this server`
            : 'No commands disabled in this server',
        },
        {
          name: '/attachments <on|off>',
          value: `Attachment reading is currently ${onOff(status.attachmentsEnabled)} (bot-wide setting, creator only)`,
        },
      ],
    },
    {
      title: 'Goose Setup Guide (5/5) - Custom AI Keys',
      description: 'Bring your own provider key if the shared pool ever runs into rate limits. This is only worth doing when the shared keys run out of usage.',
      fields: [
        {
          name: '/setkey <provider> <key>',
          value: status.byokActive
            ? `Active, using a server-specific ${status.byokProvider.toUpperCase()} key`
            : 'Not set, this server is using the shared key pool',
        },
        {
          name: '/removekey',
          value: 'Removes a server key and falls back to the shared pool',
        },
        {
          name: '/keystatus',
          value: 'Check the current key status at any time',
        },
      ],
    },
  ];
}

function buildGuidePagePayload({ guildCfg, config, guildId, ownerId, page = 1 }) {
  const status = buildGuideStatus(guildCfg, config, guildId);
  const pages = buildGuidePages(status);
  const clampedPage = Math.min(Math.max(1, page), pages.length);
  const pageData = pages[clampedPage - 1];

  const embed = {
    color: GUIDE_COLOR,
    title: pageData.title,
    description: pageData.description,
    fields: pageData.fields,
    footer: { text: `Page ${clampedPage}/${pages.length}` },
  };

  // Raw component payloads go straight to the REST API, so they need the wire
  // shape (type plus custom_id) rather than builder style fields.
  const buttons = [
    {
      type: 2,
      custom_id: `guide_page:${ownerId}:${clampedPage - 1}`,
      label: 'Previous',
      style: 2,
      disabled: clampedPage <= 1,
    },
    {
      type: 2,
      custom_id: `guide_page:${ownerId}:${clampedPage + 1}`,
      label: 'Next',
      style: 2,
      disabled: clampedPage >= pages.length,
    },
  ];

  return { embed, buttons, page: clampedPage, totalPages: pages.length };
}

module.exports = {
  GUIDE_PAGE_COUNT: 5,
  buildGuideStatus,
  buildGuidePages,
  buildGuidePagePayload,
};
