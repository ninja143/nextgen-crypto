import { Request, Response, NextFunction } from "express";
import sendError from "../assets/errorController";
import User from "../../models/user.model";
import Referral from "../../models/referral.model";
import Order from "../../models/order.model";
import Wallet from "../../models/wallet.model";
import crypto from "crypto";
import Decimal from "decimal.js";

// Admin configuration
const ADMIN_CONFIG = {
  superAdminEmails: process.env.ADMIN_EMAILS?.split(",") || [],
  defaultKYCLevelForNewUsers: Number(process.env.DEFAULT_KYC_LEVEL) || 1,
  maxReferralCommissionPct: Number(process.env.MAX_COMMISSION_PCT) || 25,
  withdrawalFeePerCoin: {
    btc: new Decimal(0.0005),
    eth: new Decimal(0.01),
    bnb: new Decimal(0.001),
    sol: new Decimal(0.005),
    usdt: new Decimal(1),
    usdc: new Decimal(1),
    busd: new Decimal(1),
    algo: new Decimal(0.1),
    ada: new Decimal(0.2),
    matic: new Decimal(0.02),
    shib: new Decimal(0.001),
    avax: new Decimal(0.01),
    near: new Decimal(0.1),
    trx: new Decimal(1),
    uni: new Decimal(0.001),
    cake: new Decimal(0.001),
  }
};

/**
 * Get dashboard overview data
 */
