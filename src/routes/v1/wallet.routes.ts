import { Router, Request, Response, NextFunction } from "express";
import walletController from "../controllers/v1/wallet.controller";
import { protect } from "../middleware/auth.middleware";

const router = Router();

// --- Deposit & Withdrawal Routes ---

// @desc    Request deposit address
// @route   POST /api/v1/wallets/deposit-address
// @access  Private
router.post(
  "/deposit-address",
  protect,
  walletController.requestDepositAddress
);

// @desc    Process deposit (verify reference code)
// @route   POST /api/v1/wallets/deposit
// @access  Private
router.post(
  "/deposit",
  protect,
  walletController.processDeposit
);

// @desc    Process withdrawal
// @route   POST /api/v1/wallets/withdrawal
// @access  Private
router.post(
  "/withdrawal",
  protect,
  walletController.processWithdrawal
);

// --- Balance Routes ---

// @desc    Get user wallet balance (all coins)
// @route   GET /api/v1/wallets/balance
// @access  Private
router.get(
  "/balance",
  protect,
  walletController.getUserWalletBalance
);

// @desc    Get balance for specific coin
// @route   GET /api/v1/wallets/balance/:coin
// @access  Private
router.get(
  "/balance/:coin",
  protect,
  walletController.getCoinBalance
);

// --- Coin List Route ---

// @desc    Get supported coins
// @route   GET /api/v1/wallets/coins
// @access  Public (or Private with auth)
router.get(
  "/coins",
  protect,
  walletController.getSupportedCoins
);

// Export router
export default router;