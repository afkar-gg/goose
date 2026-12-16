const DEFAULT_SKILL_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_OUTPUT_CHARS = 2_000;

class SkillRegistry {
  constructor() {
    this.skills = new Map();
  }

  register(skill) {
    if (!skill || typeof skill.name !== 'string') {
      throw new Error('Invalid skill: must provide a skill with a valid name');
    }
    const name = skill.name.trim();
    if (this.skills.has(name)) {
      throw new Error(`Skill "${name}" is already registered`);
    }
    this.skills.set(name, skill);
    return this;
  }

  unregister(name) {
    return this.skills.delete(String(name).trim());
  }

  hasSkill(name) {
    return this.skills.has(String(name).trim());
  }

  getSkill(name) {
    return this.skills.get(String(name).trim());
  }

  listSkills() {
    return Array.from(this.skills.values());
  }

  getOpenAiTools() {
    return Array.from(this.skills.values()).map((skill) => skill.toOpenAiTool());
  }

  checkPermissions(member, channel, requiredPerms = []) {
    if (!Array.isArray(requiredPerms) || requiredPerms.length === 0) return true;
    if (!member) return false;

    let perms = null;
    if (channel && typeof channel.permissionsFor === 'function') {
      try {
        perms = channel.permissionsFor(member);
      } catch {
        perms = null;
      }
    }
    if (!perms) {
      perms = member.permissions;
    }
    if (!perms || typeof perms.has !== 'function') {
      return false;
    }

    try {
      if (perms.has('Administrator')) return true;
    } catch {
      // Ignore permission inspection failures
    }

    return requiredPerms.every((perm) => {
      try {
        return perms.has(perm);
      } catch {
        return false;
      }
    });
  }

  async execute(name, args = {}, context = {}, options = {}) {
    const skillName = String(name || '').trim();
    const skill = this.skills.get(skillName);

    if (!skill) {
      return {
        ok: false,
        output: `Error: Skill "${skillName}" is not available.`,
        error: `Skill "${skillName}" not found`,
      };
    }

    const { member, channel, guild } = context;
    const botMember = guild?.members?.me || context.client?.user;

    if (skill.requiredUserPermissions.length > 0) {
      const userAllowed = this.checkPermissions(member, channel, skill.requiredUserPermissions);
      if (!userAllowed) {
        return {
          ok: false,
          output: `Permission denied: User lacks required permissions to use skill "${skillName}".`,
          error: 'User lacks required permissions',
        };
      }
    }

    if (skill.requiredBotPermissions.length > 0) {
      const botAllowed = this.checkPermissions(botMember, channel, skill.requiredBotPermissions);
      if (!botAllowed) {
        return {
          ok: false,
          output: `Permission denied: Bot lacks required permissions to perform skill "${skillName}".`,
          error: 'Bot lacks required permissions',
        };
      }
    }

    const timeoutMs = Number(options.timeoutMs) || DEFAULT_SKILL_TIMEOUT_MS;
    const maxChars = Number(options.maxOutputChars) || DEFAULT_MAX_OUTPUT_CHARS;

    try {
      const executionPromise = skill.execute(args, context);
      const timeoutPromise = new Promise((_, reject) => {
        const timer = setTimeout(() => {
          const err = new Error(`Skill "${skillName}" timed out after ${timeoutMs}ms`);
          err.code = 'SKILL_TIMEOUT';
          reject(err);
        }, timeoutMs);
        if (typeof timer?.unref === 'function') timer.unref();
      });

      const rawResult = await Promise.race([executionPromise, timeoutPromise]);

      let outputStr = '';
      if (typeof rawResult === 'string') {
        outputStr = rawResult;
      } else if (rawResult !== null && rawResult !== undefined) {
        try {
          outputStr = JSON.stringify(rawResult, null, 2);
        } catch {
          outputStr = String(rawResult);
        }
      }

      if (outputStr.length > maxChars) {
        outputStr = `${outputStr.slice(0, maxChars)}...\n[Output truncated]`;
      }

      return {
        ok: true,
        output: outputStr || 'Operation completed successfully.',
      };
    } catch (err) {
      const errorMessage = err?.message || String(err);
      return {
        ok: false,
        output: `Error executing skill "${skillName}": ${errorMessage}`,
        error: errorMessage,
      };
    }
  }
}

module.exports = {
  SkillRegistry,
  DEFAULT_SKILL_TIMEOUT_MS,
  DEFAULT_MAX_OUTPUT_CHARS,
};
