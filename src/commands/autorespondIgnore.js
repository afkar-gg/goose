const { normalizeSnowflakeList } = require('../utils/sanitize');

function buildTarget(type, id) {
  if ((type !== 'user' && type !== 'role') || !/^\d{6,}$/.test(String(id || ''))) return null;
  return { type, id: String(id) };
}

function parseAutorespondTargetArgs(args) {
  const tokens = Array.isArray(args) ? args.slice(1).map((arg) => String(arg || '').trim()).filter(Boolean) : [];
  if (!tokens.length) return null;

  const first = tokens[0].toLowerCase();
  const forcedType = first === 'role' || first === 'roles'
    ? 'role'
    : (first === 'user' || first === 'users' || first === 'member' || first === 'members' ? 'user' : '');
  const rawTarget = forcedType ? tokens[1] : tokens[0];
  if (!rawTarget) return null;

  const roleMention = rawTarget.match(/^<@&(\d+)>$/);
  if (roleMention) return forcedType && forcedType !== 'role' ? null : buildTarget('role', roleMention[1]);

  const userMention = rawTarget.match(/^<@!?(\d+)>$/);
  if (userMention) return forcedType && forcedType !== 'user' ? null : buildTarget('user', userMention[1]);

  const idMatch = rawTarget.match(/^(\d{6,})$/);
  if (!idMatch) return null;
  return buildTarget(forcedType || 'user', idMatch[1]);
}

function getSlashStringOption(options, name) {
  return typeof options?.getString === 'function' ? String(options.getString(name, false) || '').trim() : '';
}

function getSlashObjectOption(options, getterName, name) {
  return typeof options?.[getterName] === 'function' ? options[getterName](name, false) : null;
}

function resolveSlashAutorespondTarget(options) {
  const candidates = [];
  const user = getSlashObjectOption(options, 'getUser', 'user');
  const role = getSlashObjectOption(options, 'getRole', 'role');
  const userIdRaw = getSlashStringOption(options, 'userid');
  const roleIdRaw = getSlashStringOption(options, 'roleid');

  if (user?.id) candidates.push(buildTarget('user', user.id));
  if (userIdRaw) candidates.push(buildTarget('user', userIdRaw));
  if (role?.id) candidates.push(buildTarget('role', role.id));
  if (roleIdRaw) candidates.push(buildTarget('role', roleIdRaw));

  const valid = candidates.filter(Boolean);
  const unique = valid.filter((candidate, idx) =>
    valid.findIndex((other) => other.type === candidate.type && other.id === candidate.id) === idx
  );
  if (unique.length !== 1) return null;
  return unique[0];
}

function mentionAutorespondTarget(target) {
  if (!target) return '';
  return target.type === 'role' ? `<@&${target.id}>` : `<@${target.id}>`;
}

function formatAutorespondTargetLabel(target) {
  if (!target) return 'target';
  return target.type === 'role' ? 'role' : 'user';
}

function formatAutorespondIgnoredList(userIds, roleIds) {
  const users = normalizeSnowflakeList(userIds);
  const roles = normalizeSnowflakeList(roleIds);
  const userLines = users.length
    ? users.map((id, idx) => `${idx + 1}. <@${id}> (\`${id}\`)`)
    : ['(empty)'];
  const roleLines = roles.length
    ? roles.map((id, idx) => `${idx + 1}. <@&${id}> (\`${id}\`)`)
    : ['(empty)'];
  return [
    'Autorespond ignored targets:',
    '',
    'Users:',
    ...userLines,
    '',
    'Roles:',
    ...roleLines,
  ].join('\n');
}

module.exports = {
  normalizeSnowflakeList,
  parseAutorespondTargetArgs,
  resolveSlashAutorespondTarget,
  mentionAutorespondTarget,
  formatAutorespondTargetLabel,
  formatAutorespondIgnoredList,
};
