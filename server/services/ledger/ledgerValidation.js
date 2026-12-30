import crypto from 'node:crypto';

const SCALE = 18n;
const UNIT = 10n ** SCALE;
const DECIMAL_PATTERN = /^(0|[1-9]\d*)(?:\.(\d{1,18}))?$/;

export class LedgerValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LedgerValidationError';
    this.statusCode = 400;
  }
}

const toAtomicUnits = (value) => {
  if (typeof value !== 'string') {
    throw new LedgerValidationError('Ledger amounts must be supplied as decimal strings');
  }

  const raw = String(value);
  const match = raw.match(DECIMAL_PATTERN);
  if (!match) {
    throw new LedgerValidationError('Ledger amounts must be positive decimals with at most 18 decimal places');
  }

  if (match[1].length > 20) {
    throw new LedgerValidationError('Ledger amounts cannot exceed 20 whole-number digits');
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

const canonicalize = (value) => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((result, key) => {
      result[key] = canonicalize(value[key]);
      return result;
    }, {});
  }
  return value;
};

const hashRequest = (value) => crypto.createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex');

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
    actorType: String(input.actorType || (input.createdBy == null ? 'SYSTEM' : 'USER')).toUpperCase(),
    metadata: input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata)
      ? input.metadata
      : {},
    entries
  };

  if (normalized.createdBy !== null && (!Number.isSafeInteger(normalized.createdBy) || normalized.createdBy <= 0)) {
    throw new LedgerValidationError('createdBy must be a positive user id');
  }
  if (!['USER', 'SYSTEM', 'ADMIN', 'SERVICE'].includes(normalized.actorType)) {
    throw new LedgerValidationError('actorType must be USER, SYSTEM, ADMIN or SERVICE');
  }

  return {
    ...normalized,
    requestHash: hashRequest({
      transactionRef,
      transactionType,
      description: normalized.description,
      createdBy: normalized.createdBy,
      actorType: normalized.actorType,
      metadata: normalized.metadata,
      entries
    })
  };
};


export const ledgerInternals = { toAtomicUnits, fromAtomicUnits, normalizeEntries };
