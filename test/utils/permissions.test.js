const test = require('node:test');
const assert = require('node:assert/strict');

const { getPermissions, hasAdministratorPermission } = require('../../src/utils/permissions');

test('getPermissions returns null for null source', () => {
  assert.equal(getPermissions(null), null);
});

test('getPermissions returns source if it has has method', () => {
  const mock = { has: () => true };
  assert.equal(getPermissions(mock), mock);
});

test('getPermissions returns permissions property', () => {
  const mock = { permissions: { has: () => true } };
  assert.equal(getPermissions(mock), mock.permissions);
});

test('hasAdministratorPermission returns true when admin', () => {
  const mock = { has: (flag) => flag === 8 };
  const PermissionsBitField = { Flags: { Administrator: 8 } };
  assert.equal(hasAdministratorPermission(mock, PermissionsBitField), true);
});

test('hasAdministratorPermission returns false when not admin', () => {
  const mock = { has: () => false };
  const PermissionsBitField = { Flags: { Administrator: 8 } };
  assert.equal(hasAdministratorPermission(mock, PermissionsBitField), false);
});

test('hasAdministratorPermission returns false for null source', () => {
  const PermissionsBitField = { Flags: { Administrator: 8 } };
  assert.equal(hasAdministratorPermission(null, PermissionsBitField), false);
});
