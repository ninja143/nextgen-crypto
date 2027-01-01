import test from 'node:test';
import assert from 'node:assert/strict';
import { assertLegacyOrderExecutionSupported } from './legacyOrderExecutionGuard.js';

test('allows order types that do not claim immediate execution', () => {
  assert.equal(assertLegacyOrderExecutionSupported('limit'), undefined);
  assert.equal(assertLegacyOrderExecutionSupported('iceberg'), undefined);
});

test('fails closed for market orders until durable settlement is integrated', () => {
  assert.throws(() => assertLegacyOrderExecutionSupported('market'), /durable matching, funds reservation, and ledger-backed settlement/);
  assert.throws(() => assertLegacyOrderExecutionSupported('stop_market'), /durable matching, funds reservation, and ledger-backed settlement/);
  assert.throws(() => assertLegacyOrderExecutionSupported('stop_limit'), /durable matching, funds reservation, and ledger-backed settlement/);
  assert.throws(() => assertLegacyOrderExecutionSupported('trailing_stop'), /durable matching, funds reservation, and ledger-backed settlement/);
});
