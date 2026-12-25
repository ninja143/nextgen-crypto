import { OrderSide, OrderType, OrderStatus, TimeInForce } from '../matchingEngine.js';
import { query, queryOne } from '../database.js';

// Order status tracking in database
const orderStatusMap = new Map();

/**
 * Save an order to the database
 * @param {Object} order - Order details {id, userId, symbol, side, orderType, price, quantity, timeInForce, status}
 * @returns {Promise<Object>} Saved order with DB ID
 */
export async function saveOrder(order) {
  const result = await query(
    `INSERT INTO orders (user_id, symbol, side, order_type, price, original_quantity, remaining_quantity, average_price, time_in_force, status, post_only, oco_partner_order_id, trigger_price)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [order.userId, order.symbol, order.side, order.orderType, order.price, order.quantity, order.quantity, 0, order.timeInForce, OrderStatus.PENDING, order.postOnly || false, order.ocoPartnerOrderId || null, order.triggerPrice || null]
  );

  order.id = result.insertId;
  orderStatusMap.set(order.id, OrderStatus.PENDING);

  return { ...order, dbId: result.insertId };
}

/**
 * Update order status in database and in-memory
 * @param {string} orderId - Order ID
 * @param {string} status - New status
 * @returns {Promise<boolean>} Whether update was successful
 */
export async function updateOrderStatus(orderId, status) {
  await query(
    `UPDATE orders SET status = ? WHERE id = ?`,
    [status, orderId]
  );

  orderStatusMap.set(orderId, status);
  return true;
}

/**
 * Find order by ID
 * @param {string} orderId - Order ID
 * @returns {Promise<Object|null>} Order or null
 */
export async function findOrderById(orderId) {
  const result = await queryOne(
    `SELECT * FROM orders WHERE id = ?`,
    [orderId]
  );
  return result || null;
}

/**
 * Find active orders for a user
 * @param {string} userId - User ID
 * @returns {Promise<Array>} Array of active orders
 */
export async function findActiveOrdersByUserId(userId) {
  const result = await query(
    `SELECT * FROM orders WHERE user_id = ? AND status IN (?, ?)`,
    [userId, OrderStatus.NEW, OrderStatus.PARTIALLY_FILLED]
  );
  return result || [];
}

/**
 * Find orders by symbol for a user
 * @param {string} userId - User ID
 * @param {string} symbol - Trading pair
 * @returns {Promise<Array>} Array of orders
 */
export async function findOrdersByUserAndSymbol(userId, symbol) {
  const result = await query(
    `SELECT * FROM orders WHERE user_id = ? AND symbol = ?`,
    [userId, symbol]
  );
  return result || [];
}

/**
 * Cancel an order
 * @param {string} orderId - Order ID to cancel
 * @returns {Promise<Object>} Cancellation result
 */
export async function cancelOrderDb(orderId) {
  const order = await findOrderById(orderId);
  if (!order) return { success: false, message: 'Order not found' };

  if (order.status === OrderStatus.FULLY_FILLED || order.status === OrderStatus.CANCELLED || order.status === OrderStatus.EXPIRED) {
    return { success: false, message: 'Order cannot be cancelled in current state' };
  }

  await updateOrderStatus(orderId, OrderStatus.CANCELLED);
  return { success: true, order };
}

/**
 * Get order status text
 * @param {string} statusCode - Status code
 * @returns {string} Human-readable status text
 */
export function getStatusText(statusCode) {
  const statusMap = {
    [OrderStatus.PENDING]: 'Pending',
    [OrderStatus.NEW]: 'New',
    [OrderStatus.PARTIALLY_FILLED]: 'Partially Filled',
    [OrderStatus.FULLY_FILLED]: 'Fully Filled',
    [OrderStatus.CANCELLED]: 'Cancelled',
    [OrderStatus.REJECTED]: 'Rejected',
    [OrderStatus.EXPIRED]: 'Expired'
  };
  return statusMap[statusCode] || statusCode;
}

/**
 * Check if order can be cancelled
 * @param {string} status - Order status
 * @returns {boolean} Whether order can be cancelled
 */
export function canCancel(status) {
  return ![OrderStatus.FULLY_FILLED, OrderStatus.CANCELLED, OrderStatus.EXPIRED, OrderStatus.REJECTED].includes(status);
}

/**
 * Get fill percentage
 * @param {number} filled - Filled quantity
 * @param {number} original - Original quantity
 * @returns {number} Percentage (0-100)
 */
export function getFillPercentage(filled, original) {
  if (original === 0) return 0;
  return Math.round((filled / original) * 100 * 100) / 100; // 2 decimal places
}

/**
 * Get remaining quantity
 * @param {number} filled - Filled quantity
 * @param {number} original - Original quantity
 * @returns {number} Remaining quantity
 */
export function getRemaining(filled, original) {
  return original - filled;
}

export {
  OrderSide,
  OrderType,
  OrderStatus,
  TimeInForce,
  getStatusText,
  canCancel,
  getFillPercentage,
  getRemaining
};