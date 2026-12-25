import { Router, Request, Response, NextFunction } from "express";
import adminController from "../controllers/v1/admin.controller";
import { protect, restrictTo } from "../middleware/auth.middleware";

const router = Router();

// --- Dashboard Routes ---

// @desc    Get dashboard overview
// @route   GET /api/v1/admin/dashboard/overview
// @access  Admin only
router.get(
  "/dashboard/overview",
  protect,
  restrictTo("admin"),
  adminController.getDashboardOverview
);

// @desc    Get user analytics
// @route   GET /api/v1/admin/users/:userId/analytics
// @access  Admin only
router.get(
  "/users/:userId/analytics",
  protect,
  restrictTo("admin"),
  adminController.getUserAnalytics
);

// @desc    Get system analytics
// @route   GET /api/v1/admin/analytics
// @access  Admin only
router.get(
  "/analytics",
  protect,
  restrictTo("admin"),
  adminController.getSystemAnalytics
);

// @desc    Get withdrawal report
// @route   GET /api/v1/admin/withdrawals
// @access  Admin only
router.get(
  "/withdrawals",
  protect,
  restrictTo("admin"),
  adminController.getWithdrawalReport
);

// @desc    Update system settings
// @route   PATCH /api/v1/admin/settings
// @access  Admin only
router.patch(
  "/settings",
  protect,
  restrictTo("admin"),
  adminController.updateSystemSettings
);

// @desc    Broadcast notification to users
// @route   POST /api/v1/admin/notify
// @access  Admin only
router.post(
  "/notify",
  protect,
  restrictTo("admin"),
  adminController.broadcastNotification
);

// Export router
export default router;