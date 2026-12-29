import test from 'node:test';
import assert from 'node:assert/strict';
import { hashApiSecret, hasApiPermission, safeHashEquals } from './apiKeyAuth.js';

test('hashes API secrets and compares hashes in constant-time helper', () => {
  const hash = hashApiSecret('secret-value');
  assert.equal(hash.length, 64);
  assert.equal(safeHashEquals(hash, hashApiSecret('secret-value')), true);
  assert.equal(safeHashEquals(hash, hashApiSecret('other-secret')), false);
  assert.equal(safeHashEquals('bad-hash', hash), false);
});

test('checks exact API scopes and wildcard scope', () => {
  assert.equal(hasApiPermission(['account:read'], 'account:read'), true);
  assert.equal(hasApiPermission(['account:read'], 'orders:write'), false);
  assert.equal(hasApiPermission(['*'], 'orders:write'), true);
});
