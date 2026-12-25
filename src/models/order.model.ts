import { Document, model, Schema, Types } from "mongoose";

// Order side enumeration
export enum OrderSide {
  BUY = "buy",
  SELL = "sell"
}

// Order type enumeration
export enum OrderType {
  LIMIT = "limit",
  MARKET = "market",
  STOP = "stop",
  STOP_LIMIT = "stop-limit",
  OCO = "oco", // One-Cancels-Other
  TRAILING_STOP = "trailing-stop"
}

// Time in force enumeration
export enum TimeInForce {
  GTC = "gtc",   // Good-Til-Cancelled
  IOC = "ioct",  // Immediate-Or-Cancel
  FOK = "fok",   // Fill-Or-Kill
  DAY = "day"    // Good-For-Day
}

export interface IOrderDocument extends Document {
  // User who placed the order
  user: Types.ObjectId;

  // Trading pair symbol (e.g., "BTC/USDT", "ETH/BTC")
  symbol: string;

  // Order side
  side: OrderSide;

  // Order type
  orderType: OrderType;

  // Price (for limit orders; null for market)
  price: Types.Decimal128 | null;

  // Original order quantity
  originalQuantity: Types.Decimal128;

  // Remaining quantity to fill
  remainingQuantity: Types.Decimal128;

  // Already filled quantity
  filledQuantity: Types.Decimal128;

  // Executed average price
  averagePrice: Types.Decimal128 | null;

  // Time in force
  timeInForce: TimeInForce;

  // Order status
  status: OrderStatus;

  // Creation timestamp
  createdAt: Date;

  // Last update timestamp
  updatedAt: Date;

  // Optional: post-only flag
  postOnly?: boolean;

  // Optional: OCO partner order ID
  ocoPartnerOrderId?: Types.ObjectId;

  // Optional: trigger price for stop orders
  triggerPrice?: Types.Decimal128;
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

// Order model schema
const orderSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Order must belong to a user."]
    },

    // Trading pair (e.g., "BTC/USDT", "ETH/BNB")
    symbol: {
      type: String,
      required: [true, "Symbol is required."],
      trim: true
    },

    // Order side
    side: {
      type: String,
      enum: {
        values: [OrderSide.BUY, OrderSide.SELL],
        message: "Side must be buy or sell"
      },
      required: true
    },

    // Order type
    orderType: {
      type: String,
      enum: {
        values: [
          OrderType.LIMIT,
          OrderType.MARKET,
          OrderType.STOP,
          OrderType.STOP_LIMIT,
          OrderType.OCO,
          OrderType.TRAILING_STOP
        ],
        message: "Invalid order type"
      },
      required: true
    },

    // Price (for limit orders; null for market orders)
    price: {
      type: Schema.Types.Decimal128,
      validate: {
        validator: (val: Types.Decimal128 | null) => {
          // For market orders, price should be null
          if (this.orderType === OrderType.MARKET && val !== null) {
            return false;
          }
          // For limit orders, price must be positive
          if (this.orderType === OrderType.LIMIT && (!val || val <= 0)) {
            return false;
          }
          return true;
        },
        message: "Price validation failed"
      },
      default: null
    },

    // Original quantity
    originalQuantity: {
      type: Schema.Types.Decimal128,
      required: [true, "Quantity is required."],
      validate: {
        validator: (val: Types.Decimal128) => val > 0,
        message: "Quantity must be greater than zero"
      }
    },

    // Remaining quantity (decreases as order fills)
    remainingQuantity: {
      type: Schema.Types.Decimal128,
      required: true,
      default: function () {
        return this.originalQuantity;
      }
    },

    // Already filled quantity
    filledQuantity: {
      type: Schema.Types.Decimal128,
      default: 0
    },

    // Average fill price
    averagePrice: {
      type: Schema.Types.Decimal128
    },

    // Time in force
    timeInForce: {
      type: String,
      enum: {
        values: [
          TimeInForce.GTC,
          TimeInForce.IOC,
          TimeInForce.FOK,
          TimeInForce.DAY
        ],
        message: "Invalid time in force"
      },
      required: true
    },

    // Order status
    status: {
      type: String,
      enum: {
        values: [
          OrderStatus.PENDING,
          OrderStatus.NEW,
          OrderStatus.PARTIALLY_FILLED,
          OrderStatus.FULLY_FILLED,
          OrderStatus.CANCELLED,
          OrderStatus.REJECTED,
          OrderStatus.EXPIRED
        ],
        message: "Invalid order status"
      },
      default: OrderStatus.PENDING
    },

    // Post-only flag (for limit orders to ensure they add liquidity)
    postOnly: {
      type: Boolean,
      default: false
    },

    // OCO partner order
    ocoPartnerOrderId: {
      type: Schema.Types.ObjectId,
      ref: "Order"
    },

    // Trigger price for stop orders
    triggerPrice: {
      type: Schema.Types.Decimal128
    }
  },
  {
    timestamps: true
  }
);

