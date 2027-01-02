import test from 'node:test';
import assert from 'node:assert/strict';
import {
  submitSpotOrderInTransaction,
  cancelSpotOrderInTransaction,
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

test('returns persisted fills when an order submission is replayed', async () => {
  const persistedOrder = {
    ...existingOrder,
    id: 77,
    status: 'FILLED',
    original_quantity: '1',
    remaining_quantity: '0',
    filled_quantity: '1'
  };
  const persistedFills = [{
    id: 501,
    pair: 'BTC/USDT',
    maker_order_id: 33,
    taker_order_id: 77,
    maker_user_id: 8,
    taker_user_id: 7,
    price: '99.5',
    quantity: '0.5'
  }, {
    id: 502,
    pair: 'BTC/USDT',
    maker_order_id: 77,
    taker_order_id: 88,
    maker_user_id: 7,
    taker_user_id: 9,
    price: '100',
    quantity: '0.5'
  }];
  const calls = [];
  const client = {
    async query(sql, params) {
      const statement = String(sql);
      calls.push({ statement, params });
      if (statement.includes('FROM exchange_orders')) return { rows: [persistedOrder] };
      if (statement.includes('FROM exchange_fills')) return { rows: persistedFills };
      return { rows: [] };
    }
  };

  const result = await submitSpotOrderInTransaction(client, {
    userId: 7,
    clientOrderId: 'client-123',
    ...request
  });

  assert.equal(result.replayed, true);
  assert.equal(result.order.id, 77);
  assert.deepEqual(result.fills, persistedFills);
  const fillRead = calls.find(({ statement }) => statement.includes('FROM exchange_fills'));
  assert.equal(fillRead.params[0], 77);
  assert.match(fillRead.statement, /maker_order_id = \$1 OR taker_order_id = \$1/);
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


test('cancels only the authenticated owner order under the pair lock', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      const statement = String(sql);
      calls.push({ statement, params });
      if (statement.includes('SELECT id, pair FROM exchange_orders')) {
        return { rows: [{ id: 42, pair: 'BTC/USDT' }] };
      }
      if (statement.includes('SELECT id, user_id, pair, side, order_type, status')) {
        return { rows: [{ id: 42, user_id: 7, pair: 'BTC/USDT', status: 'PARTIALLY_FILLED', remaining_quantity: '0.4', filled_quantity: '0.6' }] };
      }
      if (statement.includes('UPDATE exchange_orders')) {
        return { rows: [{ id: 42, pair: 'BTC/USDT', side: 'BUY', order_type: 'LIMIT', status: 'PARTIALLY_FILLED_CANCELLED', original_quantity: '1', remaining_quantity: '0.4', filled_quantity: '0.6' }] };
      }
      return { rows: [] };
    }
  };

  const result = await cancelSpotOrderInTransaction(client, { userId: 7, orderId: 42 });
  assert.equal(calls[1].statement.includes('pg_advisory_xact_lock'), true);
  assert.equal(result.status, 'PARTIALLY_FILLED_CANCELLED');
  assert.equal(result.remaining_quantity, '0.4');
  assert.equal(result.filled_quantity, '0.6');
});

test('does not cancel an order in a terminal state', async () => {
  const client = {
    async query(sql) {
      const statement = String(sql).replace(/\\s+/g, ' ').trim();
      if (statement.includes('SELECT id, pair FROM exchange_orders')) return { rows: [{ id: 42, pair: 'BTC/USDT' }] };
      if (statement.includes('pg_advisory_xact_lock')) return { rows: [] };
      if (statement.includes('SELECT id, user_id, pair, side, order_type, status')) return { rows: [{ id: 42, user_id: 7, pair: 'BTC/USDT', status: 'FILLED' }] };
      throw new Error('Unexpected query');
    }
  };
  await assert.rejects(
    () => cancelSpotOrderInTransaction(client, { userId: 7, orderId: 42 }),
    (error) => error.code === 'ORDER_NOT_CANCELLABLE'
  );
});

