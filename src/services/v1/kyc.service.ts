import { Request, Response, NextFunction } from "express";
import User from "../../models/user.model";
import config from "config";
import sendError from "../assets/errorController";
import crypto from "crypto";

// KYC level constants
export const KYC_LEVELS = {
  UNVERIFIED: 0,
  BASIC: 1,
  VERIFIED: 2,
  ENHANCED: 3
};

// KYC status constants
export const KYC_STATUS = {
  PENDING: "pending",
  VERIFIED: "verified",
  REJECTED: "rejected"
};

/**
 * Initialize KYC for a user
 * Creates blank KYC record and sends verification request
 */
export const initializeKYC = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?._id;

    if (!userId) {
      res.status(401).json({
        status: "error",
        message: "User not authenticated"
      });
      return;
    }

    let user = await User.findById(userId);

    if (!user) {
      res.status(404).json({
        status: "error",
        message: "User not found"
      });
      return;
    }

    // If KYC already initialized at this level, skip
    if (user.kycLevel >= KYC_LEVELS.BASIC && user.kycStatus === KYC_STATUS.VERIFIED) {
      res.status(200).json({
        status: "success",
        message: "KYC already verified at this level"
      });
      return;
    }

    // Set initial KYC level to BASIC (level 1)
    user.kycLevel = KYC_LEVELS.BASIC;
    user.kycStatus = KYC_STATUS.PENDING;
    // Clear any previous provider data
    user.kycProvider = null;

    await user.save({ validateBeforeSave: false });

    res.status(200).json({
      status: "success",
      data: {
        kycLevel: user.kycLevel,
        kycStatus: user.kycStatus,
        message: "KYC initialization started. Please complete verification."
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Submit KYC data (Sumsub webhook handler or manual submission)
 */
export const submitKYCData = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?._id;

    if (!userId) {
      res.status(401).json({
        status: "error",
        message: "User not authenticated"
      });
      return;
    }

    const { level, documents, metadata } = req.body;

    let user = await User.findById(userId);

    if (!user) {
      res.status(404).json({
        status: "error",
        message: "User not found"
      });
      return;
    }

    // Validate level
    const levelNum = Number(level);
    if (
      ![KYC_LEVELS.BASIC, KYC_LEVELS.VERIFIED, KYC_LEVELS.ENHANCED].includes(
        levelNum
      )
    ) {
      res.status(400).json({
        status: "error",
        message: "Invalid KYC level"
      });
      return;
    }

    // Update KYC data based on level
    user.kycLevel = levelNum;

    switch (levelNum) {
      case KYC_LEVELS.BASIC:
        user.kycStatus = KYC_STATUS.PENDING;
        // Basic KYC: email/phone verification already done
        // Store basic info from Sumsub webhook
        if (documents) {
          user.kycProvider = "sumsub";
          // Store Sumsub-specific data if needed
        }
        break;

      case KYC_LEVELS.VERIFIED:
        user.kycStatus = KYC_STATUS.VERIFIED;
        // Enhanced KYC: ID document verification
        // Mark as verified after Sumsub review
        break;

      case KYC_LEVELS.ENHANCED:
        user.kycStatus = KYC_STATUS.VERIFIED;
        // Level 3: Enhanced verification
        // May require additional documentation
        break;
    }

    // Store metadata (documents, verification IDs, etc.)
    if (metadata) {
      // Store Sumsub response data
      user.kycProvider = "sumsub";
    }

    await user.save({ validateBeforeSave: false });

    res.status(200).json({
      status: "success",
      data: {
        kycLevel: user.kycLevel,
        kycStatus: user.kycStatus,
        message: `KYC level ${levelNum} updated successfully`
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get user KYC status
 */
export const getKYCStatus = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?._id;

    if (!userId) {
      res.status(401).json({
        status: "error",
        message: "User not authenticated"
      });
      return;
    }

    let user = await User.findById(userId).select(
      "kycLevel kycStatus kycProvider createdAt"
    );

    if (!user) {
      res.status(404).json({
        status: "error",
        message: "User not found"
      });
      return;
    }

    res.status(200).json({
      status: "success",
      data: {
        kycLevel: user.kycLevel,
        kycStatus: user.kycStatus,
        kycProvider: user.kycProvider,
        kycSince: user.createdAt
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Check if user can perform action based on KYC level
 */
export const checkKYCAccess = (
  minLevel: number
): (req: Request, res: Response, next: NextFunction) => {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const userId = req.user?._id;

    if (!userId) {
      return res.status(401).json({
        status: "error",
        message: "User not authenticated"
      });
    }

    let user = await User.findById(userId).select("kycLevel");

    if (!user) {
      return res.status(404).json({
        status: "error",
        message: "User not found"
      });
    }

    if (user.kycLevel < minLevel) {
      return res.status(403).json({
        status: "error",
        message: `KYC level ${user.kycLevel} required. Minimum level ${minLevel} required for this action.`
      });
    }

    next();
  };
};

/**
 * Webhook handler for Sumsub KYC integration (from be_core)
 * Expected payload: levelName, reviewStatus, externalUserId, etc.
 */
export const sumsubWebhookHandler = async (
  req: Request,
  res: Response
): Promise<void> => {
  try const { levelName, reviewStatus, externalUserId, type } = req.body;

    if (!levelName || !reviewStatus) {
      res.status(400).json({
        status: "error",
        message: "Missing required webhook fields: levelName, reviewStatus"
      });
      return;
    }

    // Map Sumsub levels to our KYC levels
    const levelMap: Record<string, number> = {
      "minimal": KYC_LEVELS.BASIC,
      "basic": KYC_LEVELS.BASIC,
      "enhanced": KYC_LEVELS.VERIFIED,
      "full": KYC_LEVELS.ENHANCED
    };

    const kycLevel = levelMap[levelName] || KYC_LEVELS.BASIC;

    // Find user by external ID (Sumsub ID)
    let user = await User.findOne({ "externalIds.sumsub": externalUserId });

    if (!user) {
      // Try by email if not found by Sumsub ID
      // This would require Sumsub to provide email in the webhook
      res.status(404).json({
        status: "error",
        message: "User not found. Cannot associate webhook with account."
      });
      return;
    }

    // Update KYC based on review status
    switch (reviewStatus) {
      case "approved":
        user.kycLevel = kycLevel;
        user.kycStatus = KYC_STATUS.VERIFIED;
        user.kycProvider = "sumsub";
        // Optionally credit bonus for KYC completion
        break;

      case "rejected":
        user.kycLevel = kycLevel;
        user.kycStatus = KYC_STATUS.REJECTED;
        user.kycProvider = "sumsub";
        // Optionally send rejection notification
        break;

      case "pending":
      case "under_review":
        user.kycLevel = kycLevel;
        user.kycStatus = KYC_STATUS.PENDING;
        user.kycProvider = "sumsub";
        break;

      default:
        // Unknown status, keep current state
        break;
    }

    await user.save({ validateBeforeSave: false });

    res.status(200).json({
      status: "success",
      data: {
        kycLevel: user.kycLevel,
        kycStatus: user.kycStatus,
        message: `KYC ${reviewStatus} - level ${kycLevel}`
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get KYC-eligible users for admin review
 */
export const getKYCReviewQueue = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;

    const users = await User.find({ kycLevel: { $gt: 0 } })
      .select(
        "accountName email kycLevel kycStatus kycProvider createdAt"
      )
      .sort({ kycLevel: 1, createdAt: 1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const total = await User.countDocuments({ kycLevel: { $gt: 0 } });

    res.status(200).json({
      status: "success",
      data: {
        users,
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        totalUsers: total
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

export default {
  initializeKYC,
  submitKYCData,
  getKYCStatus,
  checkKYCAccess,
  sumsubWebhookHandler,
  getKYCReviewQueue
};