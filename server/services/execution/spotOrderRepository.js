import crypto from 'node:crypto';
import { matchOrder } from './matchingEngine.js';
import { getSpotPairConfiguration } from './pairConfiguration.js';

const canonicalRequest = (order) => ({
  pair: String(order.pair || '').trim().toUpperCase(),
  side: String(order.side || '').trim().toUpperCase(),
  type: String(order.type || 'LIMIT').trim().toUpperCase(),
  timeInForce: String(order.timeInForce || 'GTC').trim().toUpperCase(),
  price: order.price == null ? null : String(order.price),
  quantity: String(order.quantity)
});

const assertPositiveDecimal = (value, field) => {
  const raw = String(value ?? '').trim();
  if (!/^(?:0|[1-9][0-9]*)(?:[.][0-9]+)?$/.test(raw) || !/[1-9]/.test(raw)) {
    const error = new Error(`${field} must be greater than zero`);
    error.code = 'ORDER_VALUE_INVALID';
    throw error;
  }
};

const assertSupportedOrderShape = (request) => {
  if (!['BUY', 'SELL'].includes(request.side)) {
    const error = new Error('Order side must be BUY or SELL');
    error.code = 'ORDER_SIDE_UNSUPPORTED';
    throw error;
  }
  if (!['LIMIT', 'MARKET'].includes(request.type)) {
    const error = new Error('Only LIMIT and MARKET orders are supported');
    error.code = 'ORDER_TYPE_UNSUPPORTED';
    throw error;
  }
  if (!['GTC', 'IOC', 'FOK'].includes(request.timeInForce)) {
    const error = new Error('Unsupported time-in-force');
    error.code = 'TIME_IN_FORCE_UNSUPPORTED';
    throw error;
  }
  if (request.type === 'LIMIT' && request.price == null) {
    const error = new Error('Limit orders require an explicit price');
    error.code = 'LIMIT_PRICE_REQUIRED';
    throw error;
  }
  assertPositiveDecimal(request.quantity, 'quantity');
  if (request.type === 'LIMIT') assertPositiveDecimal(request.price, 'price');
};

const hashRequest = (request) => crypto.createHash('sha256')
  .update(JSON.stringify(request))
  .digest('hex');

const decimalPlaces = (value, field) => {
  const raw = String(value ?? '').trim();
  const match = /^(?:0|[1-9]\d*)(?:\.(\d+))?$/.exec(raw);
  if (!match) throw new Error(`${field} must be a non-negative decimal`);
  return match[1]?.length || 0;
};

const assertPairPrecision = (request, pairConfiguration) => {
  const violations = [
    ['quantity', request.quantity, pairConfiguration.basePrecision],
    ...(request.type === 'LIMIT'
      ? [['price', request.price, pairConfiguration.pricePrecision]]
      : [])
  ];
  for (const [field, value, precision] of violations) {
    if (decimalPlaces(value, field) > precision) {
      const error = new Error(`${field} exceeds configured pair precision of ${precision} decimal places`);
      error.code = 'PAIR_PRECISION_EXCEEDED';
      throw error;
    }
  }
};

/**
 * Submit a spot order within a caller-owned PostgreSQL transaction.
 * The per-pair row lock serializes book mutations and gives deterministic
 * price-time ordering. Callers must BEGIN/COMMIT/ROLLBACK.
 */
