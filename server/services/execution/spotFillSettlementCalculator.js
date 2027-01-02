const TEN = 10n;
const RATE_SCALE = 10n ** 12n;
const pow10 = (places) => TEN ** BigInt(places);
const ceilDiv = (numerator, denominator) => (numerator + denominator - 1n) / denominator;

const parseScaled = (value, precision, field) => {
  const raw = String(value ?? '').trim();
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]+))?$/.exec(raw);
  if (!match || (match[2]?.length || 0) > precision) {
    const error = new Error(`${field} exceeds configured precision or is invalid`);
    error.code = 'SPOT_FILL_PRECISION_INVALID';
    throw error;
  }
  return BigInt(match[1]) * pow10(precision)
    + BigInt((match[2] || '').padEnd(precision, '0') || '0');
};

const parseRate = (value, field) => {
  const raw = String(value ?? '').trim();
  if (!/^0(?:\.[0-9]{1,12})?$/.test(raw)) {
    const error = new Error(`Configured ${field} is not a valid fee rate`);
    error.code = 'SPOT_FILL_FEE_RATE_INVALID';
    throw error;
  }
  const [whole, fraction = ''] = raw.split('.');
  return BigInt(whole) * RATE_SCALE + BigInt(fraction.padEnd(12, '0') || '0');
};

const formatScaled = (units, precision) => {
  const scale = pow10(precision);
  const whole = units / scale;
  const fraction = (units % scale).toString().padStart(precision, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
};

/**
 * Produce exact quote-denominated fill amounts and fees for a spot fill.
 * This is a calculation primitive only; callers must persist and post all
 * resulting ledger entries atomically with the fill before enabling execution.
 */
export const calculateSpotFillSettlementAmounts = ({
  price, quantity, pairConfiguration, makerSide
}) => {
  const config = pairConfiguration || {};
  for (const field of ['basePrecision', 'quotePrecision', 'pricePrecision']) {
    if (!Number.isInteger(config[field]) || config[field] < 0 || config[field] > 8) {
      throw new Error(`Valid ${field} is required`);
    }
  }
  if (!['BUY', 'SELL'].includes(String(makerSide || '').toUpperCase())) {
    throw new Error('makerSide must be BUY or SELL');
  }
  const priceUnits = parseScaled(price, config.pricePrecision, 'price');
  const quantityUnits = parseScaled(quantity, config.basePrecision, 'quantity');
  if (priceUnits <= 0n || quantityUnits <= 0n) throw new Error('Fill price and quantity must be greater than zero');

  const quoteUnits = ceilDiv(
    priceUnits * quantityUnits * pow10(config.quotePrecision),
    pow10(config.pricePrecision + config.basePrecision)
  );
  const makerRate = parseRate(config.makerFeeRate, 'maker fee rate');
  const takerRate = parseRate(config.takerFeeRate, 'taker fee rate');
  const makerFeeUnits = ceilDiv(quoteUnits * makerRate, RATE_SCALE);
  const takerFeeUnits = ceilDiv(quoteUnits * takerRate, RATE_SCALE);
  const buyerFeeUnits = String(makerSide).toUpperCase() === 'BUY' ? makerFeeUnits : takerFeeUnits;
  const sellerFeeUnits = String(makerSide).toUpperCase() === 'SELL' ? makerFeeUnits : takerFeeUnits;

  return Object.freeze({
    baseAsset: config.baseCurrency,
    quoteAsset: config.quoteCurrency,
    baseAmount: formatScaled(quantityUnits, config.basePrecision),
    quoteAmount: formatScaled(quoteUnits, config.quotePrecision),
    buyerFee: formatScaled(buyerFeeUnits, config.quotePrecision),
    sellerFee: formatScaled(sellerFeeUnits, config.quotePrecision),
    buyerReservedQuoteDebit: formatScaled(quoteUnits + buyerFeeUnits, config.quotePrecision),
    sellerQuoteCredit: formatScaled(quoteUnits - sellerFeeUnits, config.quotePrecision),
    feeAccountQuoteCredit: formatScaled(buyerFeeUnits + sellerFeeUnits, config.quotePrecision)
  });
};

export const spotFillSettlementCalculatorInternals = { parseScaled, parseRate, ceilDiv, formatScaled };
