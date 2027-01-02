const TEN = 10n;
const RATE_SCALE = 10n ** 12n;

const pow10 = (places) => TEN ** BigInt(places);

const parseScaled = (value, precision, field) => {
  const raw = String(value ?? '').trim();
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]+))?$/.exec(raw);
  if (!match || (match[2]?.length || 0) > precision) {
    const error = new Error(`${field} must be a non-negative decimal with at most ${precision} decimal places`);
    error.code = 'SPOT_RESERVATION_PRECISION_INVALID';
    throw error;
  }
  return BigInt(match[1]) * pow10(precision)
    + BigInt((match[2] || '').padEnd(precision, '0') || '0');
};

const parseRate = (value) => {
  const raw = String(value ?? '').trim();
  if (!/^0(?:\.[0-9]{1,12})?$/.test(raw)) {
    const error = new Error('Fee rate must be between zero inclusive and one exclusive with at most 12 decimals');
    error.code = 'SPOT_FEE_RATE_INVALID';
    throw error;
  }
  const [whole, fraction = ''] = raw.split('.');
  return BigInt(whole) * RATE_SCALE + BigInt(fraction.padEnd(12, '0') || '0');
};

const ceilDiv = (numerator, denominator) => (numerator + denominator - 1n) / denominator;
const formatScaled = (units, precision) => {
  const scale = pow10(precision);
  const whole = units / scale;
  const fraction = (units % scale).toString().padStart(precision, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
};

/**
 * Calculate a conservative order reservation without floating-point arithmetic.
 * Limit BUY reserves quote notional plus the higher configured maker/taker fee, rounded up to quote precision.
 * SELL reserves base quantity. Market BUY is rejected until a persisted spend cap exists.
 */
export const calculateSpotOrderReservation = ({ side, type = 'LIMIT', price, quantity, pairConfiguration }) => {
  const normalizedSide = String(side || '').toUpperCase();
  const normalizedType = String(type || '').toUpperCase();
  if (!['BUY', 'SELL'].includes(normalizedSide) || !['LIMIT', 'MARKET'].includes(normalizedType)) {
    throw new Error('Unsupported spot order side or type');
  }
  const config = pairConfiguration || {};
  for (const field of ['basePrecision', 'quotePrecision', 'pricePrecision']) {
    if (!Number.isInteger(config[field]) || config[field] < 0 || config[field] > 8) {
      throw new Error(`Valid ${field} is required`);
    }
  }
  const quantityUnits = parseScaled(quantity, config.basePrecision, 'quantity');
  if (quantityUnits <= 0n) throw new Error('quantity must be greater than zero');
  if (normalizedSide === 'SELL') {
    return Object.freeze({ assetCode: config.baseCurrency, amount: formatScaled(quantityUnits, config.basePrecision), feeAssetCode: config.quoteCurrency });
  }
  if (normalizedType === 'MARKET') {
    const error = new Error('Market BUY orders require an explicit persisted quote-spend cap');
    error.code = 'MARKET_BUY_SPEND_CAP_REQUIRED';
    throw error;
  }
  const priceUnits = parseScaled(price, config.pricePrecision, 'price');
  if (priceUnits <= 0n) throw new Error('price must be greater than zero');
  const notionalUnits = ceilDiv(
    priceUnits * quantityUnits * pow10(config.quotePrecision),
    pow10(config.pricePrecision + config.basePrecision)
  );
  const makerFeeRate = parseRate(config.makerFeeRate);
  const takerFeeRate = parseRate(config.takerFeeRate);
  const feeRate = makerFeeRate > takerFeeRate ? makerFeeRate : takerFeeRate;
  const feeUnits = ceilDiv(notionalUnits * feeRate, RATE_SCALE);
  return Object.freeze({
    assetCode: config.quoteCurrency,
    amount: formatScaled(notionalUnits + feeUnits, config.quotePrecision),
    notional: formatScaled(notionalUnits, config.quotePrecision),
    fee: formatScaled(feeUnits, config.quotePrecision),
    feeAssetCode: config.quoteCurrency
  });
};

export const spotReservationCalculatorInternals = { parseScaled, parseRate, ceilDiv, formatScaled };
