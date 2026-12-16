const { version: packageVersion } = require('../../package.json');
const { createCooldownTracker } = require('../utils/cooldown');

const versionCooldown = createCooldownTracker({ cooldownMs: 15_000 });

function buildVersionReply(userId) {
  if (!versionCooldown.hit(userId)) return null;
  return `i am currently at v${packageVersion} bestie`;
}

module.exports = {
  buildVersionReply,
  versionCooldown,
};
