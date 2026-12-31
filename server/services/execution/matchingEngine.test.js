import test from 'node:test';
import assert from 'node:assert/strict';
import { matchOrder } from './matchingEngine.js';

const maker = (id, side, price, quantity, sequence, userId = `user-${id}`) => ({
  id, userId, pair: 'BTC/USDT', side, type: 'LIMIT', price, quantity, sequence
});

test('matches best price first, then FIFO at the same price', () => {
  const result = matchOrder({
    incomingOrder: { id: 't1', userId: 'buyer', pair: 'BTC/USDT', side: 'BUY', type: 'LIMIT', price: '101', quantity: '2' },
    restingOrders: [
      maker('s2', 'SELL', '100', '1', 2),
      maker('s1', 'SELL', '100', '1', 1),
      maker('s3', 'SELL', '101', '1', 3)
    ]
  });
  assert.deepEqual(result.fills.map((fill) => fill.makerOrderId), ['s1', 's2']);
  assert.equal(result.status, 'FILLED');
  assert.equal(result.filledQuantity, '2');
});

test('does not execute a limit order beyond its limit price', () => {
  const result = matchOrder({
    incomingOrder: { id: 't2', userId: 'buyer', pair: 'BTC/USDT', side: 'BUY', type: 'LIMIT', price: '99', quantity: '1' },
    restingOrders: [maker('s4', 'SELL', '100', '1', 1)]
  });
  assert.equal(result.status, 'OPEN');
  assert.equal(result.fills.length, 0);
});

test('cancels the unfilled remainder of an IOC order', () => {
  const result = matchOrder({
    incomingOrder: { id: 't3', userId: 'buyer', pair: 'BTC/USDT', side: 'BUY', type: 'LIMIT', price: '101', quantity: '2', timeInForce: 'IOC' },
    restingOrders: [maker('s5', 'SELL', '100', '1', 1)]
  });
  assert.equal(result.status, 'PARTIALLY_FILLED_CANCELLED');
  assert.equal(result.filledQuantity, '1');
  assert.equal(result.remainingQuantity, '1');
  assert.equal(result.restingOrder, null);
});

test('rejects an FOK order unless the entire quantity is executable', () => {
  const result = matchOrder({
    incomingOrder: { id: 't4', userId: 'buyer', pair: 'BTC/USDT', side: 'BUY', type: 'LIMIT', price: '101', quantity: '2', timeInForce: 'FOK' },
    restingOrders: [maker('s6', 'SELL', '100', '1', 1)]
  });
  assert.equal(result.status, 'REJECTED');
  assert.equal(result.reason, 'FOK_NOT_FULLY_EXECUTABLE');
  assert.equal(result.fills.length, 0);
});

test('rejects self-trading without producing a fill', () => {
  const result = matchOrder({
    incomingOrder: { id: 't5', userId: 'same-user', pair: 'BTC/USDT', side: 'BUY', type: 'LIMIT', price: '101', quantity: '1' },
    restingOrders: [maker('s7', 'SELL', '100', '1', 1, 'same-user')]
  });
  assert.equal(result.status, 'REJECTED');
  assert.equal(result.reason, 'SELF_TRADE_PREVENTION');
});

test('uses exact decimal arithmetic for partial fills', () => {
  const result = matchOrder({
    incomingOrder: { id: 't6', userId: 'buyer', pair: 'BTC/USDT', side: 'BUY', type: 'LIMIT', price: '100', quantity: '0.30000001' },
    restingOrders: [maker('s8', 'SELL', '99', '0.10000001', 1), maker('s9', 'SELL', '100', '0.2', 2)]
  });
  assert.equal(result.filledQuantity, '0.30000001');
  assert.equal(result.status, 'FILLED');
});

test('FOK ignores resting liquidity outside the limit price', () => {
  const result = matchOrder({
    incomingOrder: { id: 't7', userId: 'buyer', pair: 'BTC/USDT', side: 'BUY', type: 'LIMIT', price: '99', quantity: '1', timeInForce: 'FOK' },
    restingOrders: [maker('s10', 'SELL', '100', '5', 1)]
  });
  assert.equal(result.status, 'REJECTED');
  assert.equal(result.reason, 'FOK_NOT_FULLY_EXECUTABLE');
});

test('self-trade rejection leaves resting quantities unchanged', () => {
  const ownOrder = maker('s11', 'SELL', '100', '1', 1, 'same-user');
  const result = matchOrder({
    incomingOrder: { id: 't8', userId: 'same-user', pair: 'BTC/USDT', side: 'BUY', type: 'LIMIT', price: '101', quantity: '1' },
    restingOrders: [ownOrder]
  });
  assert.equal(result.status, 'REJECTED');
  assert.equal(ownOrder.quantity, '1');
});

test('preserves FIFO ordering beyond JavaScript safe integer precision', () => {
  const result = matchOrder({
    incomingOrder: {
      id: 't-large-seq', userId: 'buyer', pair: 'BTC/USDT',
      side: 'BUY', type: 'LIMIT', price: '100', quantity: '1'
    },
    restingOrders: [
      maker('s-later', 'SELL', '100', '1', '9007199254740993'),
      maker('s-earlier', 'SELL', '100', '1', '9007199254740992')
    ]
  });
  assert.deepEqual(result.fills.map((fill) => fill.makerOrderId), ['s-earlier']);
});
