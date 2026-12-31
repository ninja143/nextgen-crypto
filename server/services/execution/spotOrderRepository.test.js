import test from 'node:test';
import assert from 'node:assert/strict';
import {
  submitSpotOrderInTransaction,
  spotOrderRepositoryInternals
} from './spotOrderRepository.js';

const request = {
  pair: 'BTC/USDT',
  side: 'BUY',
  type: 'LIMIT',
  timeInForce: 'GTC',
  price: '100',
  quantity: '1'
};

const existingOrder = {
  id: 42,
  request_hash: spotOrderRepositoryInternals.hashRequest(request),
  status: 'OPEN'
};

const createClient = (storedOrder = existingOrder) => {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      const statement = String(sql);
      calls.push({ statement, params });
      if (statement.includes('FROM exchange_orders')) return { rows: storedOrder ? [storedOrder] : [] };
      return { rows: [] };
    }
  };
};

test('acquires a transaction-scoped idempotency lock before reading an existing order', async () => {
  const client = createClient();
  const result = await submitSpotOrderInTransaction(client, {
    userId: 7,
    clientOrderId: 'client-123',
    ...request
  });

  assert.equal(client.calls[0].statement.includes('pg_advisory_xact_lock'), true);
  assert.equal(client.calls[1].statement.includes('FROM exchange_orders'), true);
  assert.deepEqual(client.calls[0].params, ['7:client-123']);
  assert.equal(result.replayed, true);
  assert.equal(result.order.id, 42);
});

test('rejects reuse of an idempotency key for a different request', async () => {
  const client = createClient({ ...existingOrder, request_hash: '0'.repeat(64) });
  await assert.rejects(
    () => submitSpotOrderInTransaction(client, {
      userId: 7,
      clientOrderId: 'client-123',
      ...request
    }),
    (error) => error.code === 'IDEMPOTENCY_CONFLICT'
  );
  assert.equal(client.calls[0].statement.includes('pg_advisory_xact_lock'), true);
});
