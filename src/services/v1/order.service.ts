import { Request, Response, NextFunction } from "express";
import Order, { IOrderDocument, OrderSide, OrderType, OrderStatus, TimeInForce } from "../../models/order.model";
import User from "../../models/user.model";
import Wallet from "../../models/wallet.model";
import sendError from "../assets/errorController";
import crypto from "crypto";
import Decimal from "decimal.js";

// Mock price data - in production would get from Binance API or WebSocket
const MOCK_PRICES: Record<string, { bid: number; ask: number }> = {
  "BTC/USDT": { bid: 45000, ask: 45100 },
  "ETH/USDT": { bid: 3000, ask: 3010 },
  "BNB/USDT": { bid: 300, ask: 305 },
  "SOL/USDT": { bid: 100, ask: 105 },
  "ADA/USDT": { bid: 0.5, ask: 0.55 },
  "MATIC/USDT": { bid: 1.2, ask: 1.25 }
};

// Mock order book - in production would be real-time from WebSocket
const MOCK_ORDER_BOOK: Record<string, { bids: Array<[price, quantity]>; asks: Array<[price, quantity]> }> = {
  "BTC/USDT": {
    bids: [[44900, 1.5], [44800, 2.0], [44700, 3.0]],
    asks: [[45100, 1.0], [45200, 2.5], [45300, 1.8]]
  },
  "ETH/USDT": {
    bids: [[2990, 10.0], [2980, 15.0], [2970, 20.0]],
    asks: [[3010, 12.0], [3020, 18.0], [3030, 15.0]]
  }
};

// Mock trade history
const MOCK_TRADES: Array<{
  id: string;
  price: number;
  quantity: number;
  side: OrderSide;
  orderId: string;
  timestamp: Date;
}> = [];

/**
 * Get current price for a symbol
 */
const getCurrentPrice = (symbol: string): { bid: number; ask: number } => {
  // Try mock price first, then fall back to default
  if (MOCK_PRICES[symbol]) {
    return MOCK_PRICES[symbol];
  }
  // Default prices for unknown symbols
  return { bid: 100, ask: 101 };
};

/**
 * Get order book for a symbol
 */
const getOrderBook = (symbol: string): { bids: Array<[number, number]>; asks: Array<[number, number]> } => {
  if (MOCK_ORDER_BOOK[symbol]) {
    return MOCK_ORDER_BOOK[symbol];
  }
  // Default order book
  return {
    bids: [[99, 1.5], [98, 2.0], [97, 3.0]],
    asks: [[101, 1.0], [102, 2.5], [103, 1.8]]
  };
};

/**
 * Place a new order
 */
