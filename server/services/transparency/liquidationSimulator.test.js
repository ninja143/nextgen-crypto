import test from 'node:test';
import assert from 'node:assert/strict';
import { LiquidationScenarioError, simulateLiquidation } from './liquidationSimulator.js';

test('estimates a long liquidation price below entry', () => {
  const result = simulateLiquidation({
    symbol: 'BTCUSDT',
    side: 'LONG',
    entryPrice: 50000,
    quantity: 0.2,
    leverage: 10,
    maintenanceMarginRate: 0.005
  });
  assert.ok(result.estimatedLiquidationPrice < result.entryPrice);
  assert.equal(result.executionEnabled, false);
  assert.equal(result.valuation, 'SIMPLIFIED_SCENARIO');
});

test('estimates a short liquidation price above entry', () => {
  const result = simulateLiquidation({
    symbol: 'ETHUSDT',
    side: 'SHORT',
    entryPrice: 3000,
    quantity: 2,
    leverage: 5,
    maintenanceMarginRate: 0.01
  });
  assert.ok(result.estimatedLiquidationPrice > result.entryPrice);
});

test('rejects invalid leverage and maintenance margin', () => {
  assert.throws(
    () => simulateLiquidation({ symbol: 'BTCUSDT', side: 'LONG', entryPrice: 50000, quantity: 1, leverage: 0 }),
    LiquidationScenarioError
  );
  assert.throws(
    () => simulateLiquidation({ symbol: 'BTCUSDT', side: 'LONG', entryPrice: 50000, quantity: 1, leverage: 10, maintenanceMarginRate: 0.2 }),
    LiquidationScenarioError
  );
});
