import { LedgerValidationError, ledgerInternals, validateLedgerTransaction } from './ledgerValidation.js';

/** Create or retrieve a chart-of-accounts entry with immutable identity. */
export const ensureLedgerAccount = async (client, {
  accountCode,
  assetCode,
  accountType,
  userId = null,
  metadata = {}
}) => {
  const code = String(accountCode || '').trim();
  const asset = String(assetCode || '').trim().toUpperCase();
  const type = String(accountType || '').trim().toUpperCase();
  if (!code || code.length > 80 || !/^[A-Z0-9._-]{2,20}$/.test(asset)) {
    throw new LedgerValidationError('A valid ledger account code and asset are required');
  }
  if (!['USER_LIABILITY', 'PLATFORM_ASSET', 'FEE_REVENUE', 'CLEARING', 'SUSPENSE'].includes(type)) {
    throw new LedgerValidationError('Ledger account type is invalid');
  }
  const normalizedUserId = userId == null ? null : Number(userId);
  if ((type === 'USER_LIABILITY' && (!Number.isSafeInteger(normalizedUserId) || normalizedUserId <= 0))
    || (type !== 'USER_LIABILITY' && normalizedUserId !== null)) {
    throw new LedgerValidationError('User liability accounts require a user id; platform accounts must not have one');
  }

  await client.query(
    `INSERT INTO ledger_accounts (account_code, asset_code, account_type, user_id, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (account_code, asset_code) DO NOTHING`,
    [code, asset, type, normalizedUserId, JSON.stringify(metadata)]
  );
  const { rows: [account] } = await client.query(
    `SELECT id, account_code, asset_code, account_type, user_id, is_active
     FROM ledger_accounts WHERE account_code = $1 AND asset_code = $2`,
    [code, asset]
  );
  if (!account || !account.is_active || account.account_type !== type
    || Number(account.user_id || 0) !== Number(normalizedUserId || 0)) {
    throw new LedgerValidationError('Existing ledger account definition does not match the requested account');
  }
  return account;
};

/**
 * Post within a caller-owned transaction so wallet updates and ledger entries
 * commit or roll back together.
 */
export const postLedgerTransactionInTransaction = async (client, input) => {
  const transaction = validateLedgerTransaction(input);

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
  if (!idempotency) throw new Error('Unable to reserve the ledger idempotency key');
  if (idempotency.request_hash !== transaction.requestHash) {
    throw new LedgerValidationError('Ledger idempotency key was already used for a different request');
  }
  if (idempotency.status === 'SUCCEEDED') return idempotency.response_body;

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

  const { rows: unbalanced } = await client.query(
    `SELECT asset_code
     FROM ledger_entries
     WHERE ledger_transaction_id = $1
     GROUP BY asset_code
     HAVING SUM(CASE WHEN entry_side = 'DEBIT' THEN amount ELSE 0 END)
         <> SUM(CASE WHEN entry_side = 'CREDIT' THEN amount ELSE 0 END)`,
    [header.id]
  );
  if (unbalanced.length) {
    throw new LedgerValidationError(`Database ledger balance check failed for ${unbalanced.map((row) => row.asset_code).join(', ')}`);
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
      transaction.actorType,
      String(header.id),
      JSON.stringify({ transactionRef: header.transaction_ref, transactionType: transaction.transactionType })
    ]
  );
  return response;
};

/**
 * Ensure a legacy wallet liability has an explicit opening balance. The offset
 * is posted to a suspense account because historical platform asset backing has
 * not yet been independently reconciled.
 */
