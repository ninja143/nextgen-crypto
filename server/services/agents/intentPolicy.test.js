import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentPolicyError, evaluateAgentIntent, parseAgentInstruction } from './intentPolicy.js';

const policy = {
  allowed_assets: ['BTC', 'ETH'],
  max_order_notional: '2000',
  daily_notional_limit: '5000',
  max_actions_per_day: 5,
  max_loss_budget: '100'
};

test('parses a simple natural-language intent without an external model', () => {
  const result = parseAgentInstruction({ instruction: 'buy 0.01 BTC at 95000 stop-loss at 93000' });
  assert.equal(result.side, 'BUY');
  assert.equal(result.symbol, 'BTC');
  assert.equal(result.quantity, '0.01');
});

test('builds a preview only when every hard policy limit passes', () => {
  const result = evaluateAgentIntent({
    input: { symbol: 'BTC', side: 'BUY', quantity: '0.01', limitPrice: '95000', stopLossPrice: '94000' },
    policy,
    dailyUsage: { notional: 100, actions: 1 }
  });
  assert.equal(result.preview.executionEnabled, false);
  assert.equal(result.preview.requiresUserApproval, true);
  assert.equal(result.preview.estimatedNotional, 950);
});

test('rejects disallowed assets and order notional above policy', () => {
  assert.throws(
    () => evaluateAgentIntent({ input: { symbol: 'SOL', side: 'BUY', quantity: 1, limitPrice: 10, stopLossPrice: 9 }, policy }),
    AgentPolicyError
  );
  assert.throws(
    () => evaluateAgentIntent({ input: { symbol: 'BTC', side: 'BUY', quantity: 1, limitPrice: 3000, stopLossPrice: 2900 }, policy }),
    /per-order notional/
  );
});

test('rejects invalid stop-loss direction and loss budget', () => {
  assert.throws(
    () => evaluateAgentIntent({ input: { symbol: 'BTC', side: 'BUY', quantity: 0.1, limitPrice: 1000, stopLossPrice: 1100 }, policy }),
    /BUY stop-loss/
  );
  assert.throws(
    () => evaluateAgentIntent({ input: { symbol: 'BTC', side: 'BUY', quantity: 0.1, limitPrice: 1000, stopLossPrice: 800 }, policy }),
    /loss budget/
  );
});
