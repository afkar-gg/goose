function handleAiServerLimitCommand({
  interaction,
  aiLimits,
  hasCreatorWhitelistAccess,
  hasModPermission,
  replies,
}) {
  const sub = String(interaction.options.getSubcommand('sub', false) || '').toLowerCase();
  const guildIdRaw = String(interaction.options.getString('server', false) || '').trim();
  const config = aiLimits.ensureLimits();

  const isAuthorizedAdmin =
    (typeof hasCreatorWhitelistAccess === 'function' && hasCreatorWhitelistAccess(config, interaction.user.id)) ||
    (typeof hasModPermission === 'function' && hasModPermission(interaction.memberPermissions || interaction.member));

  if (!isAuthorizedAdmin) {
    return replies.denied();
  }

  if (sub === 'view' || sub === 'reset') {
    const targetId = guildIdRaw || interaction.guildId || '';
    if (!targetId) return replies.invalid('provide a server id');
    const status = aiLimits.readStatus(targetId);
    if (sub === 'reset') {
      aiLimits.resetUsage(targetId);
      return replies.ok(`reset AI usage for server \`${targetId}\` (count back to 0)`);
    }
    return replies.ok(formatStatus(status));
  }

  if (sub === 'set') {
    const amountRaw = interaction.options.getInteger('amount', false);
    const amount = Number(amountRaw);
    if (!Number.isFinite(amount) || amount < 0) return replies.invalid('provide a non-negative amount');
    const targetId = guildIdRaw || interaction.guildId || '';
    if (!targetId) return replies.invalid('provide a server id');
    const res = aiLimits.setLimitForGuild(targetId, amount);
    if (!res.ok) return replies.invalid(res.error);
    return replies.ok(`set AI limit for server \`${targetId}\` to ${amount} per day`);
  }

  return replies.invalid('unknown ai-limit subcommand');
}

function handleAiUnlimitedCommand({
  interaction,
  aiLimits,
  hasCreatorWhitelistAccess,
  hasModPermission,
  replies,
}) {
  const sub = String(interaction.options.getSubcommand('sub', false) || '').toLowerCase();
  const guildIdRaw = String(interaction.options.getString('server', false) || '').trim();
  const config = aiLimits.ensureLimits();

  const isAuthorizedAdmin =
    (typeof hasCreatorWhitelistAccess === 'function' && hasCreatorWhitelistAccess(config, interaction.user.id)) ||
    (typeof hasModPermission === 'function' && hasModPermission(interaction.memberPermissions || interaction.member));

  if (!isAuthorizedAdmin) {
    return replies.denied();
  }

  const targetId = guildIdRaw || interaction.guildId || '';
  if (sub !== 'check' && !targetId) return replies.invalid('provide a server id');

  if (sub === 'add' || sub === 'remove') {
    const res = aiLimits.setUnlimited(targetId, sub === 'add');
    return replies.ok(
      res.unlimited
        ? `marked server \`${targetId}\` as unlimited AI usage`
        : `removed server \`${targetId}\` from unlimited AI usage`,
    );
  }

  if (sub === 'check') {
    const unlimited = aiLimits.isUnlimited(targetId);
    return replies.ok(
      unlimited
        ? `server \`${targetId}\` has unlimited AI usage`
        : `server \`${targetId}\` is NOT unlimited (limit ${aiLimits.getLimitForGuild(targetId)}/day)`,
    );
  }

  return replies.invalid('unknown ai-unlimited subcommand');
}

function handleAiUsageCommand({ interaction, aiLimits, hasModPermission, replies }) {
  const config = aiLimits.ensureLimits();
  const isAuthorizedAdmin =
    (typeof hasModPermission === 'function' && hasModPermission(interaction.memberPermissions || interaction.member)) ||
    (typeof interaction.member?.permissions?.has === 'function' &&
      interaction.member.permissions.has('Administrator'));

  if (!isAuthorizedAdmin) {
    return replies.denied();
  }

  const guildId = interaction.guildId || '';
  if (!guildId) return replies.invalid('run this inside a server');
  return replies.ok(formatStatus(aiLimits.readStatus(guildId)));
}

function formatStatus(status) {
  const limit = status.unlimited ? 'unlimited' : status.limit;
  const remaining = status.unlimited ? 'unlimited' : status.remaining;
  const resetLabel = status.unlimited
    ? 'n/a'
    : formatDurationHuman(status.resetsInMs);
  return [
    `server \`${status.guildId}\` AI usage`,
    `- limit: \`${limit}\` per day`,
    `- used: \`${status.count}\``,
    `- remaining: \`${remaining}\``,
    `- unlimited: \`${status.unlimited ? 'yes' : 'no'}\``,
    status.unlimited ? '' : `- resets in: \`${resetLabel}\``,
  ]
    .filter(Boolean)
    .join('\n');
}

function formatDurationHuman(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

module.exports = {
  handleAiLimitCommand: handleAiServerLimitCommand,
  handleAiUnlimitedCommand,
  handleAiUsageCommand,
};