export const ensureUserLedgerAccount = async (client, {
  userId,
  assetCode,
  openingBalance = '0',
  createdBy = null
}) => {
  const normalizedUserId = Number(userId);
  const asset = String(assetCode || '').trim().toUpperCase();
  const userAccount = await ensureLedgerAccount(client, {
    accountCode: `user:${normalizedUserId}`,
    assetCode: asset,
    accountType: 'USER_LIABILITY',
    userId: normalizedUserId,
    metadata: { accountPurpose: 'customer-wallet-liability' }
  });

  const { rows: [lockedAccount] } = await client.query(
    'SELECT metadata FROM ledger_accounts WHERE id = $1 FOR UPDATE',
    [userAccount.id]
  );
  if (lockedAccount?.metadata?.opening_balance_seeded === true) return userAccount;

  const amount = String(openingBalance ?? '0').trim();
  if (!/^0(?:\.0+)?$/.test(amount)) {
    const suspenseAccount = await ensureLedgerAccount(client, {
      accountCode: 'platform:opening-balance-suspense',
      assetCode: asset,
      accountType: 'SUSPENSE',
      metadata: { accountPurpose: 'unreconciled-legacy-wallet-opening-balance' }
    });
    await postLedgerTransactionInTransaction(client, {
      transactionRef: `opening:${normalizedUserId}:${asset}`,
      transactionType: 'OPENING_BALANCE',
      scope: 'ledger:opening-balance',
      idempotencyKey: `opening:${normalizedUserId}:${asset}`,
      description: 'Legacy wallet opening balance; offset remains unreconciled suspense',
      createdBy,
      actorType: 'SERVICE',
      metadata: {
        source: 'LEGACY_WALLET',
        reconciliationStatus: 'UNVERIFIED',
        userId: normalizedUserId,
        assetCode: asset
      },
      entries: [
        { accountId: suspenseAccount.id, side: 'DEBIT', assetCode: asset, amount },
        { accountId: userAccount.id, side: 'CREDIT', assetCode: asset, amount }
      ]
    });
  }

  await client.query(
    `UPDATE ledger_accounts
     SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{opening_balance_seeded}', 'true'::jsonb, TRUE),
         updated_at = NOW()
     WHERE id = $1`,
    [userAccount.id]
  );
  return userAccount;
};

/** Standalone posting helper for callers without an existing transaction. */
export const postLedgerTransaction = async (input, poolArg = null) => {
  const resolvedPool = poolArg || (await import('../../database/connections/database.js')).default;
  const client = await resolvedPool.connect();
  try {
    await client.query('BEGIN');
    const result = await postLedgerTransactionInTransaction(client, input);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original failure */ }
    throw err;
  } finally {
    client.release();
  }
};


/** Apply a wallet delta and balanced ledger posting inside a caller-owned transaction. */
export const postWalletBalanceDeltaInTransaction = async (client, {
  userId,
  assetCode,
  delta,
  transactionRef,
  transactionType,
  description,
  createdBy = null,
  metadata = {}
}) => {
  const asset = String(assetCode || '').trim().toUpperCase();
  const deltaText = String(delta);
  const isCredit = !deltaText.startsWith('-');
  const amountText = isCredit ? deltaText : deltaText.slice(1);
  const amountUnits = ledgerInternals.toAtomicUnits(amountText);
  if (amountUnits <= 0n) throw new Error('Wallet ledger delta must be non-zero');

  const { rows: [wallet] } = await client.query(
    'SELECT balances FROM wallets WHERE user_id = $1 FOR UPDATE',
    [userId]
  );
  if (!wallet) throw new Error('Wallet not found');
  const balances = typeof wallet.balances === 'object' ? wallet.balances : JSON.parse(wallet.balances || '{}');
  const currentText = String(balances[asset] ?? '0');
  const currentUnits = ledgerInternals.toAtomicUnits(currentText);
  const nextUnits = isCredit ? currentUnits + amountUnits : currentUnits - amountUnits;
  if (nextUnits < 0n) throw new Error(`Insufficient ${asset} wallet balance`);

  const userAccount = await ensureUserLedgerAccount(client, {
    userId,
    assetCode: asset,
    openingBalance: currentText,
    createdBy
  });
  const { rows: [ledgerBalance] } = await client.query(
    `SELECT COALESCE(SUM(CASE WHEN e.entry_side = 'CREDIT' THEN e.amount ELSE -e.amount END), 0)::text AS balance
     FROM ledger_entries e
     WHERE e.ledger_account_id = $1 AND e.asset_code = $2`,
    [userAccount.id, asset]
  );
  if (ledgerInternals.toAtomicUnits(String(ledgerBalance.balance)) !== currentUnits) {
    throw new Error(`Wallet/ledger mismatch for user ${userId} and ${asset}; reconcile before posting another balance change`);
  }

  const clearingAccount = await ensureLedgerAccount(client, {
    accountCode: 'platform:wallet-clearing',
    assetCode: asset,
    accountType: 'CLEARING',
    metadata: { accountPurpose: 'wallet-balance-adjustment' }
  });
  await postLedgerTransactionInTransaction(client, {
    transactionRef,
    transactionType,
    scope: `ledger:wallet:${userId}`,
    idempotencyKey: transactionRef,
    description,
    createdBy,
    metadata: { userId, assetCode: asset, delta: deltaText, ...metadata },
    entries: isCredit
      ? [
        { accountId: clearingAccount.id, side: 'DEBIT', assetCode: asset, amount: amountText },
        { accountId: userAccount.id, side: 'CREDIT', assetCode: asset, amount: amountText }
      ]
      : [
        { accountId: userAccount.id, side: 'DEBIT', assetCode: asset, amount: amountText },
        { accountId: clearingAccount.id, side: 'CREDIT', assetCode: asset, amount: amountText }
      ]
  });

  const nextBalance = ledgerInternals.fromAtomicUnits(nextUnits);
  await client.query(
    `UPDATE wallets
     SET balances = jsonb_set(COALESCE(balances, '{}'::jsonb), ARRAY[$1], to_jsonb($2::numeric), TRUE),
         updated_at = NOW()
     WHERE user_id = $3`,
    [asset, nextBalance, userId]
  );
  return nextBalance;
}


