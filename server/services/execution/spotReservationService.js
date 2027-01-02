import { ensureLedgerAccount, postLedgerTransactionInTransaction } from '../ledger/ledgerService.js';
import { ledgerInternals } from '../ledger/ledgerValidation.js';

const ACTIONS = Object.freeze({
  RESERVE: Object.freeze({ from: 'available', to: 'reserved' }),
  RELEASE: Object.freeze({ from: 'reserved', to: 'available' })
});

const normalizeInput = ({ userId, assetCode, amount, reservationRef, action }) => {
  const normalizedUserId = Number(userId);
  const asset = String(assetCode || '').trim().toUpperCase();
  const normalizedAction = String(action || '').trim().toUpperCase();
  const reference = String(reservationRef || '').trim();
  if (!Number.isSafeInteger(normalizedUserId) || normalizedUserId <= 0) throw new Error('A valid user id is required');
  if (!/^[A-Z0-9._-]{2,20}$/.test(asset)) throw new Error('A valid asset code is required');
  if (!ACTIONS[normalizedAction]) throw new Error('Reservation action must be RESERVE or RELEASE');
  if (!/^[A-Za-z0-9:_-]{1,80}$/.test(reference)) throw new Error('A valid reservation reference is required');
  const units = ledgerInternals.toAtomicUnits(String(amount ?? ''));
  if (units <= 0n) throw new Error('Reservation amount must be greater than zero');
  return { userId: normalizedUserId, assetCode: asset, amount: ledgerInternals.fromAtomicUnits(units), reservationRef: reference, action: normalizedAction };
};

/**
 * Move customer liability between available and reserved subaccounts.
 * Caller owns the SQL transaction. This changes ledger availability only;
 * wallet snapshots and order state must be updated by the same outer transaction.
 */
export const moveSpotReservationInTransaction = async (client, input) => {
  const request = normalizeInput(input);
  const direction = ACTIONS[request.action];
  const scope = `ledger:spot-reservation:${request.userId}`;
  const idempotencyKey = `${request.reservationRef}:${request.action}`;
  const transactionRef = `spot-reservation:${request.userId}:${request.reservationRef}:${request.action}`;
  if (transactionRef.length > 100 || idempotencyKey.length > 128) throw new Error('Reservation reference is too long');

  await client.query(
    'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
    [`spot-reservation:${request.userId}:${request.assetCode}`]
  );

  const accountFor = async (bucket) => ensureLedgerAccount(client, {
    accountCode: `spot:user:${request.userId}:${bucket}`,
    assetCode: request.assetCode,
    accountType: 'USER_LIABILITY',
    userId: request.userId,
    metadata: { accountPurpose: `spot-${bucket}-balance` }
  });
  const fromAccount = await accountFor(direction.from);
  const toAccount = await accountFor(direction.to);

  const ledgerInput = {
    transactionRef,
    transactionType: request.action === 'RESERVE' ? 'SPOT_FUNDS_RESERVED' : 'SPOT_FUNDS_RELEASED',
    scope,
    idempotencyKey,
    description: request.action === 'RESERVE' ? 'Reserve funds for spot order' : 'Release unused spot order reservation',
    actorType: 'SERVICE',
    metadata: { userId: request.userId, assetCode: request.assetCode, reservationRef: request.reservationRef },
    entries: [
      { accountId: fromAccount.id, side: 'DEBIT', assetCode: request.assetCode, amount: request.amount },
      { accountId: toAccount.id, side: 'CREDIT', assetCode: request.assetCode, amount: request.amount }
    ]
  };

  const { rows: [prior] } = await client.query(
    'SELECT status FROM idempotency_keys WHERE scope = $1 AND idempotency_key = $2',
    [scope, idempotencyKey]
  );
  if (prior?.status === 'SUCCEEDED') {
    return postLedgerTransactionInTransaction(client, ledgerInput);
  }

  const { rows: [balance] } = await client.query(
    `SELECT COALESCE(SUM(CASE WHEN entry_side = 'CREDIT' THEN amount ELSE -amount END), 0)::text AS balance
     FROM ledger_entries WHERE ledger_account_id = $1 AND asset_code = $2`,
    [fromAccount.id, request.assetCode]
  );
  if (ledgerInternals.toAtomicUnits(String(balance.balance)) < ledgerInternals.toAtomicUnits(request.amount)) {
    const error = new Error(`Insufficient ${direction.from} ${request.assetCode} balance`);
    error.code = 'INSUFFICIENT_RESERVATION_BALANCE';
    throw error;
  }

  return postLedgerTransactionInTransaction(client, ledgerInput);
};

export const spotReservationInternals = { normalizeInput };
