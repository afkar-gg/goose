/**
 * Reply Sender bridge
 * Delegates to canonical replySubsystem module.
 */
const { sendAiReplyGuaranteed } = require('./replySubsystem');

module.exports = {
  sendAiReplyGuaranteed,
};
