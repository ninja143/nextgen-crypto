import test from 'node:test';
import assert from 'node:assert/strict';
import { assessWithdrawalVelocity } from './transactionMonitoring.js';

test('does not flag fewer than five withdrawals per asset', () => {
  assert.deepEqual(assessWithdrawalVelocity([{ coin: 'USDT', withdrawal_count: 4 }]), []);
});

test('flags rapid withdrawals by asset without aggregating unlike assets', () => {
  const flags = assessWithdrawalVelocity([
    { coin: 'USDT', withdrawal_count: 5 },
    { coin: 'BTC', withdrawal_count: 10 }
  ]);
  assert.deepEqual(flags, [
    { asset: 'USDT', count: 5, riskLevel: 'MEDIUM', reasonCode: 'RAPID_WITHDRAWALS' },
    { asset: 'BTC', count: 10, riskLevel: 'HIGH', reasonCode: 'HIGH_FREQUENCY_WITHDRAWALS' }
  ]);
});