export const placeOrder = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const {
      symbol,
      side,
      orderType,
      price,
      quantity,
      timeInForce
    } = req.body;

    // Validate required fields
    if (!symbol || !side || !orderType || !quantity) {
      res.status(400).json({
        status: "error",
        message: "Symbol, side, order type, and quantity are required"
      });
      return;
    }

    // Validate side
    const validSides: OrderSide[] = [OrderSide.BUY, OrderSide.SELL];
    if (!validSides.includes(side as OrderSide)) {
      res.status(400).json({
        status: "error",
        message: "Invalid side. Must be buy or sell"
      });
      return;
    }

    // Validate order type
    const validTypes: OrderType[] = [
      OrderType.LIMIT,
      OrderType.MARKET,
      OrderType.STOP,
      OrderType.STOP_LIMIT,
      OrderType.OCO,
      OrderType.TRAILING_STOP
    ];
    if (!validTypes.includes(orderType as OrderType)) {
      res.status(400).json({
        status: "error",
        message: "Invalid order type"
      });
      return;
    }

    // Validate quantity is positive
    const qty = Decimal(quantity);
    if (qty.lte(0)) {
      res.status(400).json({
        status: "error",
        message: "Quantity must be greater than zero"
      });
      return;
    }

    // Get user
    const user = await User.findById(req.user?._id);
    if (!user) {
      res.status(404).json({
        status: "error",
        message: "User not found"
      });
      return;
    }

    // Get wallet to check balance
    const wallet = await Wallet.findOne({ user: user._id });
    if (!wallet) {
      res.status(404).json({
        status: "error",
        message: "Wallet not found. Create wallet first."
      });
      return;
    }

    // Get current price and order book
    const priceData = getCurrentPrice(symbol);
    const orderBook = getOrderBook(symbol);

    // Validate price for limit orders
    let validatedPrice: Decimal | null = null;
    if (orderType === OrderType.LIMIT || orderType === OrderType.STOP_LIMIT) {
      if (!price) {
        res.status(400).json({
          status: "error",
          message: "Price is required for limit and stop-limit orders"
        });
        return;
      }
      validatedPrice = Decimal(price);
      if (validatedPrice.lte(0)) {
        res.status(400).json({
          status: "error",
          message: "Price must be greater than zero"
        });
        return;
      }
    }

    // For market orders, use mid-price
    const effectivePrice = validatedPrice || new Decimal((priceData.bid + priceData.ask) / 2);

    // For buy orders, check if we have enough quote currency (e.g., USDT for BTC/USDT)
    // For sell orders, check if we have enough base currency (e.g., BTC for BTC/USDT)
    let canPlaceOrder = true;
    let errorMessage = "";

    if (side === OrderSide.BUY) {
      // Check if user has enough quote currency (USDT-like)
      const quoteCurrency = symbol.split("/")[1] || "USDT";
      const availableQuote = wallet.getBalance(quoteCurrency) || new Decimal(0);
      const estimatedCost = effectivePrice.times(qty);

      if (availableQuote.lt(estimatedCost)) {
        canPlaceOrder = false;
        errorMessage = `Insufficient ${quoteCurrency} balance. Available: ${availableQuote.toNumber()}, Required: ${estimatedCost.toNumber()}`;
      }
    } else if (side === OrderSide.SELL) {
      // Check if user has enough base currency
      const baseCurrency = symbol.split("/")[0] || "BTC";
      const availableBase = wallet.getBalance(baseCurrency) || new Decimal(0);

      if (availableBase.lt(qty)) {
        canPlaceOrder = false;
        errorMessage = `Insufficient ${baseCurrency} balance. Available: ${availableBase.toNumber()}, Required: ${qty.toNumber()}`;
      }
    }

    if (!canPlaceOrder) {
      res.status(400).json({
        status: "error",
        message: errorMessage
      });
      return;
    }

    // Create the order
    const order: IOrderDocument = new Order({
      user: user._id,
      symbol: symbol,
      side: side,
      orderType: orderType,
      price: validatedPrice || null,
      originalQuantity: qty,
      remainingQuantity: qty,
      timeInForce: timeInForce || TimeInForce.GTC,
      status: OrderStatus.NEW
    });

    // Save order to database
    await order.save();

    // For LIMIT orders: attempt to match against order book
    // For MARKET orders: immediate execution
    if (orderType === OrderType.LIMIT) {
      await matchLimitOrder(order, orderBook, priceData);
    } else if (orderType === OrderType.MARKET) {
      await executeMarketOrder(order, qty, effectivePrice, priceData);
    }

    // Return order response
    res.status(201).json({
      status: "success",
      data: {
        order: {
          id: order._id,
          symbol: order.symbol,
          side: order.side,
          orderType: order.orderType,
          price: order.price?.toString() || "Market",
          quantity: order.originalQuantity.toString(),
          remaining: order.remainingQuantity.toString(),
          filled: order.filledQuantity.toString(),
          averagePrice: order.averagePrice?.toString() || null,
          status: order.status,
          timeInForce: order.timeInForce,
          createdAt: order.createdAt
        }
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Match a limit order against the order book
 */
const matchLimitOrder = async (
  order: IOrderDocument,
  orderBook: { bids: Array<[number, number]>; asks: Array<[number, number]> },
  priceData: { bid: number; ask: number }
): Promise<void> => {
  const { symbol } = order;
  const { side } = order;
  const { originalQuantity, price: limitPrice } = order;

  let remaining = originalQuantity;

  if (side === OrderSide.BUY) {
    // Buy order: match against asks (sell orders)
    const asks = orderBook.asks;

    for (let i = 0; i < asks.length; i++) {
      const [askPrice, askQuantity] = asks[i];

      // Stop if price is worse than our limit
      if (limitPrice && askPrice > Number(limitPrice)) {
        break;
      }

      // How much we can take from this ask level
      const takeQty = Decimal(Math.min(remaining.toNumber(), askQuantity));

      if (takeQty.gt(0)) {
        // Create a trade record
        const tradeId = crypto.randomBytes(4).toString("hex");
        MOCK_TRADES.push({
          id: tradeId,
          price: askPrice,
          quantity: takeQty.toString(),
          side: OrderSide.SELL, // Counterparty side
          orderId: order._id.toString(),
          timestamp: new Date()
        });

        // Reduce remaining and the ask quantity
        remaining = Decimal(remaining.minus(takeQty));

        // Update order fill state
        order.filledQuantity = order.filledQuantity.plus(takeQty);
        order.remainingQuantity = remaining;
        order.averagePrice = order.averagePrice
          ? order.averagePrice.plus(Decimal(askPrice)).dividedBy(
              Math.max(1, order.filledQuantity.toNumber() / originalQuantity.toNumber())
            )
          : Decimal(askPrice);

        // Update status
        if (remaining.isZero() || Decimal(takeQty).isEqualTo(Decimal(askQuantity))) {
          order.status = OrderStatus.FULLY_FILLED;
        } else {
          order.status = OrderStatus.PARTIALLY_FILLED;
        }

        order.updatedAt = new Date();
      }
    }
  } else if (side === OrderSide.SELL) {
    // Sell order: match against bids (buy orders)
    const bids = orderBook.bids;

    for (let i = 0; i < bids.length; i++) {
      const [bidPrice, bidQuantity] = bids[i];

      // Stop if price is worse than our limit
      if (limitPrice && bidPrice < Number(limitPrice)) {
        break;
      }

      // How much we can take from this bid level
      const takeQty = Decimal(Math.min(remaining.toNumber(), bidQuantity));

      if (takeQty.gt(0)) {
        // Create a trade record
        const tradeId = crypto.randomBytes(4).toString("hex");
        MOCK_TRADES.push({
          id: tradeId,
          price: bidPrice,
          quantity: takeQty.toString(),
          side: OrderSide.BUY, // Counterparty side
          orderId: order._id.toString(),
          timestamp: new Date()
        });

        // Reduce remaining and the bid quantity
        remaining = Decimal(remaining.minus(takeQty));

        // Update order fill state
        order.filledQuantity = order.filledQuantity.plus(takeQty);
        order.remainingQuantity = remaining;
        order.averagePrice = order.averagePrice
          ? order.averagePrice.plus(Decimal(bidPrice)).dividedBy(
              Math.max(1, order.filledQuantity.toNumber() / originalQuantity.toNumber())
            )
          : Decimal(bidPrice);

        // Update status
        if (remaining.isZero() || Decimal(takeQty).isEqualTo(Decimal(bidQuantity))) {
          order.status = OrderStatus.FULLY_FILLED;
        } else {
          order.status = OrderStatus.PARTIALLY_FILLED;
        }

        order.updatedAt = new Date();
      }
    }
  }

  // Save the updated order
  await order.save();
};

/**
 * Execute a market order immediately
 */
const executeMarketOrder = async (
  order: IOrderDocument,
  quantity: Decimal,
  price: Decimal,
  priceData: { bid: number; ask: number }
): Promise<void> => {
  const { symbol, side } = order;

  let filledQty = Decimal(0);
  let totalValue = Decimal(0);

  if (side === OrderSide.BUY) {
    // Buy at ask price
    const executePrice = new Decimal(priceData.ask);
    filledQty = quantity;
    totalValue = executePrice.times(quantity);

    // Create trade record
    const tradeId = crypto.randomBytes(4).toString("hex");
    MOCK_TRADES.push({
      id: tradeId,
      price: priceData.ask,
      quantity: quantity.toString(),
      side: OrderSide.SELL,
      orderId: order._id.toString(),
      timestamp: new Date()
    });
  } else if (side === OrderSide.SELL) {
    // Sell at bid price
    const executePrice = new Decimal(priceData.bid);
    filledQty = quantity;
    totalValue = executePrice.times(quantity);

    // Create trade record
    const tradeId = crypto.randomBytes(4).toString("hex");
    MOCK_TRADES.push({
      id: tradeId,
      price: priceData.bid,
      quantity: quantity.toString(),
      side: OrderSide.BUY,
      orderId: order._id.toString(),
      timestamp: new Date()
    });
  }

  // Update order fill state
  order.filledQuantity = filledQty;
  order.remainingQuantity = Decimal(0);
  order.averagePrice = price;
  order.status = OrderStatus.FULLY_FILLED;
  order.updatedAt = new Date();

  await order.save();
};

/**
 * Get all orders for a user
 */
export const getUserOrders = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { symbol, status, side } = req.query;

    // Build query
    const query: any = { user: req.user?._id };

    if (symbol) {
      query.symbol = symbol;
    }
    if (status) {
      query.status = status;
    }
    if (side) {
      query.side = side;
    }

    const orders = await Order.find(query)
      .sort({ createdAt: -1 })
      .limit(50);

    res.status(200).json({
      status: "success",
      data: {
        orders,
        total: orders.length
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get a specific order
 */
export const getOrder = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const order = await Order.findById(req.params.orderId);

    if (!order) {
      res.status(404).json({
        status: "error",
        message: "Order not found"
      });
      return;
    }

    // Check ownership
    if (order.user.toString() !== req.user?._id.toString()) {
      res.status(403).json({
        status: "error",
        message: "Not authorized to view this order"
      });
      return;
    }

    res.status(200).json({
      status: "success",
      data: {
        order
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Cancel an order
 */
export const cancelOrder = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const order = await Order.findById(req.params.orderId);

    if (!order) {
      res.status(404).json({
        status: "error",
        message: "Order not found"
      });
      return;
    }

    // Check ownership
    if (order.user.toString() !== req.user?._id.toString()) {
      res.status(403).json({
        status: "error",
        message: "Not authorized to cancel this order"
      });
      return;
    }

    // Check if order can be cancelled
    if (!order.canCancel()) {
      res.status(400).json({
        status: "error",
        message: `Cannot cancel order with status: ${order.getStatusText()}`
      });
      return;
    }

    // Update status to cancelled
    order.status = OrderStatus.CANCELLED;
    order.updatedAt = new Date();

    await order.save();

    res.status(200).json({
      status: "success",
      data: {
        order: {
          id: order._id,
          symbol: order.symbol,
          side: order.side,
          orderType: order.orderType,
          price: order.price?.toString(),
          quantity: order.originalQuantity.toString(),
          remaining: order.remainingQuantity.toString(),
          filled: order.filledQuantity.toString(),
          status: order.status,
          message: "Order cancelled successfully"
        }
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get order book for a symbol
 */
export const getOrderBookApi = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { symbol } = req.query;
    const orderBook = getOrderBook(symbol || "BTC/USDT");

    res.status(200).json({
      status: "success",
      data: {
        symbol: symbol || "BTC/USDT",
        bids: orderBook.bids.map(([price, qty]) => ({
          price: price,
          quantity: qty
        })),
        asks: orderBook.asks.map(([price, qty]) => ({
          price: price,
          quantity: qty
        }))
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get recent trades for a symbol
 */
export const getRecentTrades = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { symbol } = req.query;

    // In production, would filter by symbol from database
    const recentTrades = MOCK_TRADES
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
      .slice(0, 20);

    res.status(200).json({
      status: "success",
      data: {
        trades: recentTrades,
        count: recentTrades.length
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

export default {
  placeOrder,
  getUserOrders,
  getOrder,
  cancelOrder,
  getOrderBookApi,
  getRecentTrades
};