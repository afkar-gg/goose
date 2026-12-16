function isCreatorBypassUser(userId, creatorUserId) {
  const id = String(userId || '').trim();
  return !!id && id === String(creatorUserId || '').trim();
}

module.exports = { isCreatorBypassUser };
