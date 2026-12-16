/**
 * AI Skills Framework Entry Point
 */

const { BaseSkill } = require('./baseSkill');
const { SkillRegistry } = require('./skillRegistry');
const { DiscordContextSkill } = require('./discordContextSkill');
const { WeaoSkill } = require('./weaoSkill');
const { WebSearchSkill } = require('./webSearchSkill');

/**
 * Creates and initializes a SkillRegistry pre-populated with default bot skills.
 * @param {object} [deps]
 * @returns {SkillRegistry}
 */
function createDefaultSkillRegistry(deps = {}) {
  const registry = new SkillRegistry();
  registry.register(new DiscordContextSkill());
  registry.register(new WeaoSkill(deps.weaoDeps));
  registry.register(new WebSearchSkill(deps.webSearchDeps));
  return registry;
}

module.exports = {
  BaseSkill,
  SkillRegistry,
  DiscordContextSkill,
  WeaoSkill,
  WebSearchSkill,
  createDefaultSkillRegistry,
};
