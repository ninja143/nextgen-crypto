import test from 'node:test';
import assert from 'node:assert/strict';
import { LedgerValidationError, ledgerInternals, validateLedgerTransaction } from './ledgerValidation.js';

const balancedInput = {
  transactionRef: 'ledger-test-001',
  transactionType: 'INTERNAL_TRANSFER',
  scope: 'ledger:test',
  idempotencyKey: 'request-001',
  entries: [
    { accountId: 10, side: 'DEBIT', assetCode: 'USDT', amount: '12.34000001' },
    { accountId: 20, side: 'CREDIT', assetCode: 'USDT', amount: '12.34000001' }
  ]
};

test('converts decimal strings to exact 18-place atomic units', () => {
  assert.equal(ledgerInternals.fromAtomicUnits(ledgerInternals.toAtomicUnits('1.000000000000000001')), '1.000000000000000001');
  assert.equal(ledgerInternals.fromAtomicUnits(ledgerInternals.toAtomicUnits('42')), '42');
});

test('normalizes a balanced transaction without floating-point arithmetic', () => {
  const result = validateLedgerTransaction(balancedInput);
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].amount, '12.34000001');
  assert.equal(result.transactionType, 'INTERNAL_TRANSFER');
  assert.match(result.requestHash, /^[a-f0-9]{64}$/);
});

test('rejects a transaction whose debits and credits do not balance', () => {
  assert.throws(
    () => validateLedgerTransaction({
      ...balancedInput,
      entries: [
        { accountId: 10, side: 'DEBIT', assetCode: 'USDT', amount: '12' },
        { accountId: 20, side: 'CREDIT', assetCode: 'USDT', amount: '11.99' }
      ]
    }),
    LedgerValidationError
  );
});

test('balances each asset independently', () => {
  assert.throws(
    () => validateLedgerTransaction({
      ...balancedInput,
      entries: [
        { accountId: 10, side: 'DEBIT', assetCode: 'BTC', amount: '1' },
        { accountId: 20, side: 'CREDIT', assetCode: 'USDT', amount: '1' }
      ]
    }),
    /not balanced for BTC/
  );
});

test('rejects numeric amounts to avoid binary floating-point input', () => {
  assert.throws(
    () => validateLedgerTransaction({
      ...balancedInput,
      entries: [
        { accountId: 10, side: 'DEBIT', assetCode: 'USDT', amount: 0.1 },
        { accountId: 20, side: 'CREDIT', assetCode: 'USDT', amount: '0.1' }
      ]
    }),
    /decimal strings/
  );
});

test('rejects amounts with more than 18 decimal places', () => {
  assert.throws(
    () => validateLedgerTransaction({
      ...balancedInput,
      entries: [
        { accountId: 10, side: 'DEBIT', assetCode: 'USDT', amount: '0.0000000000000000001' },
        { accountId: 20, side: 'CREDIT', assetCode: 'USDT', amount: '0.0000000000000000001' }
      ]
    }),
    /at most 18 decimal places/
  );
});

test('rejects zero and negative amounts', () => {
  for (const amount of ['0', '-1']) {
    assert.throws(
      () => validateLedgerTransaction({
        ...balancedInput,
        entries: [
          { accountId: 10, side: 'DEBIT', assetCode: 'USDT', amount },
          { accountId: 20, side: 'CREDIT', assetCode: 'USDT', amount: '1' }
        ]
      }),
      LedgerValidationError
    );
  }
});

test('rejects invalid account ids and entry sides', () => {
  assert.throws(
    () => validateLedgerTransaction({
      ...balancedInput,
      entries: [
        { accountId: 0, side: 'DEBIT', assetCode: 'USDT', amount: '1' },
        { accountId: 20, side: 'CREDIT', assetCode: 'USDT', amount: '1' }
      ]
    }),
    /invalid accountId/
  );
  assert.throws(
    () => validateLedgerTransaction({
      ...balancedInput,
      entries: [
        { accountId: 10, side: 'CREDIT', assetCode: 'USDT', amount: '1' },
        { accountId: 20, side: 'CREDIT', assetCode: 'USDT', amount: '1' }
      ]
    }),
    /not balanced/
  );
});

test('hashes object metadata independently of key insertion order', () => {
  const first = validateLedgerTransaction({
    ...balancedInput,
    metadata: { source: 'api', details: { request: 'web', version: 1 } }
  });
  const second = validateLedgerTransaction({
    ...balancedInput,
    metadata: { details: { version: 1, request: 'web' }, source: 'api' }
  });
  assert.equal(first.requestHash, second.requestHash);
});

test('rejects amounts larger than the database numeric precision', () => {
  assert.throws(
    () => validateLedgerTransaction({
      ...balancedInput,
      entries: [
        { accountId: 10, side: 'DEBIT', assetCode: 'USDT', amount: '123456789012345678901' },
        { accountId: 20, side: 'CREDIT', assetCode: 'USDT', amount: '123456789012345678901' }
      ]
    }),
    /20 whole-number digits/
  );
});