/** Ensure an institutional sub-account has a ledger liability and seed its legacy balance to suspense once. */
export const ensureInstitutionalSubAccountLedgerAccount = async (client, {
  deskId, subAccountId, assetCode, openingBalance = '0', createdBy = null
}) => {
  const asset = String(assetCode || '').trim().toUpperCase();
  const account = await ensureLedgerAccount(client, {
    accountCode: `institutional:desk:${Number(deskId)}:sub:${Number(subAccountId)}`,
    assetCode: asset,
    accountType: 'CLEARING',
    metadata: { accountPurpose: 'institutional-sub-account-liability', deskId: Number(deskId), subAccountId: Number(subAccountId) }
  });
  const { rows: [locked] } = await client.query(
    'SELECT metadata FROM ledger_accounts WHERE id = $1 FOR UPDATE',
    [account.id]
  );
  const amount = String(openingBalance ?? '0').trim();
  if (locked?.metadata?.opening_balance_seeded === true) {
    const { rows: [balance] } = await client.query(
      `SELECT COALESCE(SUM(CASE WHEN entry_side = 'CREDIT' THEN amount ELSE -amount END), 0)::text AS balance
       FROM ledger_entries WHERE ledger_account_id = $1 AND asset_code = $2`,
      [account.id, asset]
    );
    if (ledgerInternals.toAtomicUnits(String(balance.balance)) !== ledgerInternals.toAtomicUnits(amount)) {
      throw new Error(`Institutional sub-account/ledger mismatch for sub-account ${Number(subAccountId)} and ${asset}; reconcile before transfer`);
    }
    return account;
  }
  if (!/^0(?:\\.0+)?$/.test(amount)) {
    const suspense = await ensureLedgerAccount(client, {
      accountCode: 'platform:institutional-opening-balance-suspense',
      assetCode: asset,
      accountType: 'SUSPENSE',
      metadata: { accountPurpose: 'unreconciled-legacy-institutional-sub-account-balance' }
    });
    await postLedgerTransactionInTransaction(client, {
      transactionRef: `institutional-opening:${Number(deskId)}:${Number(subAccountId)}:${asset}`,
      transactionType: 'OPENING_BALANCE',
      scope: 'ledger:institutional-opening',
      idempotencyKey: `institutional-opening:${Number(deskId)}:${Number(subAccountId)}:${asset}`,
      description: 'Legacy institutional sub-account opening balance; offset remains unreconciled suspense',
      createdBy,
      actorType: 'SERVICE',
      metadata: { deskId: Number(deskId), subAccountId: Number(subAccountId), assetCode: asset, reconciliationStatus: 'UNVERIFIED' },
      entries: [
        { accountId: suspense.id, side: 'DEBIT', assetCode: asset, amount },
        { accountId: account.id, side: 'CREDIT', assetCode: asset, amount }
      ]
    });
  }
  await client.query(
    `UPDATE ledger_accounts
     SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{opening_balance_seeded}', 'true'::jsonb, TRUE),
         updated_at = NOW()
     WHERE id = $1`,
    [account.id]
  );
  return account;
};
