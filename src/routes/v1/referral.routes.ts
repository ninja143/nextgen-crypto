import { Router, Request, Response, NextFunction } from "express";
import referralController from "../controllers/v1/referral.controller";
import { protect } from "../middleware/auth.middleware";

const router = Router();

// --- Referral Creation Routes ---

// @desc    Create referral record for referred user
// @route   POST /api/v1/referrals/create
// @access  Private (referrer creates referral for referee)
router.post(
  "/create",
  protect,
  referralController.createReferral
);

// @desc    Get user's referral information
// @route   GET /api/v1/referrals/info
// @access  Private
router.get(
  "/info",
  protect,
  referralController.getReferralInfo
);

// @desc    Get referral earnings/commission summary
// @route   GET /api/v1/referrals/earnings
// @access  Private
router.get(
  "/earnings",
  protect,
  referralController.getReferralEarnings
);

// @desc    Process trade commission (called after trade execution)
// @route   POST /api/v1/referrals/commission
// @access  Private (or webhook from trade engine)
router.post(
  "/commission",
  protect,
  referralController.processTradeCommission
);

// @desc    Upgrade referrer tier based on activity
// @route   POST /api/v1/referrals/upgrade-tier
// @access  Private
router.post(
  "/upgrade-tier",
  protect,
  referralController.upgradeReferrerTier
);

// Export router
export default router;