// Index for frequent queries
orderSchema.index({ user: 1, symbol: 1, status: 1 });
orderSchema.index({ createdAt: -1 });

// Method to check if order can be cancelled
orderSchema.methods.canCancel = function (): boolean {
  return (
    [OrderStatus.PENDING, OrderStatus.NEW, OrderStatus.PARTIALLY_FILLED].includes(
      this.status
    )
  );
};

// Method to check if order is active (not filled, cancelled, or rejected)
orderSchema.methods.isActive = function (): boolean {
  return (
    [OrderStatus.PENDING, OrderStatus.NEW, OrderStatus.PARTIALLY_FILLED].includes(
      this.status
    )
  );
};

// Method to check if order is fully filled
orderSchema.methods.isFullyFilled = function (): boolean {
  return this.status === OrderStatus.FULLY_FILLED;
};

// Method to check if order is pending cancellation
orderSchema.methods.isPendingCancellation = function (): boolean {
  return this.status === OrderStatus.PENDING;
};

// Method to calculate filled percentage
orderSchema.methods.getFillPercentage = function (): number {
  if (this.originalQuantity.isZero() || this.originalQuantity.isNull()) {
    return 0;
  }
  return (this.filledQuantity.dividedBy(this.originalQuantity).times(100)).toNumber();
};

// Method to get order status text
orderSchema.methods.getStatusText = function (): string {
  const statusMap: Record<OrderStatus, string> = {
    [OrderStatus.PENDING]: "Pending",
    [OrderStatus.NEW]: "New",
    [OrderStatus.PARTIALLY_FILLED]: "Partially Filled",
    [OrderStatus.FULLY_FILLED]: "Fully Filled",
    [OrderStatus.CANCELLED]: "Cancelled",
    [OrderStatus.REJECTED]: "Rejected",
    [OrderStatus.EXPIRED]: "Expired"
  };
  return statusMap[this.status] || "Unknown";
};

// Method to calculate remaining quantity
orderSchema.methods.getRemaining = function (): Types.Decimal128 {
  return this.remainingQuantity;
};

// Method to update order fill state
orderSchema.methods.updateFillState = function (
  quantityFilled: Types.Decimal128,
  price: Types.Decimal128
): this {
  this.filledQuantity = this.filledQuantity.plus(quantityFilled);
  this.remainingQuantity = this.remainingQuantity.minus(quantityFilled);
  this.averagePrice = this.averagePrice
    ? this.averagePrice.plus(price).dividedBy(2) // Simple average
    : price;

  // Update status based on fill level
  if (this.filledQuantity.isZero()) {
    this.status = OrderStatus.NEW;
  } else if (this.filledQuantity.isEqualTo(this.originalQuantity)) {
    this.status = OrderStatus.FULLY_FILLED;
  } else if (this.filledQuantity.isGreaterThan(0) && this.filledQuantity.isLessThan(this.originalQuantity)) {
    this.status = OrderStatus.PARTIALLY_FILLED;
  }

  this.updatedAt = new Date();
  return this;
};

// Create and export the Order model
const Order = model<IOrderDocument>("Order", orderSchema);

export default Order;
export {
  OrderSide,
  OrderType,
  TimeInForce,
  OrderStatus
};