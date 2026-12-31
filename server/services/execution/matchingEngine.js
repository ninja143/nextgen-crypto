const SCALE = 8;
const UNIT = 10n ** BigInt(SCALE);

const toUnits = (value, field) => {
  const raw = String(value ?? '').trim();
  if (!/^(0|[1-9]\d*)(?:\.(\d{1,8}))?$/.test(raw)) {
    throw new Error(`${field} must be a positive decimal with at most 8 decimal places`);
  }
  const [whole, fraction = ''] = raw.split('.');
  const units = BigInt(whole) * UNIT + BigInt(fraction.padEnd(SCALE, '0') || '0');
  if (units <= 0n) throw new Error(`${field} must be greater than zero`);
  return units;
};

const fromUnits = (units) => {
  const whole = units / UNIT;
  const fraction = (units % UNIT).toString().padStart(SCALE, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
};

const comparePriority = (side) => (left, right) => {
  const priceDifference = side === 'BUY'
    ? right.priceUnits - left.priceUnits
    : left.priceUnits - right.priceUnits;
  if (priceDifference !== 0n) return priceDifference > 0n ? 1 : -1;
  return left.sequence < right.sequence ? -1 : left.sequence > right.sequence ? 1 : 0;
};

export const normalizeOrder = (order) => {
  const side = String(order.side || '').toUpperCase();
  const type = String(order.type || 'LIMIT').toUpperCase();
  const timeInForce = String(order.timeInForce || 'GTC').toUpperCase();
  if (!['BUY', 'SELL'].includes(side)) throw new Error('Order side must be BUY or SELL');
  if (!['LIMIT', 'MARKET'].includes(type)) throw new Error('Only LIMIT and MARKET orders are supported by the core matcher');
  if (!['GTC', 'IOC', 'FOK'].includes(timeInForce)) throw new Error('Unsupported time-in-force');
  if (!order.id || !order.userId || !order.pair) throw new Error('Order id, userId and pair are required');
  const quantityUnits = toUnits(order.remainingQuantity ?? order.quantity, 'quantity');
  const priceUnits = type === 'LIMIT' ? toUnits(order.price, 'price') : null;
  return {
    ...order,
    id: String(order.id),
    userId: String(order.userId),
    pair: String(order.pair).trim().toUpperCase(),
    side,
    type,
    timeInForce,
    quantityUnits,
    remainingUnits: quantityUnits,
    priceUnits,
    sequence: BigInt(order.sequence ?? 0)
  };
};

const crosses = (incoming, resting) => incoming.type === 'MARKET'
  || (incoming.side === 'BUY'
    ? incoming.priceUnits >= resting.priceUnits
    : incoming.priceUnits <= resting.priceUnits);

export const matchOrder = ({ incomingOrder, restingOrders = [] }) => {
  const incoming = normalizeOrder(incomingOrder);
  const oppositeSide = incoming.side === 'BUY' ? 'SELL' : 'BUY';
  const book = restingOrders
    .map(normalizeOrder)
    .filter((order) => order.pair === incoming.pair && order.side === oppositeSide && order.remainingUnits > 0n)
    .sort(comparePriority(oppositeSide));

  const executableBook = book.filter((order) => crosses(incoming, order));
  const available = executableBook.reduce((sum, order) => sum + order.remainingUnits, 0n);
  if (incoming.timeInForce === 'FOK' && available < incoming.quantityUnits) {
    return {
      orderId: incoming.id,
      status: 'REJECTED',
      reason: 'FOK_NOT_FULLY_EXECUTABLE',
      fills: [],
      remainingQuantity: fromUnits(incoming.quantityUnits)
    };
  }

  if (executableBook.some((maker) => maker.userId === incoming.userId)) {
    return {
      orderId: incoming.id,
      status: 'REJECTED',
      reason: 'SELF_TRADE_PREVENTION',
      fills: [],
      remainingQuantity: fromUnits(incoming.quantityUnits)
    };
  }

  const fills = [];
  for (const maker of executableBook) {
    if (incoming.remainingUnits === 0n || !crosses(incoming, maker)) break;
    const fillUnits = incoming.remainingUnits < maker.remainingUnits
      ? incoming.remainingUnits
      : maker.remainingUnits;
    incoming.remainingUnits -= fillUnits;
    maker.remainingUnits -= fillUnits;
    fills.push({
      makerOrderId: maker.id,
      takerOrderId: incoming.id,
      pair: incoming.pair,
      side: incoming.side,
      price: fromUnits(maker.priceUnits),
      quantity: fromUnits(fillUnits),
      makerUserId: maker.userId,
      takerUserId: incoming.userId
    });
  }

  const filledUnits = incoming.quantityUnits - incoming.remainingUnits;
  const status = incoming.remainingUnits === 0n
    ? 'FILLED'
    : filledUnits > 0n && incoming.timeInForce === 'IOC'
      ? 'PARTIALLY_FILLED_CANCELLED'
      : incoming.type === 'MARKET' || incoming.timeInForce === 'IOC'
        ? 'CANCELLED'
        : filledUnits > 0n
          ? 'PARTIALLY_FILLED'
          : 'OPEN';

  return {
    orderId: incoming.id,
    status,
    fills,
    filledQuantity: fromUnits(filledUnits),
    remainingQuantity: fromUnits(incoming.remainingUnits),
    restingOrder: status === 'OPEN' || status === 'PARTIALLY_FILLED'
      ? { ...incomingOrder, remainingQuantity: fromUnits(incoming.remainingUnits) }
      : null,
    bookUpdates: book
      .filter((order) => order.remainingUnits !== normalizeOrder(restingOrders.find((item) => String(item.id) === order.id)).remainingUnits)
      .map((order) => ({ orderId: order.id, remainingQuantity: fromUnits(order.remainingUnits) }))
  };
};

export const matchingEngineInternals = { toUnits, fromUnits, comparePriority };
