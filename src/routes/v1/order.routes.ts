import { Router, Request, Response, NextFunction } from "express";
import orderController from "../controllers/v1/order.controller";
import { protect } from "../middleware/auth.middleware";

const router = Router();

// --- Order Placement Routes ---

// @desc    Place a new order
// @route   POST /api/v1/orders/place
// @access  Private
router.post(
  "/place",
  protect,
  orderController.placeOrder
);

// @desc    Get all orders for user
// @route   GET /api/v1/orders
// @access  Private
router.get(
  "/",
  protect,
  orderController.getUserOrders
);

// @desc    Get a specific order
// @route   GET /api/v1/orders/:orderId
// @access  Private
router.get(
  "/:orderId",
  protect,
  orderController.getOrder
);

// @desc    Cancel an order
// @route   DELETE /api/v1/orders/:orderId
// @access  Private
router.delete(
  "/:orderId",
  protect,
  orderController.cancelOrder
);

// @desc    Get order book
// @route   GET /api/v1/orders/book
// @access  Public (or Private with auth)
router.get(
  "/book",
  protect,
  orderController.getOrderBookApi
);

// @desc    Get recent trades
// @route   GET /api/v1/orders/trades
// @access  Public (or Private with auth)
router.get(
  "/trades",
  protect,
  orderController.getRecentTrades
);

// Export router
export default router;