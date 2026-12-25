import { query } from '../database.js';

// Order side enum
export const OrderSide = {
  BUY: 'buy',
  SELL: 'sell'
};

// Order type enum
export const OrderType = {
  LIMIT: 'limit',
  MARKET: 'market',
  STOP: 'stop',
  STOP_LIMIT: 'stop-limit',
  OCO: 'oco',
  TRAILING_STOP: 'trailing-stop'
};

// Time in force enum
export const TimeInForce = {
  GTC: 'gtc',
  IOC: 'ioct',
  FOK: 'fok',
  DAY: 'day'
};

// Order status enum
export const OrderStatus = {
  PENDING: 'pending',
  NEW: 'new',
  PARTIALLY_FILLED: 'partially_filled',
  FULLY_FILLED: 'fully_filled',
  CANCELLED: 'cancelled',
  REJECTED: 'rejected',
  EXPIRED: 'expired'
};

// In-memory order book storage (in production, use Redis)
const orderBooks = new Map(); // symbol -> { bids: [], asks: [] }

/**
 * Get or create order book for a symbol
 * @param {string} symbol - Trading pair symbol
 * @returns {Object} Order book with bids and asks arrays
 */
export function getOrderBook(symbol) {
  symbol = symbol.toUpperCase();
  if (!orderBooks.has(symbol)) {
    orderBooks.set(symbol, {
      bids: [], // [price, quantity] pairs, sorted descending
      asks: []  // [price, quantity] pairs, sorted ascending
    });
  }
  return orderBooks.get(symbol);
}

/**
 * Add an order to the order book
 * @param {Object} order - Order object {id, userId, symbol, side, orderType, price, quantity, timeInForce}
 * @returns {Object} Result {success, order, filledQuantity, remainingMessage}
 */
export function addOrder(order) {
  const ob = getOrderBook(order.symbol);
  const { side, price, quantity, orderType } = order;

  // For market orders, use mid price (in real implementation, get from price feed)
  const effectivePrice = orderType === OrderType.MARKET ? price : price;

  if (side === OrderSide.BUY) {
    // Check if market order can fill immediately
    if (orderType === OrderType.MARKET && ob.asks.length > 0) {
      return matchOrder(order, ob.asks);
    }
    ob.bids.push([effectivePrice, quantity]);
    ob.bids.sort((a, b) => b[0] - a[0]); // Sort by price descending
    return { success: true, order, filledQuantity: 0 };
  } else {
    // SELL side
    if (orderType === OrderType.MARKET && ob.bids.length > 0) {
      return matchOrder(order, ob.bids);
    }
    ob.asks.push([effectivePrice, quantity]);
    ob.asks.sort((a, b) => a[0] - b[0]); // Sort by price ascending
    return { success: true, order, filledQuantity: 0 };
  }
}

/**
 * Match an order against the opposite side of the order book
 * @param {Object} order - The incoming order
 * @param {Array} oppositeBook - The opposite side order book [[price, qty], ...]
 * @returns {Object} Result {success, order, filledQuantity, trades}
 */
function matchOrder(order, oppositeBook) {
  const filledQuantity = [];
  let remaining = order.quantity;
  const trades = [];

  // Process orders from best price first
  while (remaining > 0 && oppositeBook.length > 0) {
    const [bookPrice, bookQty] = oppositeBook[0];

    // Check price condition
    let canMatch;
    if (order.side === OrderSide.BUY) {
      // Buy order matches asks at or below buy price
      canMatch = order.price >= bookPrice;
    } else {
      // Sell order matches bids at or above sell price
      canMatch = order.price <= bookPrice;
    }

    if (!canMatch) break;

    const matchQty = Math.min(remaining, bookQty);
    const matchPrice = order.side === OrderSide.BUY ? bookPrice : order.price;

    // Create trade record
    trades.push({
      id: `${order.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      price: matchPrice,
      quantity: matchQty,
      buySide: order.side === OrderSide.BUY,
      symbol: order.symbol,
      orderId: order.id
    });

    remaining -= matchQty;

    // Update order book
    if (bookQty === matchQty) {
      oppositeBook.shift(); // Fully consumed
    } else {
      oppositeBook[0][1] -= matchQty; // Partially filled
    }
  }

  return {
    success: trades.length > 0,
    order: { ...order, remainingQuantity: remaining > 0 ? remaining : 0, filledQuantity: order.quantity - remaining },
    filledQuantity: order.quantity - remaining,
    trades
  };
}

/**
 * Get the best bid and ask prices for a symbol
 * @param {string} symbol - Trading pair symbol
 * @returns {Object} {bestBid, bestAsk, spread}
 */
export function getBestPrices(symbol) {
  const ob = getOrderBook(symbol);

  let bestBid = null;
  let bestAsk = null;

  if (ob.bids.length > 0) {
    bestBid = ob.bids[0][0]; // Best bid is highest price
  }

  if (ob.asks.length > 0) {
    bestAsk = ob.asks[0][0]; // Best ask is lowest price
  }

  return {
    bestBid,
    bestAsk,
    spread: bestBid && bestAsk ? bestAsk - bestBid : null
  };
}

/**
 * Get order book depth (top N levels)
 * @param {string} symbol - Trading pair symbol
 * @param {number} depth - Number of levels to return
 * @returns {Object} {bids, asks} - Arrays of [price, quantity]
 */
export function getOrderBookDepth(symbol, depth = 5) {
  const ob = getOrderBook(symbol);

  const bids = ob.bids.slice(0, depth).map(([price, qty]) => ({ price, quantity: qty }));
  const asks = ob.asks.slice(0, depth).map(([price, qty]) => ({ price, quantity: qty }));

  return { bids, asks };
}

/**
 * Cancel an order from the order book
 * @param {string} symbol - Trading pair symbol
 * @param {string} orderId - Order ID to cancel
 * @returns {boolean} Whether the order was found and cancelled
 */
export function cancelOrder(symbol, orderId) {
  const ob = getOrderBook(symbol);

  // Remove from bids
  for (let i = ob.bids.length - 1; i >= 0; i--) {
    if (ob.bids[i][2] === orderId || ob.bids[i].id === orderId) {
      ob.bids.splice(i, 1);
    }
  }

  // Remove from asks
  for (let i = ob.asks.length - 1; i >= 0; i--) {
    if (ob.asks[i][2] === orderId || ob.asks[i].id === orderId) {
      ob.asks.splice(i, 1);
    }
  }

  return ob.bids.length > 0 || ob.asks.length > 0; // Return true if order was found
}

/**
 * Get all open orders for a symbol
 * @param {string} symbol - Trading pair symbol
 * @returns {Object} {bids: [], asks: []}
 */
export function getOpenOrders(symbol) {
  const ob = getOrderBook(symbol);
  return {
    bids: [...ob.bids],
    asks: [...ob.asks]
  };
}

export { OrderSide, OrderType, TimeInForce, OrderStatus };
export default { addOrder, getOrderBook, getBestPrices, getOrderBookDepth, cancelOrder, getOpenOrders };