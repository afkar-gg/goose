/**
 * Reply Target Tracker bridge
 * Delegates to canonical replySubsystem module.
 */
const { createReplyTargetTracker } = require('./replySubsystem');

module.exports = {
  createReplyTargetTracker,
};
