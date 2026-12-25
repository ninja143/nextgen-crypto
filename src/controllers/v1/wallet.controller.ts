import { Request, Response, NextFunction } from "express";
import walletService from "../services/v1/wallet.service";
import User from "../../models/user.model";
import sendError from "../assets/errorController";

const walletServices = walletService as any;

// @desc    Request deposit address
// @route   POST /api/v1/wallets/deposit-address
// @access  Private
export const requestDepositAddress = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { coin, network } = req.query;

    const walletAddressInfo = await walletServices.requestDepositAddress(
      req,
      res
    );
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Process deposit (verify reference code)
// @route   POST /api/v1/wallets/deposit
// @access  Private
export const processDeposit = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await walletServices.processDeposit(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Process withdrawal
// @route   POST /api/v1/wallets/withdrawal
// @access  Private
export const processWithdrawal = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await walletServices.processWithdrawal(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Get user wallet balance (all coins)
// @route   GET /api/v1/wallets/balance
// @access  Private
export const getUserWalletBalance = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await walletServices.getUserWalletBalance(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Get balance for specific coin
// @route   GET /api/v1/wallets/balance/:coin
// @access  Private
export const getCoinBalance = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await walletServices.getCoinBalance(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Get supported coins list
// @route   GET /api/v1/wallets/coins
// @access  Private
export const getSupportedCoins = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await walletServices.getSupportedCoins(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// Export all functions as default
export default {
  requestDepositAddress,
  processDeposit,
  processWithdrawal,
  getUserWalletBalance,
  getCoinBalance,
  getSupportedCoins
};