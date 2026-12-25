import { query } from '../database.js';

export enum OrderSide {
  BUY = "buy",
  SELL = "sell"
}

export enum OrderType {
  LIMIT = "limit",
  MARKET = "market",
  STOP = "stop",
  STOP_LIMIT = "stop-limit",
  OCO = "oco",
  TRAILING_STOP = "trailing-stop"
}

export enum TimeInForce {
  GTC = "gtc",
  IOC = "ioct",
  FOK = "fok",
  DAY = "day"
}

export enum OrderStatus {
  PENDING = "pending",
  NEW = "new",
  PARTIALLY_FILLED = "partially_filled",
  FULLY_FILLED = "fully_filled",
  CANCELLED = "cancelled",
  REJECTED = "rejected",
  EXPIRED = "expired"
}

export class Order {
  constructor(userId, symbol, side, orderType, price, quantity, timeInForce) {
    this.user = userId;
    this.symbol = symbol;
    this.side = side;
    this.orderType = orderType;
    this.price = price || null;
    this.originalQuantity = quantity;
    this.remainingQuantity = quantity;
    this.filledQuantity = 0;
    this.averagePrice = 0;
    this.timeInForce = timeInForce || TimeInForce.GTC;
    this.status = OrderStatus.PENDING;
    this.postOnly = false;
    this.ocoPartnerOrderId = null;
    this.triggerPrice = null;
  }

  /**
   * Check if order can be cancelled
   * @returns {boolean}
   */
  canCancel() {
    return [
      OrderStatus.PENDING,
      OrderStatus.NEW,
      OrderStatus.PARTIALLY_FILLED
    ].includes(this.status);
  }

  /**
   * Check if order is active
   * @returns {boolean}
   */
  isActive() {
    return [
      OrderStatus.PENDING,
      OrderStatus.NEW,
      OrderStatus.PARTIALLY_FILLED
    ].includes(this.status);
  }

  /**
   * Check if order is fully filled
   * @returns {boolean}
   */
  isFullyFilled() {
    return this.status === OrderStatus.FULLY_FILLED;
  }

  /**
   * Calculate filled percentage
   * @returns {number}
   */
  getFillPercentage() {
    if (this.originalQuantity === 0 || this.originalQuantity === null) {
      return 0;
    }
    return (this.filledQuantity / this.originalQuantity) * 100;
  }

  /**
   * Get status text
   * @returns {string}
   */
  getStatusText() {
    const statusMap = {
      [OrderStatus.PENDING]: "Pending",
      [OrderStatus.NEW]: "New",
      [OrderStatus.PARTIALLY_FILLED]: "Partially Filled",
      [OrderStatus.FULLY_FILLED]: "Fully Filled",
      [OrderStatus.CANCELLED]: "Cancelled",
      [OrderStatus.REJECTED]: "Rejected",
      [OrderStatus.EXPIRED]: "Expired"
    };
    return statusMap[this.status] || "Unknown";
  }

  /**
   * Update order fill state
   * @param {number} quantityFilled - Quantity that was filled
   * @param {number} price - Fill price
   * @returns {this}
   */
  updateFillState(quantityFilled, price) {
    this.filledQuantity = this.filledQuantity + quantityFilled;
    this.remainingQuantity = this.remainingQuantity - quantityFilled;

    // Simple average price calculation
    if (this.averagePrice) {
      this.averagePrice = (this.averagePrice + price) / 2;
    } else {
      this.averagePrice = price;
    }

    // Update status based on fill level
    if (this.filledQuantity === 0) {
      this.status = OrderStatus.NEW;
    } else if (this.filledQuantity >= this.originalQuantity) {
      this.status = OrderStatus.FULLY_FILLED;
    } else if (this.filledQuantity > 0 && this.filledQuantity < this.originalQuantity) {
      this.status = OrderStatus.PARTIALLY_FILLED;
    }

    this.updatedAt = new Date();
    return this;
  }

  /**
   * Get remaining quantity
   * @returns {number}
   */
  getRemaining() {
    return this.remainingQuantity;
  }

  /**
   * Save order to database
   * @param {Pool} pool - PostgreSQL pool instance
   * @returns {Promise<Object>} Created order
   */
  async save(pool) {
    const result = await pool.query(
      `INSERT INTO orders (user_id, symbol, side, order_type, price, original_quantity, remaining_quantity, filled_quantity, average_price, time_in_force, status, post_only, oco_partner_order_id, trigger_price)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING *`,
      [
        this.user,
        this.symbol,
        this.side,
        this.orderType,
        this.price,
        this.originalQuantity,
        this.remainingQuantity,
        this.filledQuantity,
        this.averagePrice,
        this.timeInForce,
        this.status,
        this.postOnly,
        this.ocoPartnerOrderId,
        this.triggerPrice
      ]
    );
    return result.rows[0];
  }

  /**
   * Find orders by user ID
   * @param {Pool} pool - PostgreSQL pool instance
   * @param {number} userId - User ID
   * @returns {Promise<Array>} Array of order documents
   */
  static findByUserId(pool, userId) {
    return query(
      `SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
  }

  /**
   * Find active orders by user ID
   * @param {Pool} pool - PostgreSQL pool instance
   * @param {number} userId - User ID
   * @returns {Promise<Array>} Array of active order documents
   */
  static findActiveByUserId(pool, userId) {
    return query(
      `SELECT * FROM orders WHERE user_id = $1 AND status IN ('PENDING', 'NEW', 'PARTIALLY_FILLED') ORDER BY created_at DESC`,
      [userId]
    );
  }

  /**
   * Find order by ID
   * @param {Pool} pool - PostgreSQL pool instance
   * @param {number} orderId - Order ID
   * @returns {Promise<Object>} Order document
   */
  static findById(pool, orderId) {
    return query(
      `SELECT * FROM orders WHERE id = $1`,
      [orderId]
    );
  }
}

export default Order;
