const { PermissionFlagsBits } = require('discord.js');

function getPermissions(source) {
  // source can be GuildMember, interaction.memberPermissions, etc.
  if (!source) return null;
  if (typeof source.has === 'function') return source; // PermissionsBitField
  if (source.permissions && typeof source.permissions.has === 'function') return source.permissions;
  return null;
}

function hasBanPermission(source) {
  const perms = getPermissions(source);
  return (
    perms?.has(PermissionFlagsBits.Administrator) ||
    perms?.has(PermissionFlagsBits.BanMembers)
  );
}

function hasModPermission(source) {
  const perms = getPermissions(source);
  return (
    perms?.has(PermissionFlagsBits.Administrator) ||
    perms?.has(PermissionFlagsBits.ManageGuild) ||
    perms?.has(PermissionFlagsBits.ManageMessages) ||
    perms?.has(PermissionFlagsBits.BanMembers) ||
    perms?.has(PermissionFlagsBits.KickMembers) ||
    perms?.has(PermissionFlagsBits.ModerateMembers)
  );
}

function hasAdministratorPermission(source, PermissionsBitField) {
  const perms = getPermissions(source);
  return !!perms?.has?.(PermissionsBitField.Flags.Administrator);
}

function hasEmbedLinksPermission(channel, me) {
  if (!channel) return true;
  if (!channel.guild) return true;
  if (typeof channel.permissionsFor !== 'function') return true;

  const botMember = me || channel.guild?.members?.me || channel.client?.user;
  if (!botMember) return true;

  try {
    const perms = channel.permissionsFor(botMember);
    if (!perms || typeof perms.has !== 'function') return true;

    const embedFlag = PermissionFlagsBits?.EmbedLinks ?? 'EmbedLinks';
    const adminFlag = PermissionFlagsBits?.Administrator ?? 'Administrator';

    return perms.has(embedFlag) || perms.has(adminFlag);
  } catch {
    return true;
  }
}

module.exports = {
  getPermissions,
  hasBanPermission,
  hasModPermission,
  hasAdministratorPermission,
  hasEmbedLinksPermission,
};
