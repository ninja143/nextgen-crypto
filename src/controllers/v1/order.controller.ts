import { Request, Response, NextFunction } from "express";
import orderService from "../services/v1/order.service";
import Order from "../../models/order.model";
import sendError from "../assets/errorController";

const orderServices = orderService as any;

// @desc    Place a new order
// @route   POST /api/v1/orders/place
// @access  Private
export const placeOrder = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await orderServices.placeOrder(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Get all orders for user
// @route   GET /api/v1/orders
// @access  Private
export const getUserOrders = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await orderServices.getUserOrders(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Get a specific order
// @route   GET /api/v1/orders/:orderId
// @access  Private
export const getOrder = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await orderServices.getOrder(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Cancel an order
// @route   DELETE /api/v1/orders/:orderId
// @access  Private
export const cancelOrder = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await orderServices.cancelOrder(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Get order book
// @route   GET /api/v1/orders/book
// @access  Private
export const getOrderBookApi = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await orderServices.getOrderBookApi(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Get recent trades
// @route   GET /api/v1/orders/trades
// @access  Private
export const getRecentTrades = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await orderServices.getRecentTrades(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// Export all functions as default
export default {
  placeOrder,
  getUserOrders,
  getOrder,
  cancelOrder,
  getOrderBookApi,
  getRecentTrades
};