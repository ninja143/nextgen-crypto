import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSubscriptionPolicy,
  extractSocketToken,
  normalizeMarketPair
} from './socketSecurity.js';

const supportedPairs = ['BTC/USDT', 'ETH/USDT'];

test('extracts a token from Socket.IO auth payload', () => {
  assert.equal(extractSocketToken({ auth: { token: 'signed-token' } }), 'signed-token');
});

test('extracts a bearer token from the authorization header', () => {
  assert.equal(extractSocketToken({ headers: { authorization: 'Bearer signed-token' } }), 'signed-token');
});

test('does not accept tokens from query strings', () => {
  assert.equal(extractSocketToken({ query: { token: 'query-token' } }), null);
});

test('normalizes only supported market pairs', () => {
  assert.equal(normalizeMarketPair(' btc/usdt ', supportedPairs), 'BTC/USDT');
  assert.equal(normalizeMarketPair('DOGE/USDT', supportedPairs), null);
  assert.equal(normalizeMarketPair({ pair: 'BTC/USDT' }, supportedPairs), null);
});

test('limits subscription count and subscription frequency', () => {
  const guard = createSubscriptionPolicy({ maxSubscriptions: 2, minIntervalMs: 100 });
  const socket = { data: {} };

  assert.deepEqual(guard(socket, 'BTC/USDT', 1000), { allowed: true });
  assert.deepEqual(guard(socket, 'BTC/USDT', 1001), { allowed: true });
  assert.deepEqual(guard(socket, 'ETH/USDT', 1050), { allowed: false, reason: 'RATE_LIMITED' });
  assert.deepEqual(guard(socket, 'ETH/USDT', 1100), { allowed: true });
  assert.deepEqual(guard(socket, 'SOL/USDT', 1200), { allowed: false, reason: 'SUBSCRIPTION_LIMIT' });
});
