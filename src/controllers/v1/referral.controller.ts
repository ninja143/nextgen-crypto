import { Request, Response, NextFunction } from "express";
import referralService from "../services/v1/referral.service";
import sendError from "../assets/errorController";

const referralServices = referralService as any;

// @desc    Create referral record for referred user
// @route   POST /api/v1/referrals/create
// @access  Private
export const createReferral = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await referralServices.createReferral(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Get user's referral information
// @route   GET /api/v1/referrals/info
// @access  Private
export const getReferralInfo = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await referralServices.getReferralInfo(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Get referral earnings/commission summary
// @route   GET /api/v1/referrals/earnings
// @access  Private
export const getReferralEarnings = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await referralServices.getReferralEarnings(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Process trade commission (called after trade execution)
// @route   POST /api/v1/referrals/commission
// @access  Private (or webhook from trade engine)
export const processTradeCommission = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await referralServices.processTradeCommission(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// @desc    Upgrade referrer tier based on activity
// @route   POST /api/v1/referrals/upgrade-tier
// @access  Private
export const upgradeReferrerTier = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await referralServices.upgradeReferrerTier(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// Export all functions as default
export default {
  createReferral,
  getReferralInfo,
  getReferralEarnings,
  processTradeCommission,
  upgradeReferrerTier
};