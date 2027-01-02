import test from 'node:test';
import assert from 'node:assert/strict';
import { spotReservationInternals } from './spotReservationService.js';

test('normalizes reservation requests without floating-point conversion', () => {
  assert.deepEqual(spotReservationInternals.normalizeInput({
    userId: 12, assetCode: 'usdt', amount: '12.340000000000000001',
    reservationRef: 'order-55', action: 'reserve'
  }), {
    userId: 12, assetCode: 'USDT', amount: '12.340000000000000001',
    reservationRef: 'order-55', action: 'RESERVE'
  });
});

test('rejects invalid user, asset, action, reference and non-positive amounts', () => {
  const base = { userId: 12, assetCode: 'USDT', amount: '1', reservationRef: 'order-55', action: 'RESERVE' };
  for (const override of [
    { userId: 0 }, { assetCode: 'USDT!' }, { action: 'TRANSFER' },
    { reservationRef: 'bad ref' }, { amount: '0' }, { amount: '-1' }, { amount: '1e3' }
  ]) {
    assert.throws(() => spotReservationInternals.normalizeInput({ ...base, ...override }));
  }
});
