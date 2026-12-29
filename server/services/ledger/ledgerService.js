import defaultPool from '../../database/connections/database.js';

import { validateLedgerTransaction } from './ledgerValidation.js';

/**
 * Atomically posts a balanced, append-only ledger transaction.
 * This service is intentionally not wired into legacy wallet endpoints yet.
 */
export const postLedgerTransaction = async (input, poolArg = defaultPool) => {
  const transaction = validateLedgerTransaction(input);
  const client = await poolArg.connect();

  try {
    await client.query('BEGIN');

    await client.query(
      `INSERT INTO idempotency_keys (scope, idempotency_key, request_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (scope, idempotency_key) DO NOTHING`,
      [transaction.scope, transaction.idempotencyKey, transaction.requestHash]
    );

    const { rows: [idempotency] } = await client.query(
      `SELECT id, request_hash, status, response_body
       FROM idempotency_keys
       WHERE scope = $1 AND idempotency_key = $2
       FOR UPDATE`,
      [transaction.scope, transaction.idempotencyKey]
    );

    if (!idempotency) {
      throw new Error('Unable to reserve the idempotency key');
    }
    if (idempotency.request_hash !== transaction.requestHash) {
      throw new LedgerValidationError('Idempotency key was already used with a different request');
    }
    if (idempotency.status === 'SUCCEEDED') {
      await client.query('COMMIT');
      return idempotency.response_body;
    }

    for (const entry of transaction.entries) {
      const { rows: [account] } = await client.query(
        `SELECT id FROM ledger_accounts
         WHERE id = $1 AND asset_code = $2 AND is_active = TRUE
         FOR SHARE`,
        [entry.accountId, entry.assetCode]
      );
      if (!account) {
        throw new LedgerValidationError(`Ledger account ${entry.accountId} is missing, inactive or uses a different asset`);
      }
    }

    const { rows: [header] } = await client.query(
      `INSERT INTO ledger_transactions
         (transaction_ref, transaction_type, status, description, metadata, created_by)
       VALUES ($1, $2, 'DRAFT', $3, $4::jsonb, $5)
       RETURNING id, transaction_ref`,
      [
        transaction.transactionRef,
        transaction.transactionType,
        transaction.description,
        JSON.stringify(transaction.metadata),
        transaction.createdBy
      ]
    );

    for (const entry of transaction.entries) {
      await client.query(
        `INSERT INTO ledger_entries
           (ledger_transaction_id, ledger_account_id, entry_side, amount, asset_code, memo)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [header.id, entry.accountId, entry.side, entry.amount, entry.assetCode, entry.memo]
      );
    }

    await client.query(
      `UPDATE ledger_transactions
       SET status = 'POSTED', posted_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [header.id]
    );

    const response = {
      id: String(header.id),
      transactionRef: header.transaction_ref,
      status: 'POSTED'
    };

    await client.query(
      `UPDATE idempotency_keys
       SET status = 'SUCCEEDED', response_status = 201, response_body = $3::jsonb,
           resource_type = 'LEDGER_TRANSACTION', resource_id = $4, updated_at = NOW()
       WHERE scope = $1 AND idempotency_key = $2`,
      [transaction.scope, transaction.idempotencyKey, JSON.stringify(response), String(header.id)]
    );

    await client.query(
      `INSERT INTO audit_events
         (actor_user_id, actor_type, event_type, resource_type, resource_id, details)
       VALUES ($1, $2, 'LEDGER_TRANSACTION_POSTED', 'LEDGER_TRANSACTION', $3, $4::jsonb)`,
      [
        transaction.createdBy,
        transaction.createdBy === null ? 'SYSTEM' : 'USER',
        String(header.id),
        JSON.stringify({ transactionRef: header.transaction_ref, transactionType: transaction.transactionType })
      ]
    );

    await client.query('COMMIT');
    return response;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original failure.
    }
    throw err;
  } finally {
    client.release();
  }
};
