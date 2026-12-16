function shouldIncludeAuthorFactsTarget({
  enabled,
  wantsMemberFacts,
  askedMemberTargets,
}) {
  if (!enabled || !wantsMemberFacts) return false;
  if (!Array.isArray(askedMemberTargets) || askedMemberTargets.length === 0) return false;

  const resolvableTargets = askedMemberTargets.filter((target) => {
    const id = String(target?.id || '').trim();
    return id.length > 0;
  });
  if (resolvableTargets.length === 0) return false;

  const hasExplicitNonAuthorTarget = resolvableTargets.some((target) => {
    const source = String(target?.lookupSource || '').trim().toLowerCase();
    if (!source) return false;
    return source !== 'self' && source !== 'author';
  });

  return !hasExplicitNonAuthorTarget;
}

function parseMemberFactLines(memberFactsBlock) {
  return String(memberFactsBlock || '')
    .split(/\r?\n/g)
    .map((line) => String(line || '').trim())
    .filter((line) => line.startsWith('- '));
}

function stripMemberFactBullet(line) {
  return String(line || '').replace(/^-+\s*/, '').trim();
}

function normalizeWhitespace(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function stripInternalIdentityBits(value) {
  return normalizeWhitespace(
    String(value || '')
      .replace(/\(id\s+\d+\)/gi, '')
      .replace(/\|\s*tag\s+[^:\n]+/gi, '')
  );
}

function formatUnresolvedMemberFact(name, info) {
  const safeName = name || 'that member';
  if (/multiple members match/i.test(info)) {
    return `i found multiple members for ${safeName}; use @mention or id`;
  }
  if (/unable to resolve that member name/i.test(info)) {
    return `i couldnt resolve ${safeName}; use @mention or id`;
  }
  if (/unable to find that user id/i.test(info)) {
    return `i couldnt find ${safeName} in this server; use a valid @mention or id`;
  }
  if (/unable to verify roles or permissions/i.test(info)) {
    return `i cant verify ${safeName}'s roles or permissions in this server yet`;
  }
  return '';
}

function formatResolvedMemberFact(name, info, includePermissions = false) {
  const safeName = name || 'that member';
  const rolesMatch = info.match(/\broles?\s+([^;]+?)(?=;\s*perms?\s+|$)/i);
  const permsMatch = info.match(/\bperms?\s+(.+)$/i);
  const roles = normalizeWhitespace(rolesMatch?.[1] || '');
  const perms = normalizeWhitespace(permsMatch?.[1] || '');

  if (roles && perms && includePermissions) return `${safeName} has roles ${roles}. key perms: ${perms}`;
  if (roles) return `${safeName} has roles ${roles}`;
  if (perms && includePermissions) return `${safeName} key perms: ${perms}`;
  if (perms) return `${safeName} has permissions configured`;

  const genericInfo = normalizeWhitespace(info);
  if (!genericInfo) return '';
  return `${safeName} has this info: ${genericInfo}`;
}

function buildMemberFactsFallbackText(memberFactsBlock, options = {}) {
  const includePermissions = !!options?.includePermissions;
  const lines = parseMemberFactLines(memberFactsBlock)
    .map((line) => {
      const raw = stripMemberFactBullet(line);
      if (!raw) return '';

      const splitAt = raw.indexOf(':');
      const left = splitAt >= 0 ? raw.slice(0, splitAt).trim() : raw.trim();
      const right = splitAt >= 0 ? raw.slice(splitAt + 1).trim() : '';

      const publicName = stripInternalIdentityBits(left) || 'that member';
      const publicInfo = stripInternalIdentityBits(right);

      const unresolved = formatUnresolvedMemberFact(publicName, publicInfo);
      if (unresolved) return unresolved;

      return formatResolvedMemberFact(publicName, publicInfo, includePermissions);
    })
    .filter(Boolean);

  if (lines.length === 0) return '';
  if (lines.length === 1) return `${lines[0]}.`;
  if (lines.length <= 3) return `${lines.join('. ')}.`;
  return `${lines.slice(0, 3).join('. ')}. +${lines.length - 3} more.`;
}

function looksUnsafeMemberFactsText(text) {
  const raw = String(text || '');
  if (!raw) return false;
  if (/\(id\s+\d{5,}\)/i.test(raw)) return true;
  if (/\|\s*tag\s+\S+/i.test(raw)) return true;
  if (/member facts:/i.test(raw)) return true;
  if (/^\s*-\s+[^:\n]{1,120}:\s*roles?\s+/im.test(raw) && /\bperms?\b/i.test(raw)) return true;
  return false;
}

function looksLikeMemberInfoDisclosureText(text) {
  const raw = String(text || '').trim();
  if (!raw) return false;
  const lower = raw.toLowerCase();

  if (looksUnsafeMemberFactsText(raw)) return true;
  if (/\buser\s*id\s*(?:is|:)\s*\d{5,}/i.test(raw)) return true;
  if (/\b(?:has|have)\s+roles?\s+/i.test(raw)) return true;
  if (/\bkey\s+perms?\s*:/i.test(raw)) return true;
  if (/\bperms?\s+(?:admin|manage guild|manage messages|ban|kick|timeout)\b/i.test(raw)) return true;
  if (/\b(?:admin|manage guild|manage messages|ban|kick|timeout)\s+(?:yes|no)\b/i.test(raw)) return true;
  if (/\b(?:display\s*name|username|nickname)\s*(?:is|:)\s*\S+/i.test(raw)) return true;

  const roleLike = /\broles?\b/.test(lower);
  const personLike = /\b(?:he|she|they|that member|that user|user|member|goose|alex)\b/.test(lower);
  return roleLike && personLike && /\b(?:has|is|are|with)\b/.test(lower);
}

function hasQuerySignal(text) {
  const raw = String(text || '').toLowerCase();
  if (!raw) return false;

  if (raw.includes('?')) return true;

  if (/(?:\bwhat\b|\bwho\b|\bwhich\b|\bwhere\b|\bwhen\b|\bhow\b)/i.test(raw)) return true;

  if (/(?:\bshow\b|\blist\b|\btell\b|\bgive\b|\bprovide\b|\bshare\b|\bdisplay\b|\bdescribe\b|\bcheck\b|\bsee\b|\blook\s*up\b|\bfind\b|\bverify\b|\bconfirm\b)/i.test(raw)) return true;

  if (/(?:\bdo|\bdoes|\bcan|\bcould|\bis|\bare|\bwas|\bwere)\s+[^\s]{1,40}\s+(?:have|got|hold)/i.test(raw)) return true;

  if (/<@!?\d{5,}>/.test(raw)) return true;
  if (/\b\d{5,}\b/.test(raw) && /\b(id|uid|user\s*id)\b/.test(raw)) return true;
  if (/\b(?:my|your|their|his|her|our)\b/.test(raw)) return true;

  return false;
}

function hasCreativeNonQueryIntent(text) {
  const raw = String(text || '').toLowerCase();
  if (!raw) return false;
  return /(write|draft|compose|make|build|generate|pen|craft|prepare|send|email|letter|message|mail)/i.test(raw);
}

function hasPermKeyword(text) {
  return /(\bperm\b|\bperms\b|\bpermission\b|\bpermissions\b|\bkey\s*perms?\b|\badmin\b|\bmanage\b|\bban\b|\bkick\b|\btimeout\b|\bmoderator\b|\bmod\s+perm)/i
    .test(String(text || ''));
}

function isExplicitMemberPermissionRequestText(text) {
  const raw = String(text || '');
  if (!hasPermKeyword(raw)) return false;
  if (hasCreativeNonQueryIntent(raw) && !hasQuerySignal(raw)) return false;
  return hasQuerySignal(raw);
}

function isExplicitMemberFactsRequestText(text) {
  const raw = String(text || '');
  const hasFactKeyword = /(\brole\b|\broles\b|\bperm\b|\bperms\b|\bpermission\b|\bpermissions\b|\busername\b|\buser\s*name\b|\bdisplay\s*name\b|\bnickname\b|\bprofile\s+name\b|\buser\s*id\b|\bmember\s*id\b|\buserid\b|\bmember\s+facts?\b|\bmember\s+info\b|\buser\s+info\b|\bserver\s+owner\b|\binfo\b|\bdetails\b|\bcheck\b|\blookup\b|\blook\s*up\b|\bprofile\b|\bstatus\b|\badmin\b|\bmod\b|\bmoderator\b|\bstaff\b|\bowner\b|\bmember\b|\buser\b|\bperson\b)/i
    .test(raw);
  const hasExplicitTarget = /<@!?\d{5,}>|\b\d{17,20}\b/.test(raw);
  const hasIdentityQuery = /(?:\bwho\b|\bwho's\b|\btell\s+(?:me\s+)?about\b|\bwhat\s+about\b|\bknow\s+about\b|\babout\b|\binfo\b|\bcheck\b|\bsee\b|\blook\s*up\b|\blookup\b|\bwhat\s+(?:is|are|does|has)\b|\bdo\s+you\s+know\b)/i.test(raw);

  if (hasExplicitTarget && (hasIdentityQuery || hasFactKeyword || hasQuerySignal(raw))) return true;
  if (!hasFactKeyword && !(hasExplicitTarget && hasIdentityQuery)) return false;
  if (hasCreativeNonQueryIntent(raw) && !hasQuerySignal(raw)) return false;
  return hasQuerySignal(raw);
}

function normalizeLooseText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[`'"’“”]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function memberFactIdentityHints(line) {
  const raw = stripMemberFactBullet(line);
  const beforeColon = raw.split(':')[0] || raw;
  const idMatch = beforeColon.match(/\(id\s+(\d+)\)/i);
  const id = idMatch ? String(idMatch[1]) : '';
  const name = beforeColon
    .replace(/\(id\s+\d+\)/gi, '')
    .replace(/\|\s*tag\s+.+$/i, '')
    .trim();
  return { id, name };
}

function memberFactLineAnswered(answer, line, { allowRoleOnly = false } = {}) {
  const { id, name } = memberFactIdentityHints(line);
  const normalizedName = normalizeLooseText(name);
  if (id && answer.includes(id)) return true;
  if (
    normalizedName &&
    normalizedName.length >= 2 &&
    answer.includes(normalizedName)
  )
    return true;

  if (!allowRoleOnly) return false;

  const rolesMatch = line.match(/\broles?\s+([^;]+?)(?=;\s*perms?\s+|$)/i);
  const actualRoles = rolesMatch ? normalizeWhitespace(rolesMatch[1]) : '';
  if (actualRoles && actualRoles.toLowerCase() !== 'none') {
    const actualRoleList = actualRoles
      .split(',')
      .map((r) => normalizeLooseText(r))
      .filter(Boolean);
    return actualRoleList.some(
      (role) => role.length > 0 && answer.includes(role),
    );
  }

  if (!actualRoles || actualRoles.toLowerCase() === 'none') {
    const noRoleSignals =
      /\b(no roles?|no role|without roles?|hasn?t got roles?|zero roles?|none|no perms?)\b/i;
    if (noRoleSignals.test(answer)) return true;
  }

  return false;
}

function isMemberFactsAnswerConfident(aiText, memberFactsBlock) {
  const answer = normalizeLooseText(aiText);
  const lines = parseMemberFactLines(memberFactsBlock);
  if (!answer || lines.length === 0) return false;

  const unresolvedFacts = lines.some((line) =>
    /multiple members match|unable to resolve|unable to verify|unable to find/i.test(
      line,
    ),
  );
  if (unresolvedFacts) {
    return /\b(unable|cant|can't|cannot|not verify|ambiguous|multiple)\b/.test(
      answer,
    );
  }

  if (lines.length > 1) {
    return lines.every((line) => memberFactLineAnswered(answer, line));
  }

  if (
    lines.length === 1 &&
    memberFactLineAnswered(answer, lines[0], { allowRoleOnly: false })
  ) {
    return true;
  }

  if (lines.length === 1) {
    const line = lines[0];
    const rolesMatch = line.match(/\broles?\s+([^;]+?)(?=;\s*perms?\s+|$)/i);
    const actualRoles = rolesMatch ? normalizeWhitespace(rolesMatch[1]) : '';

    if (actualRoles && actualRoles.toLowerCase() !== 'none') {
      const actualRoleList = actualRoles
        .split(',')
        .map((r) => r.trim().toLowerCase())
        .filter(Boolean);
      const hasAnyActualRole = actualRoleList.some(
        (role) => role.length > 0 && answer.includes(role),
      );
      if (!hasAnyActualRole) {
        return false;
      }
      return true;
    }

    if (!actualRoles || actualRoles.toLowerCase() === 'none') {
      const noRoleSignals =
        /\b(no roles?|no role|without roles?|hasn?t got roles?|zero roles?|none|no perms?)\b/i;
      if (noRoleSignals.test(answer)) return true;
      const hasRoleClaim =
        /\b(has roles?|is (?:a |an )?[a-z]+\b|role:|roles:)/i.test(answer);
      if (hasRoleClaim) return false;
    }
  }

  return false;
}

async function extractAskedMemberTargets(message, context = {}) {
  const targets = [];
  const content = String(message?.content || '');
  const botId = message?.client?.user?.id || context?.botUserId || '';
  const seen = new Set();

  const mentionMatches = content.matchAll(/<@!?(\d{15,22})>/g);
  for (const m of mentionMatches) {
    const id = m[1];
    if (botId && id === botId) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    targets.push({ id, lookupSource: 'mention', label: `<@${id}>` });
  }

  const idMatches = content.matchAll(/\b(\d{17,20})\b/g);
  for (const m of idMatches) {
    const id = m[1];
    if (botId && id === botId) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    targets.push({ id, lookupSource: 'id', label: id });
  }

  if (targets.length === 0 && message?.reference?.messageId && context?.repliedMessage?.author?.id) {
    const id = context.repliedMessage.author.id;
    if (!botId || id !== botId) {
      if (!seen.has(id)) {
        seen.add(id);
        targets.push({ id, lookupSource: 'reply', label: context.repliedMessage.author.tag || `<@${id}>` });
      }
    }
  }

  return targets;
}

function buildAuthorMemberFactsTarget(message) {
  if (!message?.author?.id) return null;
  return {
    id: message.author.id,
    lookupSource: 'author',
    label: message.member?.displayName || message.author.username || message.author.id,
  };
}

function shouldBuildMemberFactsContext(message, _context = {}) {
  if (!message?.guild) return false;
  const content = String(message?.content || '');
  return hasQuerySignal(content) || /<@!?\d{15,22}>/.test(content);
}

function filterAndSortMemberRoles(member, guild) {
  const rawRoles = member?.roles?.cache
    ? Array.from(member.roles.cache.values())
    : Array.isArray(member?.roles)
      ? member.roles
      : [];

  const validRoles = rawRoles
    .filter((r) => r && r.id !== guild?.id && r.name !== '@everyone')
    .sort((a, b) => (b.position || 0) - (a.position || 0));

  if (validRoles.length === 0) return 'none';

  let filtered = validRoles;
  if (validRoles.length > 3) {
    const withoutNoise = validRoles.filter(
      (r) => !/\b(level|lv\.?|divider|separator|color|colour|ping|announcement)\b/i.test(r.name || '')
    );
    if (withoutNoise.length > 0) {
      filtered = withoutNoise;
    }
  }

  return filtered.slice(0, 4).map((r) => r.name || String(r)).join(', ');
}

function formatKeyPermissions(member) {
  const perms = member?.permissions;
  if (!perms || typeof perms.has !== 'function') return 'admin no, manage guild no, manage messages no, ban no, kick no, timeout no';

  const admin = perms.has('Administrator') ? 'yes' : 'no';
  const manageGuild = perms.has('ManageGuild') ? 'yes' : 'no';
  const manageMessages = perms.has('ManageMessages') ? 'yes' : 'no';
  const ban = perms.has('BanMembers') ? 'yes' : 'no';
  const kick = perms.has('KickMembers') ? 'yes' : 'no';
  const timeout = perms.has('ModerateMembers') ? 'yes' : 'no';

  return `admin ${admin}, manage guild ${manageGuild}, manage messages ${manageMessages}, ban ${ban}, kick ${kick}, timeout ${timeout}`;
}

async function buildMemberFactsBlock(guild, targets = [], options = {}) {
  if (!guild || !Array.isArray(targets) || targets.length === 0) return '';

  const lines = [];
  for (const target of targets.slice(0, 5)) {
    const id = String(target?.id || '').trim();
    if (!id) continue;

    let member = null;
    if (guild.members?.cache?.has?.(id)) {
      member = guild.members.cache.get(id);
    }
    if (!member && typeof guild.members?.fetch === 'function') {
      member = await guild.members.fetch(id).catch(() => null);
    }

    if (!member) {
      lines.push(`- ${target.label || target.id}: unable to find that user id in this server; use a valid @mention or id`);
      continue;
    }

    const displayName = member.displayName || member.user?.username || target.label || id;
    const tag = member.user?.tag || member.user?.username || id;
    const rolesStr = filterAndSortMemberRoles(member, guild);
    const permsStr = formatKeyPermissions(member);

    lines.push(`- ${displayName} (id ${member.id}) | tag ${tag}: roles ${rolesStr}; perms ${permsStr}`);
  }

  if (lines.length === 0) return '';
  return `\nMember facts:\n${lines.join('\n')}`;
}

module.exports = {
  buildMemberFactsBlock,
  buildMemberFactsFallbackText,
  buildAuthorMemberFactsTarget,
  extractAskedMemberTargets,
  shouldBuildMemberFactsContext,
  looksUnsafeMemberFactsText,
  looksLikeMemberInfoDisclosureText,
  isExplicitMemberFactsRequestText,
  isExplicitMemberPermissionRequestText,
  shouldIncludeAuthorFactsTarget,
  isMemberFactsAnswerConfident,
  parseMemberFactLines,
  stripMemberFactBullet,
  normalizeLooseText,
  normalizeWhitespace,
};