export const submitSpotOrderInTransaction = async (client, {
  userId,
  clientOrderId,
  pair,
  side,
  type = 'LIMIT',
  timeInForce = 'GTC',
  price = null,
  quantity
}) => {
  const request = canonicalRequest({ pair, side, type, timeInForce, price, quantity });
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) <= 0) {
    throw new Error('A valid user id is required');
  }
  if (typeof clientOrderId !== 'string' || !clientOrderId.trim() || clientOrderId.length > 128) {
    throw new Error('clientOrderId must be a non-empty string of at most 128 characters');
  }
  if (!/^[A-Z0-9]{2,12}\/[A-Z0-9]{2,12}$/.test(request.pair)) {
    throw new Error('Pair must be a normalized symbol such as BTC/USDT');
  }

  assertSupportedOrderShape(request);
  const requestHash = hashRequest(request);
  // Serialize idempotency checks across pairs: the pair lock below cannot
  // protect the same clientOrderId submitted concurrently for different pairs.
  await client.query(
    'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
    [`${Number(userId)}:${clientOrderId.trim()}`]
  );
  const existing = await client.query(
    `SELECT id, request_hash, status, original_quantity, remaining_quantity,
            filled_quantity, pair, side, order_type, time_in_force, price
     FROM exchange_orders
     WHERE user_id = $1 AND client_order_id = $2
     FOR UPDATE`,
    [Number(userId), clientOrderId.trim()]
  );
  if (existing.rows[0]) {
    if (existing.rows[0].request_hash !== requestHash) {
      const error = new Error('clientOrderId was already used for a different order');
      error.code = 'IDEMPOTENCY_CONFLICT';
      throw error;
    }
    const { rows: fills } = await client.query(
      `SELECT id, pair, maker_order_id, taker_order_id, maker_user_id, taker_user_id,
              price, quantity, created_at
       FROM exchange_fills
       WHERE maker_order_id = $1 OR taker_order_id = $1
       ORDER BY id ASC`,
      [existing.rows[0].id]
    );
    return { order: existing.rows[0], fills, replayed: true };
  }

  // New orders require an explicitly reviewed active pair configuration.
  // Resolve it before acquiring book locks or writing any order/fill rows.
  const pairConfiguration = await getSpotPairConfiguration(client, request.pair);
  assertPairPrecision(request, pairConfiguration);

  // The durable order schema has no quote-spend cap field yet. A MARKET BUY
  // must not consume unbounded quote liquidity; reject it until the cap is
  // modeled, validated, persisted, and covered by reservation/settlement.
  if (request.type === 'MARKET' && request.side === 'BUY') {
    const error = new Error('Market BUY orders require an explicit quote-spend cap');
    error.code = 'MARKET_BUY_SPEND_CAP_REQUIRED';
    throw error;
  }

  // Use the same pair-scoped advisory lock as cancellation so a cancel
  // cannot race with an incoming order while the order book is being mutated.
  await client.query(
    'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
    [`spot-book:${request.pair}`]
  );
  await client.query(
    `INSERT INTO exchange_order_books (pair) VALUES ($1)
     ON CONFLICT (pair) DO NOTHING`,
    [request.pair]
  );
  const { rows: [book] } = await client.query(
    'SELECT sequence FROM exchange_order_books WHERE pair = $1 FOR UPDATE',
    [request.pair]
  );
  const sequence = BigInt(book.sequence) + 1n;
  await client.query(
    'UPDATE exchange_order_books SET sequence = $2, updated_at = NOW() WHERE pair = $1',
    [request.pair, sequence.toString()]
  );

  const { rows: restingRows } = await client.query(
    `SELECT id, user_id, pair, side, order_type AS type, time_in_force AS "timeInForce",
            price::text, remaining_quantity::text AS quantity, sequence
     FROM exchange_orders
     WHERE pair = $1 AND side <> $2
       AND status IN ('OPEN', 'PARTIALLY_FILLED') AND remaining_quantity > 0
       AND (
         $3 = 'MARKET'
         OR ($2 = 'BUY' AND price <= $4::numeric)
         OR ($2 = 'SELL' AND price >= $4::numeric)
       )
     ORDER BY CASE WHEN side = 'SELL' THEN price END ASC,
              CASE WHEN side = 'BUY' THEN price END DESC,
              sequence ASC
     FOR UPDATE`,
    [request.pair, request.side, request.type, request.price]
  );

  const orderId = `pending-${Number(userId)}-${clientOrderId.trim()}`;
  const result = matchOrder({
    incomingOrder: {
      id: orderId,
      userId: String(userId),
      pair: request.pair,
      side: request.side,
      type: request.type,
      timeInForce: request.timeInForce,
      price: request.price,
      quantity: request.quantity,
      sequence: sequence.toString()
    },
    restingOrders: restingRows.map((row) => ({
      id: String(row.id),
      userId: String(row.user_id),
      pair: row.pair,
      side: row.side,
      type: row.type,
      timeInForce: row.timeInForce,
      price: row.price,
      quantity: row.quantity,
      sequence: row.sequence
    }))
  });

  if (result.status === 'REJECTED') {
    const { rows: [rejected] } = await client.query(
      `INSERT INTO exchange_orders
       (user_id, client_order_id, pair, side, order_type, time_in_force, price,
        original_quantity, remaining_quantity, filled_quantity, status, sequence, request_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,0,'REJECTED',$9,$10)
       RETURNING *`,
      [userId, clientOrderId.trim(), request.pair, request.side, request.type, request.timeInForce,
        request.price, request.quantity, sequence.toString(), requestHash]
    );
    return { order: rejected, fills: [], replayed: false, reason: result.reason };
  }

  const { rows: [taker] } = await client.query(
    `INSERT INTO exchange_orders
     (user_id, client_order_id, pair, side, order_type, time_in_force, price,
      original_quantity, remaining_quantity, filled_quantity, status, sequence, request_hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING *`,
    [
      userId, clientOrderId.trim(), request.pair, request.side, request.type, request.timeInForce,
      request.price, request.quantity, result.remainingQuantity, result.filledQuantity,
      result.status, sequence.toString(), requestHash
    ]
  );

  const fillRows = [];
  for (const fill of result.fills) {
    const { rows: [maker] } = await client.query(
      `UPDATE exchange_orders
       SET remaining_quantity = remaining_quantity - $2::numeric,
           filled_quantity = filled_quantity + $2::numeric,
           status = CASE WHEN remaining_quantity - $2::numeric = 0
             THEN 'FILLED' ELSE 'PARTIALLY_FILLED' END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, user_id, remaining_quantity, filled_quantity`,
      [fill.makerOrderId, fill.quantity]
    );
    if (!maker) throw new Error(`Resting order ${fill.makerOrderId} disappeared during matching`);
    const { rows: [savedFill] } = await client.query(
      `INSERT INTO exchange_fills
       (pair, maker_order_id, taker_order_id, maker_user_id, taker_user_id, price, quantity)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [request.pair, maker.id, taker.id, maker.user_id, userId, fill.price, fill.quantity]
    );
    fillRows.push(savedFill);
  }

  return { order: taker, fills: fillRows, pairConfiguration, replayed: false };
};


/**
 * Cancel a resting order inside a caller-owned PostgreSQL transaction.
 * The same per-pair lock used by submission serializes cancel-vs-match races.
 */
export const cancelSpotOrderInTransaction = async (client, { userId, orderId }) => {
  const normalizedUserId = Number(userId);
  const normalizedOrderId = Number(orderId);
  if (!Number.isSafeInteger(normalizedUserId) || normalizedUserId <= 0) {
    throw new Error('A valid user id is required');
  }
  if (!Number.isSafeInteger(normalizedOrderId) || normalizedOrderId <= 0) {
    throw new Error('A valid order id is required');
  }

  const { rows: [candidate] } = await client.query(
    'SELECT id, pair FROM exchange_orders WHERE id = $1 AND user_id = $2',
    [normalizedOrderId, normalizedUserId]
  );
  if (!candidate) {
    const error = new Error('Order not found');
    error.code = 'ORDER_NOT_FOUND';
    throw error;
  }

  await client.query(
    'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
    [`spot-book:${candidate.pair}`]
  );
  const { rows: [order] } = await client.query(
    `SELECT id, user_id, pair, side, order_type, status, original_quantity,
            remaining_quantity, filled_quantity, updated_at
     FROM exchange_orders WHERE id = $1 AND user_id = $2 FOR UPDATE`,
    [normalizedOrderId, normalizedUserId]
  );
  if (!order) {
    const error = new Error('Order not found');
    error.code = 'ORDER_NOT_FOUND';
    throw error;
  }
  // A retry after a successful cancellation is a read-only replay. This keeps
  // the lifecycle idempotent and prevents a future reservation-release step
  // from being applied twice when it is added to the same transaction.
  if (['CANCELLED', 'PARTIALLY_FILLED_CANCELLED'].includes(order.status)) {
    return order;
  }
  if (!['OPEN', 'PARTIALLY_FILLED'].includes(order.status)) {
    const error = new Error(`Order cannot be cancelled from status ${order.status}`);
    error.code = 'ORDER_NOT_CANCELLABLE';
    throw error;
  }

  const { rows: [cancelled] } = await client.query(
    `UPDATE exchange_orders
     SET status = CASE WHEN filled_quantity > 0 THEN 'PARTIALLY_FILLED_CANCELLED' ELSE 'CANCELLED' END,
         updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND status IN ('OPEN', 'PARTIALLY_FILLED')
     RETURNING id, pair, side, order_type, status, original_quantity,
               remaining_quantity, filled_quantity, updated_at`,
    [normalizedOrderId, normalizedUserId]
  );
  if (!cancelled) {
    const error = new Error('Order changed before cancellation could be completed');
    error.code = 'ORDER_STATE_CONFLICT';
    throw error;
  }
  return cancelled;
};

export const spotOrderRepositoryInternals = { canonicalRequest, hashRequest };
