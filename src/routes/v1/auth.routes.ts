import { Router, Request, Response, NextFunction } from "express";
import authController from "../controllers/v1/auth.controller";
import { protect, restrictTo, check2FARequired, restrictToTier, restrictToKYCLevel } from "../middleware/auth.middleware";

const router = Router();

// --- Public Routes (no authentication required) ---

// @desc    Register a new user
// @route   POST /api/v1/auth/register
// @access  Public
router.post("/register", authController.registerUser);

// @desc    Login user
// @route   POST /api/v1/auth/login
// @access  Public
router.post("/login", authController.loginUser);

// @desc    Setup 2FA (generate QR code)
// @route   POST /api/v1/auth/setup-2fa
// @access  Private (requires login first, but we'll make public for initial setup)
router.post("/setup-2fa", authController.setup2FA);

// @desc    Enable 2FA after setup
// @route   POST /api/v1/auth/enable-2fa
// @access  Private
router.post("/enable-2fa", protect, authController.enable2FA);

// @desc    Disable 2FA
// @route   POST /api/v1/auth/disable-2fa
// @access  Private (requires 2FA code)
router.post("/disable-2fa", protect, authController.disable2FA);

// @desc    Forgot password
// @route   POST /api/v1/auth/forgot-password
// @access  Public
router.post("/forgot-password", authController.forgotPassword);

// @desc    Reset password with token
// @route   POST /api/v1/auth/reset-password
// @access  Public (requires reset token)
router.post("/reset-password", authController.resetPassword);

// --- Protected Routes (require authentication) ---

// @desc    Get current user profile
// @route   GET /api/v1/auth/profile
// @access  Private
router.get("/profile", protect, authController.getProfile);

// @desc    Update user profile
// @route   PATCH /api/v1/auth/profile
// @access  Private
router.patch("/profile", protect, authController.updateProfile);

// @desc    Verify current password (for sensitive operations)
// @route   POST /api/v1/auth/verify-password
// @access  Private
router.post("/verify-password", protect, authController.verifyCurrentPassword);

// @desc    Refresh authentication token
// @route   POST /api/v1/auth/refresh-token
// @access  Private
router.post("/refresh-token", protect, authController.refreshToken);

// --- 2FA Management Routes ---

// @desc    Resend 2FA setup QR code
// @route   POST /api/v1/auth/reset-2fa
// @access  Private (requires current 2FA code)
router.post("/reset-2fa", protect, authController.setup2FA);

// --- API Key Routes ---

// @desc    Generate API key
// @route   POST /api/v1/auth/api-key
// @access  Private (requires 2FA)
router.post(
  "/api-key",
  protect,
  check2FARequired,
  authController.generateApiKey // Will be added to controller
);

// Export router
export default router;