import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pool from '../../database/connections/database.js';
import { initializeDatabase } from '../../database/migrations/001_init.js';
import { up as initializeKycCompliance } from '../../database/migrations/003_kyc_compliance.js';
import { up as initializeInstitutional } from '../../database/migrations/011_institutional.js';
import { up as initializeLedger } from '../../database/migrations/014_ledger_foundation.js';
import { up as initializeLifecycle } from '../../database/migrations/015_transaction_lifecycle_hardening.js';
import { up as initializeCustodyGuardrails } from '../../database/migrations/105_custody_and_agent_guardrails.js';
import { up as initializeCompliance } from '../../database/migrations/106_compliance_and_api_keys.js';
import {
  ensureUserLedgerAccount,
  ensureInstitutionalSubAccountLedgerAccount,
  postLedgerTransactionInTransaction,
  postWalletBalanceDeltaInTransaction
} from './ledgerService.js';

test('PostgreSQL migrations, atomic ledger posting, idempotency and immutability', async () => {
  try {
    await initializeDatabase(pool);
    await initializeKycCompliance(pool);
    await initializeInstitutional(pool);
    await initializeCompliance(pool);
    await initializeCustodyGuardrails(pool);
    await initializeLedger(pool);
    await initializeLifecycle(pool);

    // These schema migrations must be safe to re-run after a partial deployment/restart.
    await initializeCompliance(pool);
    await initializeCustodyGuardrails(pool);

    const { rows: [policyCount] } = await pool.query(
      "SELECT COUNT(*)::int AS count FROM kyc_tier_policies WHERE tier IN ('pending', 'basic', 'verified', 'institutional')"
    );
    assert.equal(policyCount.count, 4);
    const { rows: [migrationTables] } = await pool.query(
      `SELECT
         to_regclass('public.custody_profiles') IS NOT NULL AS custody_profiles,
         to_regclass('public.agent_intents') IS NOT NULL AS agent_intents,
         to_regclass('public.aml_cases') IS NOT NULL AS aml_cases,
         to_regclass('public.api_key_usage_windows') IS NOT NULL AS api_key_usage_windows`
    );
    assert.deepEqual(migrationTables, {
      custody_profiles: true,
      agent_intents: true,
      aml_cases: true,
      api_key_usage_windows: true
    });

    const client = await pool.connect();
    let firstUserId;
    let secondUserId;
    let firstAccount;
    let secondAccount;
    let input;
    let posted;

    try {
      await client.query('BEGIN');
      const suffix = crypto.randomUUID();
      const { rows: [firstUser] } = await client.query(
        `INSERT INTO users (name, email, password)
         VALUES ('Ledger Integration A', $1, 'test-password') RETURNING id`,
        [`ledger-a-${suffix}@example.test`]
      );
      const { rows: [secondUser] } = await client.query(
        `INSERT INTO users (name, email, password)
         VALUES ('Ledger Integration B', $1, 'test-password') RETURNING id`,
        [`ledger-b-${suffix}@example.test`]
      );
      firstUserId = firstUser.id;
      secondUserId = secondUser.id;
      await client.query(
        `INSERT INTO wallets (user_id, balances)
         VALUES ($1, '{"USDT":100}'::jsonb), ($2, '{"USDT":0}'::jsonb)`,
        [firstUserId, secondUserId]
      );

      firstAccount = await ensureUserLedgerAccount(client, {
        userId: firstUserId,
        assetCode: 'USDT',
        openingBalance: '100'
      });
      secondAccount = await ensureUserLedgerAccount(client, {
        userId: secondUserId,
        assetCode: 'USDT',
        openingBalance: '0'
      });

      input = {
        transactionRef: `integration-transfer:${suffix}`,
        transactionType: 'WALLET_TRANSFER',
        scope: `integration-transfer:${firstUserId}`,
        idempotencyKey: `transfer:${suffix}`,
        createdBy: firstUserId,
        metadata: { recipientId: secondUserId, assetCode: 'USDT' },
        entries: [
          { accountId: firstAccount.id, side: 'DEBIT', assetCode: 'USDT', amount: '10.25' },
          { accountId: secondAccount.id, side: 'CREDIT', assetCode: 'USDT', amount: '10.25' }
        ]
      };
      posted = await postLedgerTransactionInTransaction(client, input);
      await client.query('COMMIT');
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { /* preserve original failure */ }
      throw err;
    } finally {
      client.release();
    }

    assert.equal(posted.status, 'POSTED');

    const { rows: balances } = await pool.query(
      `SELECT a.account_code,
              SUM(CASE WHEN e.entry_side = 'CREDIT' THEN e.amount ELSE -e.amount END)::text AS balance
       FROM ledger_accounts a
       JOIN ledger_entries e ON e.ledger_account_id = a.id
       WHERE a.id = ANY($1::bigint[])
       GROUP BY a.account_code
       ORDER BY a.account_code`,
      [[firstAccount.id, secondAccount.id]]
    );
    assert.deepEqual(balances.map((row) => row.balance), ['89.750000000000000000', '10.250000000000000000']);

    const replayClient = await pool.connect();
    try {
      await replayClient.query('BEGIN');
      const replay = await postLedgerTransactionInTransaction(replayClient, input);
      await replayClient.query('COMMIT');
      assert.deepEqual(replay, posted);
    } catch (err) {
      try { await replayClient.query('ROLLBACK'); } catch { /* preserve original failure */ }
      throw err;
    } finally {
      replayClient.release();
    }

    await assert.rejects(
      () => pool.query('UPDATE ledger_entries SET memo = $1 WHERE ledger_transaction_id = $2', ['tampered', posted.id]),
      /ledger entries are immutable/
    );

    await assert.rejects(
      () => pool.query(
        `INSERT INTO ledger_entries (ledger_transaction_id, ledger_account_id, entry_side, amount, asset_code)
         VALUES ($1, $2, 'DEBIT', 1, 'USDT')`,
        [posted.id, firstAccount.id]
      ),
      /only be added to draft transactions/
    );

    await assert.rejects(
      () => pool.query('UPDATE ledger_transactions SET description = $1 WHERE id = $2', ['tampered', posted.id]),
      /posted ledger transaction headers are immutable/
    );
    await assert.rejects(
      () => pool.query('UPDATE audit_events SET details = \'{}\'::jsonb WHERE resource_id = $1', [posted.id]),
      /audit events are immutable/
    );
    await assert.rejects(
      () => pool.query('UPDATE ledger_accounts SET account_code = $1 WHERE id = $2', ['changed-account', firstAccount.id]),
      /ledger account identity is immutable/
    );

    // Wallet deltas must update the wallet and ledger atomically in both directions.
    const walletUserId = (await pool.query(
      `INSERT INTO users (name, email, password)
       VALUES ('Wallet Delta Integration', $1, 'test-password') RETURNING id`,
      [`wallet-delta-${crypto.randomUUID()}@example.test`]
    )).rows[0].id;
    await pool.query(
      `INSERT INTO wallets (user_id, balances) VALUES ($1, '{"USDT":25}'::jsonb)`,
      [walletUserId]
    );
    const deltaClient = await pool.connect();
    try {
      await deltaClient.query('BEGIN');
      await postWalletBalanceDeltaInTransaction(deltaClient, {
        userId: walletUserId,
        assetCode: 'USDT',
        delta: '-5.00000000',
        transactionRef: `wallet-delta-debit:${crypto.randomUUID()}`,
        transactionType: 'WALLET_ADJUSTMENT',
        description: 'Integration debit'
      });
      await postWalletBalanceDeltaInTransaction(deltaClient, {
        userId: walletUserId,
        assetCode: 'USDT',
        delta: '2.00000000',
        transactionRef: `wallet-delta-credit:${crypto.randomUUID()}`,
        transactionType: 'WALLET_ADJUSTMENT',
        description: 'Integration credit'
      });
      await deltaClient.query('COMMIT');
    } catch (err) {
      try { await deltaClient.query('ROLLBACK'); } catch { /* preserve original failure */ }
      throw err;
    } finally {
      deltaClient.release();
    }
    const { rows: [walletAfterDelta] } = await pool.query(
      'SELECT balances->>\'USDT\' AS usdt FROM wallets WHERE user_id = $1',
      [walletUserId]
    );
    assert.equal(walletAfterDelta.usdt, '22');
    const { rows: [ledgerAfterDelta] } = await pool.query(
      `SELECT SUM(CASE WHEN e.entry_side = 'CREDIT' THEN e.amount ELSE -e.amount END)::text AS balance
       FROM ledger_accounts a JOIN ledger_entries e ON e.ledger_account_id = a.id
       WHERE a.user_id = $1 AND a.asset_code = 'USDT'`,
      [walletUserId]
    );
    assert.equal(ledgerAfterDelta.balance, '22.000000000000000000');
    const negativeClient = await pool.connect();
    try {
      await negativeClient.query('BEGIN');
      await assert.rejects(
        () => postWalletBalanceDeltaInTransaction(negativeClient, {
          userId: walletUserId,
          assetCode: 'USDT',
          delta: '-23.00000000',
          transactionRef: `wallet-delta-overdraw:${crypto.randomUUID()}`,
          transactionType: 'WALLET_ADJUSTMENT',
          description: 'Must reject overdraw'
        }),
        /Insufficient USDT wallet balance/
      );
      await negativeClient.query('ROLLBACK');
    } finally {
      negativeClient.release();
    }


    // Institutional sub-account opening balances are seeded once and subsequent
    // transfers must keep the ledger balance aligned with the JSONB balance.
    const institutionalOwnerId = (await pool.query(
      `INSERT INTO users (name, email, password)
       VALUES ('Institutional Ledger Integration', $1, 'test-password') RETURNING id`,
      [`institutional-ledger-${crypto.randomUUID()}@example.test`]
    )).rows[0].id;
    const { rows: [desk] } = await pool.query(
      `INSERT INTO institutional_desks (user_id, name) VALUES ($1, 'Ledger Test Desk') RETURNING id`,
      [institutionalOwnerId]
    );
    const { rows: [sub] } = await pool.query(
      `INSERT INTO institutional_sub_accounts (desk_id, code, balances) VALUES ($1, 'LEDGER1', '{"USDT":40}'::jsonb) RETURNING id`,
      [desk.id]
    );
    const institutionalClient = await pool.connect();
    try {
      await institutionalClient.query('BEGIN');
      const subLedger = await ensureInstitutionalSubAccountLedgerAccount(institutionalClient, {
        deskId: desk.id, subAccountId: sub.id, assetCode: 'USDT', openingBalance: '40', createdBy: institutionalOwnerId
      });
      await postLedgerTransactionInTransaction(institutionalClient, {
        transactionRef: `institutional-integration-transfer:${crypto.randomUUID()}`,
        transactionType: 'INSTITUTIONAL_TRANSFER',
        scope: `institutional-integration:${desk.id}`,
        idempotencyKey: `institutional-integration:${crypto.randomUUID()}`,
        createdBy: institutionalOwnerId,
        entries: [
          { accountId: subLedger.id, side: 'DEBIT', assetCode: 'USDT', amount: '7.5' },
          { accountId: firstAccount.id, side: 'CREDIT', assetCode: 'USDT', amount: '7.5' }
        ]
      });
      await institutionalClient.query('COMMIT');
    } catch (err) {
      try { await institutionalClient.query('ROLLBACK'); } catch { /* preserve original failure */ }
      throw err;
    } finally {
      institutionalClient.release();
    }
    const { rows: [institutionalLedgerBalance] } = await pool.query(
      `SELECT SUM(CASE WHEN e.entry_side = 'CREDIT' THEN e.amount ELSE -e.amount END)::text AS balance
       FROM ledger_entries e WHERE e.ledger_account_id = (
         SELECT id FROM ledger_accounts WHERE account_code = $1 AND asset_code = 'USDT'
       )`,
      [`institutional:desk:${desk.id}:sub:${sub.id}`]
    );
    assert.equal(institutionalLedgerBalance.balance, '32.500000000000000000');

    const triggerClient = await pool.connect();
    try {
      await triggerClient.query('BEGIN');
      const { rows: [draft] } = await triggerClient.query(
        `INSERT INTO ledger_transactions (transaction_ref, transaction_type, status)
         VALUES ($1, 'UNBALANCED_TEST', 'DRAFT') RETURNING id`,
        [`unbalanced:${crypto.randomUUID()}`]
      );
      await triggerClient.query(
        `INSERT INTO ledger_entries (ledger_transaction_id, ledger_account_id, entry_side, amount, asset_code)
         VALUES ($1, $2, 'DEBIT', 1, 'USDT'), ($1, $3, 'CREDIT', 2, 'USDT')`,
        [draft.id, firstAccount.id, secondAccount.id]
      );
      await assert.rejects(
        () => triggerClient.query(
          `UPDATE ledger_transactions SET status = 'POSTED', posted_at = NOW() WHERE id = $1`,
          [draft.id]
        ),
        /not balanced/
      );
    } finally {
      try { await triggerClient.query('ROLLBACK'); } catch { /* expected after trigger rejection */ }
      triggerClient.release();
    }
  } finally {
    await pool.end();
  }
});
