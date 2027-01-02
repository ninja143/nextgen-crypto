import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSpotOrderReservation } from './spotReservationCalculator.js';

const pairConfiguration = {
  baseCurrency: 'BTC', quoteCurrency: 'USDT',
  basePrecision: 8, quotePrecision: 2, pricePrecision: 2,
  makerFeeRate: '0.001', takerFeeRate: '0.001'
};

test('limit BUY reserves quote notional plus fee using exact arithmetic', () => {
  assert.deepEqual(
    calculateSpotOrderReservation({ side: 'BUY', type: 'LIMIT', price: '25000.00', quantity: '0.01234567', pairConfiguration }),
    { assetCode: 'USDT', amount: '308.96', notional: '308.65', fee: '0.31', feeAssetCode: 'USDT' }
  );
});

test('SELL reserves base quantity without floating point conversion', () => {
  assert.deepEqual(
    calculateSpotOrderReservation({ side: 'SELL', quantity: '0.01234567', pairConfiguration }),
    { assetCode: 'BTC', amount: '0.01234567', feeAssetCode: 'USDT' }
  );
});

test('rejects market BUY until a persisted quote-spend cap is supported', () => {
  assert.throws(
    () => calculateSpotOrderReservation({ side: 'BUY', type: 'MARKET', quantity: '1', pairConfiguration }),
    (error) => error.code === 'MARKET_BUY_SPEND_CAP_REQUIRED'
  );
});

test('rounds quote notional and fee upward to avoid under-reservation', () => {
  const result = calculateSpotOrderReservation({
    side: 'BUY', price: '0.01', quantity: '0.00000001',
    pairConfiguration: { ...pairConfiguration, quotePrecision: 2, pricePrecision: 2, makerFeeRate: '0.000000000001', takerFeeRate: '0.000000000001' }
  });
  assert.equal(result.amount, '0.01');
  assert.equal(result.notional, '0.01');
});

test('rejects precision overflow and invalid fee rates', () => {
  assert.throws(() => calculateSpotOrderReservation({
    side: 'BUY', price: '1.001', quantity: '1', pairConfiguration
  }), (error) => error.code === 'SPOT_RESERVATION_PRECISION_INVALID');
  assert.throws(() => calculateSpotOrderReservation({
    side: 'BUY', price: '1', quantity: '1',
    pairConfiguration: { ...pairConfiguration, makerFeeRate: '0.001', takerFeeRate: '1.0' }
  }), (error) => error.code === 'SPOT_FEE_RATE_INVALID');
});

test('reserves against the higher maker or taker fee rate', () => {
  const result = calculateSpotOrderReservation({
    side: 'BUY', price: '25000.00', quantity: '0.01234567',
    pairConfiguration: { ...pairConfiguration, makerFeeRate: '0.002', takerFeeRate: '0.001' }
  });
  assert.equal(result.fee, '0.62');
  assert.equal(result.amount, '309.27');
});
