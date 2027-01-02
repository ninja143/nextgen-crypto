import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSpotFillSettlementAmounts } from './spotFillSettlementCalculator.js';

const pairConfiguration = {
  baseCurrency: 'BTC', quoteCurrency: 'USDT',
  basePrecision: 8, quotePrecision: 2, pricePrecision: 2,
  makerFeeRate: '0.001', takerFeeRate: '0.002'
};

test('calculates maker BUY and taker SELL fees with balanced quote flow', () => {
  assert.deepEqual(
    calculateSpotFillSettlementAmounts({
      price: '25000.00', quantity: '0.01234567',
      pairConfiguration, makerSide: 'BUY'
    }),
    {
      baseAsset: 'BTC', quoteAsset: 'USDT',
      baseAmount: '0.01234567', quoteAmount: '308.65',
      buyerFee: '0.31', sellerFee: '0.62',
      buyerReservedQuoteDebit: '308.96',
      sellerQuoteCredit: '308.03',
      feeAccountQuoteCredit: '0.93'
    }
  );
});

test('calculates maker SELL and taker BUY fee roles correctly', () => {
  const result = calculateSpotFillSettlementAmounts({
    price: '100.00', quantity: '2',
    pairConfiguration, makerSide: 'SELL'
  });
  assert.equal(result.buyerFee, '0.62');
  assert.equal(result.sellerFee, '0.31');
  assert.equal(result.buyerReservedQuoteDebit, '200.62');
  assert.equal(result.sellerQuoteCredit, '199.69');
  assert.equal(result.feeAccountQuoteCredit, '0.93');
});

test('rounds quote notional and each fee upward to quote precision', () => {
  const result = calculateSpotFillSettlementAmounts({
    price: '0.01', quantity: '0.00000001',
    pairConfiguration, makerSide: 'BUY'
  });
  assert.equal(result.quoteAmount, '0.01');
  assert.equal(result.buyerFee, '0.01');
  assert.equal(result.sellerFee, '0.01');
});

test('rejects invalid fee rates, precision and non-positive fill values', () => {
  assert.throws(() => calculateSpotFillSettlementAmounts({
    price: '1', quantity: '1',
    pairConfiguration: { ...pairConfiguration, makerFeeRate: '1.0' },
    makerSide: 'BUY'
  }), (error) => error.code === 'SPOT_FILL_FEE_RATE_INVALID');
  assert.throws(() => calculateSpotFillSettlementAmounts({
    price: '1.001', quantity: '1', pairConfiguration, makerSide: 'BUY'
  }), (error) => error.code === 'SPOT_FILL_PRECISION_INVALID');
  assert.throws(() => calculateSpotFillSettlementAmounts({
    price: '1', quantity: '0', pairConfiguration, makerSide: 'BUY'
  }));
});
