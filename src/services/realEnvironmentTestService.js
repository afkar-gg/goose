const { Client, GatewayIntentBits, PermissionsBitField } = require('discord.js');

const REQUIRED_PERMISSIONS = [
  'ViewChannel',
  'SendMessages',
  'ReadMessageHistory',
  'AddReactions',
  'EmbedLinks',
];

function checkBotGuildPermissions(guild, botUserId) {
  if (!guild || !botUserId) return { ok: false, missing: REQUIRED_PERMISSIONS, details: {} };
  const member = guild.members?.cache?.get(botUserId) || guild.members?.me;
  if (!member) return { ok: false, missing: REQUIRED_PERMISSIONS, details: {} };

  const perms = member.permissions;
  const missing = [];
  const details = {};

  for (const perm of REQUIRED_PERMISSIONS) {
    const bit = PermissionsBitField.Flags[perm];
    const has = bit ? perms.has(bit) : false;
    details[perm] = has;
    if (!has) missing.push(perm);
  }

  return {
    ok: missing.length === 0,
    missing,
    details,
  };
}

async function runRealEnvironmentSuite({ client, guildId, channelId = null, timeoutMs = 15000 } = {}) {
  const startedAt = Date.now();
  const report = {
    ok: false,
    guild: null,
    channel: null,
    bot: null,
    steps: [],
    totalDurationMs: 0,
    timestamp: new Date().toISOString(),
    error: null,
  };

  function recordStep(name, ok, extra = {}) {
    report.steps.push({
      name,
      ok,
      ...extra,
      timestamp: Date.now(),
    });
  }

  try {
    if (!client) {
      throw new Error('Discord client instance is required');
    }

    const botUser = client.user;
    report.bot = {
      id: botUser?.id || '',
      tag: botUser?.tag || '',
      ping: client.ws?.ping ?? -1,
    };
    recordStep('client_ready', !!botUser?.id);

    if (!guildId) {
      throw new Error('TEST_GUILD_ID is required');
    }

    const guildFetchStart = Date.now();
    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) {
      recordStep('guild_fetch', false, { durationMs: Date.now() - guildFetchStart });
      throw new Error(`Guild ${guildId} not found or bot is not a member`);
    }

    report.guild = {
      id: guild.id,
      name: guild.name,
      memberCount: guild.memberCount || 0,
    };
    recordStep('guild_fetch', true, { durationMs: Date.now() - guildFetchStart });

    const permCheck = checkBotGuildPermissions(guild, botUser?.id);
    recordStep('permission_check', permCheck.ok, permCheck);

    let targetChannel = null;
    if (channelId) {
      targetChannel = await client.channels.fetch(channelId).catch(() => null);
    }

    if (!targetChannel) {
      const fetchedChannels = await guild.channels?.fetch?.().catch(() => null);
      if (fetchedChannels) {
        targetChannel = fetchedChannels.find((ch) => (
          ch &&
          ch.isTextBased &&
          ch.isTextBased() &&
          !ch.isThread?.() &&
          ch.permissionsFor?.(botUser?.id)?.has(PermissionsBitField.Flags.SendMessages)
        ));
      }
    }

    if (!targetChannel && guild.channels?.cache) {
      targetChannel = guild.channels.cache.find((ch) => (
        ch.isTextBased &&
        ch.isTextBased() &&
        !ch.isThread?.() &&
        ch.permissionsFor?.(botUser?.id)?.has(PermissionsBitField.Flags.SendMessages)
      ));
    }

    if (!targetChannel) {
      recordStep('channel_resolution', false);
      throw new Error('No writable text channel found for real environment testing');
    }

    report.channel = {
      id: targetChannel.id,
      name: targetChannel.name,
    };
    recordStep('channel_resolution', true);

    const nonce = `test-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const sendStart = Date.now();
    const probeMessage = await targetChannel.send({
      content: `[RealEnvTest probe] ${nonce} - verifying server environment...`,
    });
    recordStep('message_send', !!probeMessage?.id, { durationMs: Date.now() - sendStart });

    const reactStart = Date.now();
    let reactionAdded = false;
    try {
      await probeMessage.react('⏳');
      reactionAdded = true;
    } catch {
      reactionAdded = false;
    }
    recordStep('reaction_add', reactionAdded, { durationMs: Date.now() - reactStart });

    const editStart = Date.now();
    await probeMessage.edit({
      content: `[RealEnvTest probe] ${nonce} - verified gateway & message roundtrip (editing complete).`,
    });
    recordStep('message_edit', true, { durationMs: Date.now() - editStart });

    const unreactStart = Date.now();
    try {
      if (probeMessage.reactions?.cache) {
        const r = probeMessage.reactions.cache.first();
        if (r && botUser?.id) {
          await r.users.remove(botUser.id).catch(() => {});
        }
      }
    } catch {}
    recordStep('reaction_remove', true, { durationMs: Date.now() - unreactStart });

    const cleanupStart = Date.now();
    await probeMessage.delete().catch(() => null);
    recordStep('cleanup', true, { durationMs: Date.now() - cleanupStart });

    report.ok = report.steps.every((s) => s.ok);
  } catch (err) {
    report.ok = false;
    report.error = err.message;
  } finally {
    report.totalDurationMs = Date.now() - startedAt;
  }

  return report;
}

async function runTestBotEnvironment({ token, guildId, channelId = null, timeoutMs = 20000 } = {}) {
  if (!token) {
    return {
      ok: false,
      error: 'Bot token is required',
      steps: [],
      totalDurationMs: 0,
    };
  }
  if (!guildId) {
    return {
      ok: false,
      error: 'Target server (guildId) is required',
      steps: [],
      totalDurationMs: 0,
    };
  }

  const createClient = (withMessageContent = true) => {
    const intents = [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildMessageReactions,
    ];
    if (withMessageContent) {
      intents.push(GatewayIntentBits.MessageContent);
    }
    return new Client({ intents });
  };

  let testClient = createClient(true);
  let disallowedIntents = false;

  try {
    try {
      await Promise.race([
        testClient.login(token),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Discord login timed out after 15s')), 15000)),
      ]);
    } catch (loginErr) {
      const errMsg = String(loginErr?.message || loginErr);
      if (errMsg.includes('Disallowed') || errMsg.includes('privileged') || errMsg.includes('DISALLOWED_INTENTS')) {
        disallowedIntents = true;
        await testClient.destroy().catch(() => {});
        testClient = createClient(false);
        await Promise.race([
          testClient.login(token),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Discord login timed out after 15s')), 15000)),
        ]);
      } else {
        throw loginErr;
      }
    }

    const report = await runRealEnvironmentSuite({
      client: testClient,
      guildId,
      channelId,
      timeoutMs,
    });

    if (disallowedIntents) {
      report.warnings = report.warnings || [];
      report.warnings.push('MessageContent privileged intent is not enabled in Developer Portal');
    }

    return report;
  } catch (err) {
    return {
      ok: false,
      bot: testClient?.user ? { id: testClient.user.id, tag: testClient.user.tag } : null,
      steps: [],
      totalDurationMs: 0,
      error: err.message || String(err),
    };
  } finally {
    await testClient.destroy().catch(() => {});
  }
}

function formatEnvironmentTestReport(report) {
  if (!report) return 'No report data available';

  const lines = ['**Real Environment Test Report**'];
  if (report.bot?.tag || report.bot?.id) {
    lines.push(`**Bot:** \`${report.bot.tag || 'Unknown'}\` (\`${report.bot.id}\`)`);
  }
  if (report.guild?.name || report.guild?.id) {
    const nameStr = report.guild.name ? `\`${report.guild.name}\` ` : '';
    lines.push(`**Server:** ${nameStr}(\`${report.guild.id}\`)`);
  }
  if (report.channel?.name || report.channel?.id) {
    lines.push(`**Channel:** #${report.channel.name || report.channel.id} (\`${report.channel.id}\`)`);
  }
  if (typeof report.bot?.ping === 'number' && report.bot.ping >= 0) {
    lines.push(`**WS Ping:** ${Math.round(report.bot.ping)}ms`);
  }
  if (typeof report.totalDurationMs === 'number') {
    lines.push(`**Duration:** ${report.totalDurationMs}ms`);
  }
  lines.push(`**Status:** ${report.ok ? 'ALL CHECKS PASSED' : 'FAILED'}`);

  if (report.error) {
    lines.push('', `**Error:** ${report.error}`);
    if (report.bot?.id && (report.error.includes('not found or bot is not a member') || report.error.includes('not a member'))) {
      lines.push(`• Invite test bot: <https://discord.com/oauth2/authorize?client_id=${report.bot.id}&scope=bot&permissions=8>`);
    }
  }

  if (report.warnings && report.warnings.length > 0) {
    lines.push('', '**Warnings:**');
    for (const warn of report.warnings) {
      lines.push(`• ${warn}`);
    }
  }

  if (report.steps && report.steps.length > 0) {
    lines.push('', '**Steps:**');
    for (const step of report.steps) {
      const duration = typeof step.durationMs === 'number' ? ` (${step.durationMs}ms)` : '';
      const status = step.ok ? 'Pass' : 'Fail';
      lines.push(`• \`${step.name}\`: ${status}${duration}`);
      if (!step.ok && step.missing && step.missing.length > 0) {
        lines.push(`  Missing permissions: ${step.missing.join(', ')}`);
      }
    }
  }

  return lines.join('\n');
}

async function runStandaloneRealEnvironmentTest(options = {}) {
  const token = options.token || process.env.DISCORD_TOKEN;
  const guildId = options.guildId || process.env.TEST_GUILD_ID;
  const channelId = options.channelId || process.env.TEST_CHANNEL_ID;

  if (!token || !guildId) {
    return {
      skipped: true,
      reason: 'Missing DISCORD_TOKEN or TEST_GUILD_ID in environment',
      steps: [],
      timestamp: new Date().toISOString(),
    };
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMessageReactions,
    ],
  });

  try {
    await client.login(token);
    return await runRealEnvironmentSuite({
      client,
      guildId,
      channelId,
      timeoutMs: options.timeoutMs || 20000,
    });
  } finally {
    client.destroy().catch(() => {});
  }
}

module.exports = {
  REQUIRED_PERMISSIONS,
  checkBotGuildPermissions,
  runRealEnvironmentSuite,
  runTestBotEnvironment,
  formatEnvironmentTestReport,
  runStandaloneRealEnvironmentTest,
};
