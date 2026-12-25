import { Router, Request, Response, NextFunction } from "express";
import authController from "../controllers/v1/auth.controller";
import {
  protect,
  restrictTo,
  restrictToTier,
  restrictToKYCLevel,
  sessionTimeout
} from "../middleware/auth.middleware";

const router = Router();

// --- Public Routes ---

// @desc    Get user referral code
// @route   GET /api/v1/users/referral-code
// @access  Private
router.get(
  "/referral-code",
  protect,
  authController.getProfile // Reuse getProfile to get referral code
);

// @desc    Get user balance
// @route   GET /api/v1/users/balance
// @access  Private
router.get(
  "/balance",
  protect,
  authController.getProfile // Will be extended later
);

// --- Protected Routes ---

// @desc    Get user profile (already covered)
// @route   GET /api/v1/users/profile
// @access  Private

// @desc    Update user tier (admin only or via referral)
// @route   PATCH /api/v1/users/tier
// @access  Private (or admin)

// @desc    Check KYC status
// @route   GET /api/v1/users/kyc-status
// @access  Private
router.get(
  "/kyc-status",
  protect,
  authController.getProfile // Will be extended
);

// Export router
export default router;