test('serializes new submissions with cancellation using the same pair lock', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      const statement = String(sql);
      calls.push({ statement, params });
      if (statement.includes('FROM exchange_orders') && statement.includes('WHERE user_id = $1')) {
        return { rows: [] };
      }
      if (statement.includes('FROM trading_pairs')) return { rows: [{ base_currency: 'BTC', quote_currency: 'USDT', status: 'ACTIVE', base_precision: 8, quote_precision: 2, price_precision: 2, maker_fee_rate: '0.001', taker_fee_rate: '0.002' }] };
      if (statement.includes('SELECT pg_advisory_xact_lock') && params?.[0] === 'spot-book:BTC/USDT') {
        return { rows: [] };
      }
      if (statement.includes('SELECT sequence FROM exchange_order_books')) {
        return { rows: [{ sequence: 0 }] };
      }
      if (statement.includes('FROM exchange_orders') && statement.includes('side <> $2')) {
        return { rows: [] };
      }
      if (statement.includes('INSERT INTO exchange_orders')) {
        return { rows: [{
          id: 99, user_id: 7, client_order_id: 'client-new', pair: 'BTC/USDT',
          side: 'BUY', order_type: 'LIMIT', time_in_force: 'GTC', price: '100',
          original_quantity: '1', remaining_quantity: '1', filled_quantity: '0',
          status: 'OPEN', sequence: 1
        }] };
      }
      return { rows: [] };
    }
  };

  const result = await submitSpotOrderInTransaction(client, {
    userId: 7, clientOrderId: 'client-new', ...request
  });
  const restingQuery = calls.find(({ statement }) => statement.includes('side <> $2'));
  assert.ok(restingQuery.statement.includes("$3 = 'MARKET'"));
  assert.ok(restingQuery.statement.includes('price <= $4::numeric'));
  assert.ok(restingQuery.statement.includes('price >= $4::numeric'));
  assert.deepEqual(restingQuery.params, ['BTC/USDT', 'BUY', 'LIMIT', '100']);

  const pairLockIndex = calls.findIndex(({ statement, params }) =>
    statement.includes('pg_advisory_xact_lock') && params?.[0] === 'spot-book:BTC/USDT'
  );
  const bookInsertIndex = calls.findIndex(({ statement }) =>
    statement.includes('INSERT INTO exchange_order_books')
  );
  assert.ok(pairLockIndex >= 0);
  assert.ok(bookInsertIndex > pairLockIndex);
  assert.equal(result.order.id, 99);
  assert.equal(result.order.status, 'OPEN');
  assert.equal(result.pairConfiguration.pair, 'BTC/USDT');
});

test('fails closed for an unconfigured pair before mutating the order book', async () => {
  const calls = [];
  const client = {
    async query(sql, params) {
      const statement = String(sql);
      calls.push({ statement, params });
      if (statement.includes('FROM exchange_orders') && statement.includes('WHERE user_id = $1')) return { rows: [] };
      if (statement.includes('FROM trading_pairs')) return { rows: [] };
      return { rows: [] };
    }
  };
  await assert.rejects(
    () => submitSpotOrderInTransaction(client, { userId: 7, clientOrderId: 'unconfigured-pair', ...request }),
    (error) => error.code === 'PAIR_NOT_ACTIVE'
  );
  assert.equal(calls.some(({ statement }) => statement.includes('INSERT INTO exchange_order_books')), false);
  assert.equal(calls.some(({ statement }) => statement.includes('INSERT INTO exchange_orders')), false);
});


test('replays an already-cancelled order without issuing a second update', async () => {
  const calls = [];
  const cancelledOrder = {
    id: 42,
    user_id: 7,
    pair: 'BTC/USDT',
    side: 'BUY',
    order_type: 'LIMIT',
    status: 'PARTIALLY_FILLED_CANCELLED',
    original_quantity: '1',
    remaining_quantity: '0.4',
    filled_quantity: '0.6',
    updated_at: '2027-01-01T00:00:00.000Z'
  };
  const client = {
    async query(sql) {
      const statement = String(sql);
      calls.push(statement);
      if (statement.includes('SELECT id, pair FROM exchange_orders')) {
        return { rows: [{ id: 42, pair: 'BTC/USDT' }] };
      }
      if (statement.includes('SELECT pg_advisory_xact_lock')) return { rows: [] };
      if (statement.includes('SELECT id, user_id, pair, side, order_type, status')) {
        return { rows: [cancelledOrder] };
      }
      throw new Error('Unexpected query');
    }
  };

  const result = await cancelSpotOrderInTransaction(client, { userId: 7, orderId: 42 });
  assert.deepEqual(result, cancelledOrder);
  assert.equal(calls.some((statement) => statement.includes('UPDATE exchange_orders')), false);
});


