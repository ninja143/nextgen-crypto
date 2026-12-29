import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureLedgerAccount,
  ensureUserLedgerAccount,
  postLedgerTransactionInTransaction
} from './ledgerService.js';
import { LedgerValidationError, validateLedgerTransaction } from './ledgerValidation.js';

const input = {
  transactionRef: 'ledger-test-atomic-001',
  transactionType: 'INTERNAL_TRANSFER',
  scope: 'ledger:test-atomic',
  idempotencyKey: 'ledger-request-001',
  createdBy: 7,
  metadata: { source: 'unit-test' },
  entries: [
    { accountId: 10, side: 'DEBIT', assetCode: 'USDT', amount: '12.34000001' },
    { accountId: 20, side: 'CREDIT', assetCode: 'USDT', amount: '12.34000001' }
  ]
};

test('posts balanced ledger entries inside a caller-owned transaction', async () => {
  const normalized = validateLedgerTransaction(input);
  const statements = [];
  const client = {
    async query(sql, params = []) {
      statements.push({ sql, params });
      if (sql.includes('SELECT id, request_hash, status, response_body')) {
        return { rows: [{ id: 1, request_hash: normalized.requestHash, status: 'PROCESSING', response_body: null }] };
      }
      if (sql.includes('SELECT id FROM ledger_accounts')) return { rows: [{ id: params[0] }] };
      if (sql.includes('INSERT INTO ledger_transactions')) return { rows: [{ id: 99, transaction_ref: input.transactionRef }] };
      if (sql.includes('SELECT asset_code')) return { rows: [] };
      return { rows: [] };
    }
  };

  const result = await postLedgerTransactionInTransaction(client, input);
  assert.deepEqual(result, { id: '99', transactionRef: input.transactionRef, status: 'POSTED' });
  assert.equal(statements.filter((item) => item.sql.includes('INSERT INTO ledger_entries')).length, 2);
  assert.ok(statements.some((item) => item.sql.includes("SET status = 'POSTED'")));
  assert.ok(statements.some((item) => item.sql.includes("SET status = 'SUCCEEDED'")));
  assert.ok(!statements.some((item) => item.sql === 'BEGIN' || item.sql === 'COMMIT'));
});

test('returns the stored response for a successful idempotent replay', async () => {
  const normalized = validateLedgerTransaction(input);
  const statements = [];
  const stored = { id: '44', transactionRef: 'ledger-test-atomic-001', status: 'POSTED' };
  const client = {
    async query(sql) {
      statements.push(sql);
      if (sql.includes('SELECT id, request_hash, status, response_body')) {
        return { rows: [{ id: 1, request_hash: normalized.requestHash, status: 'SUCCEEDED', response_body: stored }] };
      }
      return { rows: [] };
    }
  };

  const result = await postLedgerTransactionInTransaction(client, input);
  assert.deepEqual(result, stored);
  assert.equal(statements.some((sql) => sql.includes('INSERT INTO ledger_transactions')), false);
});

test('rejects reuse of a ledger idempotency key with a different request hash', async () => {
  const client = {
    async query(sql) {
      if (sql.includes('SELECT id, request_hash, status, response_body')) {
        return { rows: [{ id: 1, request_hash: 'f'.repeat(64), status: 'PROCESSING', response_body: null }] };
      }
      return { rows: [] };
    }
  };
  await assert.rejects(
    () => postLedgerTransactionInTransaction(client, input),
    LedgerValidationError
  );
});

test('validates audit actor types and defaults user/system actors', () => {
  assert.equal(validateLedgerTransaction(input).actorType, 'USER');
  assert.equal(validateLedgerTransaction({ ...input, createdBy: null }).actorType, 'SYSTEM');
  assert.equal(validateLedgerTransaction({ ...input, actorType: 'ADMIN' }).actorType, 'ADMIN');
  assert.throws(
    () => validateLedgerTransaction({ ...input, actorType: 'ROOT' }),
    LedgerValidationError
  );
});

test('creates a user liability account and marks a zero legacy balance as seeded', async () => {
  const statements = [];
  const client = {
    async query(sql, params = []) {
      statements.push({ sql, params });
      if (sql.includes('SELECT id, account_code, asset_code, account_type')) {
        return { rows: [{ id: 12, account_code: 'user:7', asset_code: 'USDT', account_type: 'USER_LIABILITY', user_id: 7, is_active: true }] };
      }
      if (sql.includes('SELECT metadata FROM ledger_accounts')) return { rows: [{ metadata: {} }] };
      return { rows: [] };
    }
  };

  const account = await ensureUserLedgerAccount(client, { userId: 7, assetCode: 'USDT', openingBalance: '0.00000000' });
  assert.equal(account.id, 12);
  assert.ok(statements.some((item) => item.sql.includes("jsonb_set") && item.sql.includes("opening_balance_seeded")));
  assert.equal(statements.some((item) => item.sql.includes('INSERT INTO ledger_transactions')), false);
});

test('rejects a conflicting existing ledger account definition', async () => {
  const client = {
    async query(sql) {
      if (sql.includes('SELECT id, account_code, asset_code, account_type')) {
        return { rows: [{ id: 12, account_code: 'user:7', asset_code: 'USDT', account_type: 'PLATFORM_ASSET', user_id: null, is_active: true }] };
      }
      return { rows: [] };
    }
  };
  await assert.rejects(
    () => ensureLedgerAccount(client, { accountCode: 'user:7', assetCode: 'USDT', accountType: 'USER_LIABILITY', userId: 7 }),
    LedgerValidationError
  );
});
