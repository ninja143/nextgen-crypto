import crypto from 'node:crypto';
import defaultPool from '../../database/connections/database.js';

const SCALE = 18n;
const UNIT = 10n ** SCALE;
const DECIMAL_PATTERN = /^(0|[1-9]\\d*)(?:\\.(\\d{1,18}))?$/;

export class LedgerValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LedgerValidationError';
    this.statusCode = 400;
  }
}

const toAtomicUnits = (value) => {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') {
    throw new LedgerValidationError('Ledger amounts must be decimal strings or numbers');
  }

  const raw = String(value);
  const match = raw.match(DECIMAL_PATTERN);
  if (!match) {
    throw new LedgerValidationError('Ledger amounts must be positive decimals with at most 18 decimal places');
  }

  const whole = BigInt(match[1]);
  const fraction = BigInt((match[2] || '').padEnd(18, '0') || '0');
  return whole * UNIT + fraction;
};

const fromAtomicUnits = (value) => {
  const whole = value / UNIT;
  const fraction = (value % UNIT).toString().padStart(18, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
};

const normalizeEntries = (entries) => {
  if (!Array.isArray(entries) || entries.length < 2) {
    throw new LedgerValidationError('A ledger transaction requires at least two entries');
  }

  const totals = new Map();
  const normalized = entries.map((entry, index) => {
    if (!entry || !Number.isSafeInteger(Number(entry.accountId)) || Number(entry.accountId) <= 0) {
      throw new LedgerValidationError(`Entry ${index + 1} has an invalid accountId`);
    }
    const side = String(entry.side || '').toUpperCase();
    if (!['DEBIT', 'CREDIT'].includes(side)) {
      throw new LedgerValidationError(`Entry ${index + 1} must be DEBIT or CREDIT`);
    }
    const assetCode = String(entry.assetCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9._-]{2,20}$/.test(assetCode)) {
      throw new LedgerValidationError(`Entry ${index + 1} has an invalid assetCode`);
    }
    const units = toAtomicUnits(entry.amount);
    if (units <= 0n) {
      throw new LedgerValidationError(`Entry ${index + 1} amount must be greater than zero`);
    }

    const current = totals.get(assetCode) || { DEBIT: 0n, CREDIT: 0n };
    current[side] += units;
    totals.set(assetCode, current);

    return {
      accountId: Number(entry.accountId),
      side,
      assetCode,
      amount: fromAtomicUnits(units),
      memo: entry.memo ? String(entry.memo).slice(0, 1000) : null
    };
  });

  for (const [assetCode, total] of totals.entries()) {
    if (total.DEBIT !== total.CREDIT) {
      throw new LedgerValidationError(`Ledger entries are not balanced for ${assetCode}`);
    }
  }

  return normalized;
};

const hashRequest = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

export const validateLedgerTransaction = (input) => {
  if (!input || typeof input !== 'object') {
    throw new LedgerValidationError('Ledger transaction input is required');
  }

  const transactionRef = String(input.transactionRef || '').trim();
  const transactionType = String(input.transactionType || '').trim().toUpperCase();
  const scope = String(input.scope || '').trim();
  const idempotencyKey = String(input.idempotencyKey || '').trim();

  if (!transactionRef || transactionRef.length > 100) {
    throw new LedgerValidationError('transactionRef is required and must be at most 100 characters');
  }
  if (!/^[A-Z][A-Z0-9_]{1,39}$/.test(transactionType)) {
    throw new LedgerValidationError('transactionType must be a valid uppercase identifier');
  }
  if (!scope || scope.length > 100 || !idempotencyKey || idempotencyKey.length > 128) {
    throw new LedgerValidationError('A valid scope and idempotencyKey are required');
  }

  const entries = normalizeEntries(input.entries);
  const normalized = {
    transactionRef,
    transactionType,
    scope,
    idempotencyKey,
    description: input.description ? String(input.description).slice(0, 2000) : null,
    createdBy: input.createdBy == null ? null : Number(input.createdBy),
    metadata: input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata)
      ? input.metadata
      : {},
    entries
  };

  if (normalized.createdBy !== null && (!Number.isSafeInteger(normalized.createdBy) || normalized.createdBy <= 0)) {
    throw new LedgerValidationError('createdBy must be a positive user id');
  }

  return {
    ...normalized,
    requestHash: hashRequest({
      transactionRef,
      transactionType,
      description: normalized.description,
      createdBy: normalized.createdBy,
      metadata: normalized.metadata,
      entries
    })
  };
};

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

export const ledgerInternals = { toAtomicUnits, fromAtomicUnits, normalizeEntries };
