import test from 'node:test';
import assert from 'node:assert/strict';
import { assertLegacyOrderExecutionSupported } from './legacyOrderExecutionGuard.js';

test('fails closed for every legacy order type until durable reservation and settlement are integrated', () => {
  for (const type of ['limit', 'market', 'stop_limit', 'stop_market', 'trailing_stop', 'iceberg']) {
    assert.throws(
      () => assertLegacyOrderExecutionSupported(type),
      /durable matching, funds reservation, and ledger-backed settlement/
    );
  }
});

test('normalizes order type before applying the legacy execution guard', () => {
  assert.throws(
    () => assertLegacyOrderExecutionSupported('  LIMIT  '),
    /Orders are temporarily unavailable/
  );
});

test('rejects unknown values only through the caller validation, not by treating them as executable', () => {
  assert.equal(assertLegacyOrderExecutionSupported(''), undefined);
});
