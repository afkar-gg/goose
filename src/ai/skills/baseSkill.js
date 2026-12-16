class BaseSkill {
  constructor({
    name,
    description,
    parameters = { type: 'object', properties: {} },
    requiredUserPermissions = [],
    requiredBotPermissions = [],
  } = {}) {
    if (!name || typeof name !== 'string') {
      throw new Error('Skill name must be a non-empty string');
    }
    if (!description || typeof description !== 'string') {
      throw new Error('Skill description must be a non-empty string');
    }

    this.name = name.trim();
    this.description = description.trim();
    this.parameters = parameters && typeof parameters === 'object' ? parameters : { type: 'object', properties: {} };
    this.requiredUserPermissions = Array.isArray(requiredUserPermissions) ? requiredUserPermissions : [];
    this.requiredBotPermissions = Array.isArray(requiredBotPermissions) ? requiredBotPermissions : [];
  }

  toOpenAiTool() {
    return {
      type: 'function',
      function: {
        name: this.name,
        description: this.description,
        parameters: this.parameters,
      },
    };
  }

  async execute(_args = {}, _context = {}) {
    throw new Error(`execute() not implemented for skill "${this.name}"`);
  }
}

module.exports = {
  BaseSkill,
};
