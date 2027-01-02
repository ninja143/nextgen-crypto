const PAIR_PATTERN = /^([A-Z0-9]{2,10})\/([A-Z0-9]{2,10})$/;
const RATE_PATTERN = /^0(?:\.\d{1,12})?$/;

export class PairConfigurationError extends Error {
  constructor(message, code = 'PAIR_CONFIGURATION_INVALID') {
    super(message);
    this.name = 'PairConfigurationError';
    this.code = code;
  }
}

const parsePrecision = (value, field) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 8) {
    throw new PairConfigurationError(`Configured ${field} must be an integer from 0 to 8`);
  }
  return parsed;
};

const parseFeeRate = (value, field) => {
  const normalized = String(value ?? '').trim();
  if (!RATE_PATTERN.test(normalized)) {
    throw new PairConfigurationError(`Configured ${field} must be a decimal rate from 0 inclusive to 1 exclusive`);
  }
  return normalized;
};

export const getSpotPairConfiguration = async (client, pair) => {
  const normalizedPair = String(pair ?? '').trim().toUpperCase();
  const match = PAIR_PATTERN.exec(normalizedPair);
  if (!match) throw new PairConfigurationError('Invalid spot pair', 'PAIR_INVALID');

  // Keep the reviewed market settings stable for the caller's transaction.
  // Without a row lock, an admin update could change precision or fee policy
  // between validation and the order/fill writes in the same transaction.
  const { rows } = await client.query(
    `SELECT base_currency, quote_currency, status,
            base_precision, quote_precision, price_precision, maker_fee_rate, taker_fee_rate
     FROM trading_pairs
     WHERE UPPER(base_currency) = $1 AND UPPER(quote_currency) = $2
     ORDER BY id
     LIMIT 2
     FOR SHARE`,
    [match[1], match[2]]
  );
  if (rows.length > 1) {
    throw new PairConfigurationError('Spot pair has duplicate configuration rows', 'PAIR_CONFIGURATION_AMBIGUOUS');
  }
  const row = rows[0];
  if (!row || row.status !== 'ACTIVE') {
    throw new PairConfigurationError('Spot pair is not active or is not configured', 'PAIR_NOT_ACTIVE');
  }
  if (
    row.base_precision == null || row.quote_precision == null
    || row.price_precision == null || row.maker_fee_rate == null || row.taker_fee_rate == null
  ) {
    throw new PairConfigurationError('Spot pair execution precision and fee rates require explicit configuration', 'PAIR_NOT_CONFIGURED');
  }

  return Object.freeze({
    pair: `${String(row.base_currency).toUpperCase()}/${String(row.quote_currency).toUpperCase()}`,
    baseCurrency: String(row.base_currency).toUpperCase(),
    quoteCurrency: String(row.quote_currency).toUpperCase(),
    basePrecision: parsePrecision(row.base_precision, 'base precision'),
    quotePrecision: parsePrecision(row.quote_precision, 'quote precision'),
    pricePrecision: parsePrecision(row.price_precision, 'price precision'),
    makerFeeRate: parseFeeRate(row.maker_fee_rate, 'maker fee rate'),
    takerFeeRate: parseFeeRate(row.taker_fee_rate, 'taker fee rate')
  });
};