const precisionClient = () => {
  const calls = [];
  return {
    calls,
    async query(sql) {
      const statement = String(sql);
      calls.push(statement);
      if (statement.includes('FROM exchange_orders') && statement.includes('WHERE user_id = $1')) return { rows: [] };
      if (statement.includes('FROM trading_pairs')) {
        return { rows: [{
          base_currency: 'BTC',
          quote_currency: 'USDT',
          status: 'ACTIVE',
          base_precision: 3,
          quote_precision: 2,
          price_precision: 2,
          maker_fee_rate: '0.001',
          taker_fee_rate: '0.002'
        }] };
      }
      return { rows: [] };
    }
  };
};

test('rejects unsupported order side, type and time-in-force before database access', async (t) => {
  const invalidOrders = [
    { field: 'side', value: 'HOLD', code: 'ORDER_SIDE_UNSUPPORTED' },
    { field: 'type', value: 'STOP_MARKET', code: 'ORDER_TYPE_UNSUPPORTED' },
    { field: 'timeInForce', value: 'DAY', code: 'TIME_IN_FORCE_UNSUPPORTED' }
  ];

  for (const invalid of invalidOrders) {
    await t.test(invalid.field, async () => {
      const client = precisionClient();
      await assert.rejects(
        () => submitSpotOrderInTransaction(client, {
          userId: 7,
          clientOrderId: `invalid-${invalid.field}`,
          ...request,
          [invalid.field]: invalid.value
        }),
        (error) => error.code === invalid.code
      );
      assert.equal(client.calls.length, 0);
    });
  }
});

test('rejects a LIMIT order without a price before database access', async () => {
  const client = precisionClient();
  await assert.rejects(
    () => submitSpotOrderInTransaction(client, {
      userId: 7,
      clientOrderId: 'limit-without-price',
      ...request,
      price: null
    }),
    (error) => error.code === 'LIMIT_PRICE_REQUIRED'
  );
  assert.equal(client.calls.length, 0);
});

test('rejects market BUY without an explicit quote-spend cap before book writes', async () => {
  const client = precisionClient();
  await assert.rejects(
    () => submitSpotOrderInTransaction(client, {
      userId: 7,
      clientOrderId: 'market-buy-without-cap',
      ...request,
      type: 'MARKET',
      price: null
    }),
    (error) => error.code === 'MARKET_BUY_SPEND_CAP_REQUIRED'
  );
  assert.equal(client.calls.some((statement) => statement.includes('INSERT INTO exchange_order_books')), false);
  assert.equal(client.calls.some((statement) => statement.includes('INSERT INTO exchange_orders')), false);
});

test('rejects quantity precision beyond the configured base-asset precision before book writes', async () => {
  const client = precisionClient();
  await assert.rejects(
    () => submitSpotOrderInTransaction(client, {
      userId: 7, clientOrderId: 'precision-quantity', ...request, quantity: '1.0001'
    }),
    (error) => error.code === 'PAIR_PRECISION_EXCEEDED'
  );
  assert.equal(client.calls.some((statement) => statement.includes('INSERT INTO exchange_order_books')), false);
  assert.equal(client.calls.some((statement) => statement.includes('INSERT INTO exchange_orders')), false);
});

test('rejects limit price precision beyond the configured quote-asset precision before book writes', async () => {
  const client = precisionClient();
  await assert.rejects(
    () => submitSpotOrderInTransaction(client, {
      userId: 7, clientOrderId: 'precision-price', ...request, price: '100.001'
    }),
    (error) => error.code === 'PAIR_PRECISION_EXCEEDED'
  );
  assert.equal(client.calls.some((statement) => statement.includes('INSERT INTO exchange_order_books')), false);
  assert.equal(client.calls.some((statement) => statement.includes('INSERT INTO exchange_orders')), false);
});

test('rejects zero quantity and zero limit price before database access', async (t) => {
  const invalidValues = [
    { name: 'zero quantity', overrides: { quantity: '0' } },
    { name: 'zero limit price', overrides: { price: '0.00' } }
  ];

  for (const invalid of invalidValues) {
    await t.test(invalid.name, async () => {
      const client = precisionClient();
      await assert.rejects(
        () => submitSpotOrderInTransaction(client, {
          userId: 7,
          clientOrderId: `zero-${invalid.name.replaceAll(' ', '-')}`,
          ...request,
          ...invalid.overrides
        }),
        (error) => error.code === 'ORDER_VALUE_INVALID'
      );
      assert.equal(client.calls.length, 0);
    });
  }
});