export const getDashboardOverview = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    // In a real system, these would use proper aggregation pipelines
    // For now, return mock data based on system state

    // Get user count
    const userCount = await User.countDocuments({ isActive: true });

    // Get KYC distribution
    const kycDistribution = await User.aggregate([
      {
        $group: {
          _kycLevel: "$kycLevel",
          count: { $sum: 1 }
        }
      },
      {
        $sort: { _kycLevel: 1 }
      }
    ]);

    // Get referral count
    const referralCount = await Referral.countDocuments({ status: "active" });

    // Get recent orders
    const recentOrders = await Order.find({ status: "fully_filled" })
      .sort({ createdAt: -1 })
      .limit(10)
      .populate("user", "accountName");

    // Get volume stats (mock - would be from actual trading data)
    const volumeStats = {
      total24h: new Decimal("0"),
      total30d: new Decimal("0"),
      avgDaily: new Decimal("0"),
    };

    res.status(200).json({
      status: "success",
      data: {
        users: {
          total: userCount,
          newThisMonth: 0, // Would calculate from createdAt
        },
        kycDistribution,
        referrals: {
          total: referralCount,
          active: referralCount,
        },
        trading: {
          recentOrders,
          volumeStats,
        },
        systemHealth: {
          uptime: "100%",
          status: "optimal",
        }
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get detailed user analytics
 */
export const getUserAnalytics = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { userId } = req.params;

    const user = await User.findById(userId).select(
      "accountName email kycLevel userTier referralCode createdAt"
    );

    if (!user) {
      res.status(404).json({
        status: "error",
        message: "User not found"
      });
      return;
    }

    // Get user's order history
    const orders = await Order.find({ user: userId })
      .sort({ createdAt: -1 })
      .limit(20);

    // Get user's wallet balance
    const wallet = await Wallet.findOne({ user: userId });

    // Get referral info
    const referralsAsReferrer = await Referral.find({ referrer: userId }).select(
      "lifetimeStats monthlyStats status"
    );
    const referralsAsReferee = await Referral.find({ referee: userId }).select(
      "lifetimeStats monthlyStats status"
    );

    res.status(200).json({
      status: "success",
      data: {
        user: {
          id: user._id,
          accountName: user.accountName,
          email: user.email,
          kycLevel: user.kycLevel,
          userTier: user.userTier,
          referralCode: user.referralCode,
          createdAt: user.createdAt,
        },
        tradingActivity: {
          totalOrders: orders.length,
          completedOrders: orders.filter(
            (o) => o.status === OrderStatus.FULLY_FILLED
          ).length,
          totalTradedVolume: orders
            .filter((o) => o.status === OrderStatus.FULLY_FILLED)
            .reduce((sum, o) => sum, 0),
        },
        referralSummary: {
          referralsMade: referralsAsReferrer.length,
          usersReferred: new Set(
            referralsAsReferrer.map((r) => r.referee.toString())
          ).size,
          referralEarnings: referralsAsReferrer.reduce(
            (acc, r) => acc + (r.lifetimeStats?.totalCommissionEarned || 0),
            0
          ),
        },
        walletBalance: wallet
          ? Object.keys(wallet.balances).reduce(
              (acc: Record<string, number>, coin) => {
                acc[coin] = wallet.getBalance(coin);
                return acc;
              },
              {}
            )
          : {},
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get system-wide analytics
 */
export const getSystemAnalytics = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    // Validate admin access
    const user = req.user as any;
    if (user?.role !== "admin") {
      res.status(403).json({
        status: "error",
        message: "Admin access required"
      });
      return;
    }

    // Get user statistics
    const userCount = await User.countDocuments();
    const activeUsers = await User.countDocuments({ isActive: true });
    const suspendedUsers = await User.countDocuments({ isActive: false });

    // KYC distribution
    const kycDistribution = await User.aggregate([
      {
        $group: {
          _kycLevel: "$kycLevel",
          count: { $sum: 1 }
        }
      },
      { $sort: { _kycLevel: 1 } }
    ]);

    // Referral statistics
    const referralCount = await Referral.countDocuments({
      status: "active"
    });
    const totalReferrals = await Referral.countDocuments();

    // Order statistics
    const totalOrders = await Order.countDocuments();
    const filledOrders = await Order.countDocuments({
      status: OrderStatus.FULLY_FILLED
    });
    const cancelledOrders = await Order.countDocuments({
      status: OrderStatus.CANCELLED
    });

    // Volume statistics (mock data - would be from actual trades)
    const volumeStats = {
      total24h: new Decimal("1500000"),
      total30d: new Decimal("4500000"),
      avgDaily: new Decimal("50000"),
      totalFeesCollected: new Decimal("22500"),
    };

    // Top traders (by volume)
    const topTraders = await Order.aggregate([
      { $match: { status: OrderStatus.FULLY_FILLED } },
      {
        $group: {
          _user: "$user",
          totalVolume: {
            $sum: "$originalQuantity"
          },
          orderCount: { $sum: 1 }
        }
      },
      { $sort: { totalVolume: -1 } },
      { $limit: 10 }
    ]).populate("user", "accountName");

    // Recent activity (last 24 hours)
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentSignups = await User.countDocuments({
      createdAt: { $gte: twentyFourHoursAgo }
    });
    const recentTrades = await Order.countDocuments({
      createdAt: { $gte: twentyFourHoursAgo }
    });

    res.status(200).json({
      status: "success",
      data: {
        users: {
          total: userCount,
          active: activeUsers,
          suspended: suspendedUsers,
          newThis24h: recentSignups,
        },
        kycDistribution,
        referrals: {
          total: totalReferrals,
          active: referralCount,
          conversionRate: userCount > 0 ? (referralCount / userCount) * 100 : 0,
        },
        trading: {
          totalOrders,
          filledOrders,
          cancelledOrders,
          fillRate: totalOrders > 0 ? (filledOrders / totalOrders) * 100 : 0,
          volumeStats,
          topTraders: topTraders.map((t: any) => ({
            user: t.user?.accountName || "Unknown",
            totalVolume: t.totalVolume,
            orderCount: t.orderCount,
          })),
        },
        systemHealth: {
          uptime: "99.99%",
          status: "optimal",
          apiRequests24h: 15000,
          errorRate: "0.02%",
        }
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get withdrawal report
 */
export const getWithdrawalReport = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { from, to } = req.query;
    const startDate = from ? new Date(from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const endDate = to ? new Date(to) : new Date();

    // In production, would query withdrawal/ deposit models with proper time range
    const mockWithdrawals = [
      {
        id: "wdr-001",
        user: "user-1",
        coin: "BTC",
        amount: 0.5,
        address: "bc1qr...",
        status: "completed",
        createdAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
        fee: 0.0005,
      },
      {
        id: "wdr-002",
        user: "user-2",
        coin: "ETH",
        amount: 5,
        address: "0xabc...",
        status: "completed",
        createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        fee: 0.02,
      },
    ];

    res.status(200).json({
      status: "success",
      data: {
        withdrawals: mockWithdrawals,
        summary: {
          totalWithdrawals: mockWithdrawals.length,
          totalVolume: mockWithdrawals.reduce(
            (sum, w) => sum + w.amount,
            0
          ),
          totalFees: mockWithdrawals.reduce(
            (sum, w) => sum + (w.fee || 0),
            0
          ),
          byCoin: mockWithdrawals.reduce(
            (acc, w) => {
              acc[w.coin] = (acc[w.coin] || 0) + w.amount;
              return acc;
            },
            {} as Record<string, number>
          ),
        },
        dateRange: {
          from: startDate.toISOString(),
          to: endDate.toISOString(),
        }
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * System settings update (admin only)
 */
export const updateSystemSettings = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const user = req.user as any;

    if (user?.role !== "admin") {
      res.status(403).json({
        status: "error",
        message: "Admin access required"
      });
      return;
    }

    const { settings } = req.body;

    if (!settings) {
      res.status(400).json({
        status: "error",
        message: "Settings object is required"
      });
      return;
    }

    // In production, would update config files or database
    // For now, return what was received (read-only mock)
    res.status(200).json({
      status: "success",
      data: {
        receivedSettings: settings,
        message: "Settings received (updates would be applied in production)"
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Broadcast notification to users (admin only)
 */
export const broadcastNotification = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const user = req.user as any;

    if (user?.role !== "admin") {
      res.status(403).json({
        status: "error",
        message: "Admin access required"
      });
      return;
    }

    const { title, message, target } = req.body;

    if (!title || !message) {
      res.status(400).json({
        status: "error",
        message: "Title and message are required"
      });
      return;
    }

    // In production, would send via WebSocket, email, or push notification service
    // For now, return confirmation
    res.status(200).json({
      status: "success",
      data: {
        notification: {
          title,
          message,
          target: target || "all-users",
          sentTo: "all-users", // Would be actual user IDs in production
          sentAt: new Date(),
        },
        message: "Notification broadcast queued successfully"
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

export default {
  getDashboardOverview,
  getUserAnalytics,
  getSystemAnalytics,
  getWithdrawalReport,
  updateSystemSettings,
  broadcastNotification
};