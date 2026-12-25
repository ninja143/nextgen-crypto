import { Router, Request, Response, NextFunction } from "express";
import kycController from "../controllers/v1/kyc.controller";
import { protect, checkKYCAccess } from "../middleware/auth.middleware";

const router = Router();

// --- Public Routes ---

// @desc    Initialize KYC for user
// @route   POST /api/v1/kyc/initialize
// @access  Private (user initiates KYC)
router.post(
  "/initialize",
  protect,
  kycController.initializeKYC
);

// @desc    Get user KYC status
// @route   GET /api/v1/kyc/status
// @access  Private
router.get(
  "/status",
  protect,
  kycController.getKYCStatus
);

// @desc    Submit KYC data (Sumsub or manual)
// @route   POST /api/v1/kyc/submit
// @access  Private
router.post(
  "/submit",
  protect,
  kycController.submitKYCData
);

// @desc    Sumsub webhook handler (from be_core)
// @route   POST /api/v1/kyc/sumsub-webhook
// @access  Public (Sumsub sends this directly)
router.post(
  "/sumsub-webhook",
  kycController.sumsubWebhookHandler
);

// --- Protected Routes with KYC Checks ---

// @desc    Check KYC access for action
// @route   GET /api/v1/kyc/check-access?level=2
// @access  Private
router.get(
  "/check-access",
  protect,
  checkKYCAccess // middleware that takes 'level' query param
);

// --- Admin Routes ---

// @desc    Get KYC review queue
// @route   GET /api/v1/kyc/review-queue
// @access  Admin only
router.get(
  "/review-queue",
  protect,
  restrictTo("admin"),
  kycController.getKYCReviewQueue
);

// Export router
export default router;