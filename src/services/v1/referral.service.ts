import { Request, Response, NextFunction } from "express";
import Referral from "../../models/referral.model";
import User from "../../models/user.model";
import sendError from "../assets/errorController";
import crypto from "crypto";
import Decimal from "decimal.js";

// Generate a unique referral code
const generateReferralCode = (): string => {
  const timestampPart = Date.now().toString().slice(-6).toUpperCase();
  const randomPart = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `REF-${timestampPart}-${randomPart}`;
};

/**
 * Create a new referral record for a referred user
 */
export const createReferral = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { refereeId, referralCode } = req.body;

    // Check if referee exists
    const referee = await User.findById(refereeId);
    if (!referee) {
      res.status(404).json({
        status: "error",
        message: "Referee user not found"
      });
      return;
    }

    // Check if referee already has a referral
    const existingReferral = await Referral.findOne({ referee: refereeId });
    if (existingReferral) {
      res.status(400).json({
        status: "error",
        message: "This user already has a referral record"
      });
      return;
    }

    // Check if referral code already exists (for the referrer)
    if (referralCode) {
      const codeExists = await Referral.findOne({ referralCode });
      if (codeExists && codeExists.referrer.toString() !== req.user?._id?.toString()) {
        res.status(400).json({
          status: "error",
          message: "This referral code already exists"
        });
        return;
      }
    } else {
      // Generate new referral code if not provided
      referralCode = generateReferralCode();
    }

    // Create the referral record
    const referral = new Referral({
      referrer: req.user?._id,
      referee: refereeId,
      referralCode: referralCode,
      status: ReferralStatus.ACTIVE
    });

    await referral.save();

    res.status(201).json({
      status: "success",
      data: {
        referral: {
          id: referral._id,
          referralCode: referral.referralCode,
          refereeId: referee.accountName || referee.email,
          status: referral.status,
          createdAt: referral.createdAt
        }
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get user's referral information
 */
export const getReferralInfo = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?._id;

    // Get referrals where this user is the referrer
    const referralsAsReferrer = await Referral.find({ referrer: userId })
      .populate("referee", "accountName email kycLevel userTier")
      .sort({ createdAt: -1 });

    // Get referrals where this user is the referee (was referred by someone)
    const referralsAsReferee = await Referral.find({ referee: userId })
      .populate("referrer", "accountName email referralCode userTier")
      .sort({ createdAt: -1 });

    res.status(200).json({
      status: "success",
      data: {
        referralsAsReferrer,
        referralsAsReferee,
        referralCode: req.user?.referralCode || generateReferralCode()
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get referral earnings/commission summary
 */
export const getReferralEarnings = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?._id;

    // Get all referrals where this user is the referrer
    const referrals = await Referral.find({ referrer: userId })
      .select("lifetimeStats monthlyStats status commissionSettings");

    // Calculate summaries
    const totalReferrals = referrals.length;
    const activeReferrals = referrals.filter(
      (r) => r.status === ReferralStatus.ACTIVE
    ).length;

    // Sum up commissions
    let totalVolume = new Decimal(0);
    let totalCommissionEarned = new Decimal(0);
    let totalTrades = 0;

    referrals.forEach((referral) => {
      const lifetime = referral.lifetimeStats;
      totalVolume = totalVolume.plus(lifetime.totalVolume);
      totalCommissionEarned = totalCommissionEarned.plus(
        Decimal(lifetime.totalCommissionEarned)
      );
      totalTrades += lifetime.totalTrades;
    });

    res.status(200).json({
      status: "success",
      data: {
        totalReferrals,
        activeReferrals,
        totalVolume: totalVolume.toNumber(),
        totalCommissionEarned: totalCommissionEarned.toNumber(),
        totalTrades,
        referralDetails: referrals.map((r) => ({
          referralCode: r.referralCode,
          referee: r.referee?.accountName || r.referee?.email,
          status: r.status,
          lifetimeTrades: lifetimeStats?.totalTrades || 0,
          lifetimeVolume: lifetimeStats?.totalVolume || 0,
          lifetimeCommissionEarned: lifetimeStats?.totalCommissionEarned || 0
        }))
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Process a trade and calculate referral commissions
 * This would be called after a trade is executed
 */
export const processTradeCommission = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { refereeId, tradeVolume, tradeCommission } = req.body;

    if (!refereeId || !tradeVolume || tradeCommission === undefined) {
      res.status(400).json({
        status: "error",
        message: "Referee ID, trade volume, and commission are required"
      });
      return;
    }

    // Find the referral record
    const referral = await Referral.findOne({ referee: refereeId });

    if (!referral) {
      // Create a new referral if one doesn't exist
      // (this would typically happen during user signup with a referral code)
      res.status(404).json({
        status: "error",
        message: "No referral record found for this referee"
      });
      return;
    }

    if (!referral.isActive()) {
      res.status(400).json({
        status: "error",
        message: "Referral is not active"
      });
      return;
    }

    // Calculate commission based on commission settings
    const commissionPct = Decimal(
      referral.commissionSettings?.takerCommissionPct || 10
    ) / new Decimal(100);

    // Calculate the commission amount
    const commissionAmount = new Decimal(tradeVolume).times(commissionPct);

    // Update referral stats
    referral.addLifetimeTrade(
      Number(tradeVolume),
      Number(commissionAmount)
    );
    referral.addMonthlyTrade(
      Number(tradeVolume),
      Number(commissionAmount)
    );

    await referral.save();

    res.status(200).json({
      status: "success",
      data: {
        commission: {
          tradeVolume: Number(tradeVolume),
          commissionPct: Number(commissionPct) * 100,
          commissionAmount: Number(commissionAmount),
          referralTier: referral.commissionSettings?.tierLevels || {}
        },
        updatedReferral: {
          lifetimeTrades: referral.lifetimeStats?.totalTrades || 0,
          lifetimeVolume: referral.lifetimeStats?.totalVolume || 0,
          lifetimeCommissionEarned: referral.lifetimeStats?.totalCommissionEarned || 0,
          monthlyTrades: referral.monthlyStats?.tradesThisMonth || 0,
          monthlyVolume: referral.monthlyStats?.volumeThisMonth || 0,
          monthlyCommission: referral.monthlyStats?.commissionEarnedThisMonth || 0
        }
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Upgrade referrer tier based on referred user activity
 */
export const upgradeReferrerTier = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?._id;

    // Get all active referrals for this user
    const referrals = await Referral.find({ referrer: userId, status: "active" });

    // Calculate referral activity score
    let activityScore = 0;
    referrals.forEach((referral) => {
      activityScore += referral.lifetimeStats?.totalTrades || 0;
      activityScore += referral.lifetimeStats?.totalVolume || 0;
    });

    // Determine tier based on activity
    let newTier: ReferralTier;
    if (activityScore >= 1000) {
      newTier = ReferralTier.TIER_3;
    } else if (activityScore >= 100) {
      newTier = ReferralTier.TIER_2;
    } else {
      newTier = ReferralTier.TIER_1;
    }

    // Update referral tier settings if changed
    if (referral.commissionSettings.tierLevels) {
      referral.commissionSettings.tierLevels.set(
        "currentTier",
        newTier
      );
    } else {
      referral.commissionSettings = {
        takerCommissionPct: 10,
        makerCommissionPct: 5,
        commissionType: "accrued",
        tierLevels: new Map([["currentTier", newTier]])
      };
    }

    await referral.save();

    res.status(200).json({
      status: "success",
      data: {
        referrerTier: newTier,
        activityScore,
        referralsCount: referrals.length
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

export default {
  createReferral,
  getReferralInfo,
  getReferralEarnings,
  processTradeCommission,
  upgradeReferrerTier
};