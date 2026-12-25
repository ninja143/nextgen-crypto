import { Document, model, Schema, Types } from "mongoose";

// Referral tier levels
export enum ReferralTier {
  TIER_1 = 1,
  TIER_2 = 2,
  TIER_3 = 3,
}

// Referral status
export enum ReferralStatus {
  ACTIVE = "active",
  INACTIVE = "inactive",
  EXPIRED = "expired",
}

// Referral model schema
const referralSchema = new Schema(
  {
    // Referrer who invited the user
    referrer: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Referrer is required."]
    },

    // Referee (new user who was referred)
    referee: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Referee is required."]
    },

    // Referral code used during signup
    referralCode: {
      type: String,
      required: [true, "Referral code is required."],
      unique: true,
      uppercase: true
    },

    // Referral tracking
    status: {
      type: String,
      enum: {
        values: [ReferralStatus.ACTIVE, ReferralStatus.INACTIVE, ReferralStatus.EXPIRED],
        message: "Invalid referral status"
      },
      default: ReferralStatus.ACTIVE
    },

    // Commission tracking
    commissionSettings: {
      // Commission percentage per trade (taker fee)
      takerCommissionPct: {
        type: Number,
        min: 0,
        max: 100,
        default: 10
      },
      // Commission percentage for maker fee
      makerCommissionPct: {
        type: Number,
        min: 0,
        max: 100,
        default: 5
      },
      // Whether commissions are accrued or paid out immediately
      commissionType: {
        type: String,
        enum: ["accrued", "paid"],
        default: "accrued"
      },
      // Commission tier levels - higher referrer tier = higher commission
      tierLevels: {
        type: Map,
        of: Number,
        default: {}
      }
    },

    // Referee tier progress tracking
    refereeTierProgress: {
      type: Number,
      default: 0
    },

    // Lifetime tracking
    lifetimeStats: {
      totalTrades: {
        type: Number,
        default: 0
      },
      totalVolume: {
        type: Number,
        default: 0
      },
      totalCommissionEarned: {
        type: Number,
        default: 0
      },
      totalCommissionPaid: {
        type: Number,
        default: 0
      }
    },

    // Monthly tracking (reset per month)
    monthlyStats: {
      tradesThisMonth: {
        type: Number,
        default: 0
      },
      volumeThisMonth: {
        type: Number,
        default: 0
      },
      commissionEarnedThisMonth: {
        type: Number,
        default: 0
      }
    },

    // Referral creation metadata
    createdAt: {
      type: Date,
      default: Date.now
    },

    // Referral expiration (optional - some referrals expire)
    expiresAt?: Date
  },
  {
    timestamps: true,
    // Indexes for frequent queries
    indexes: [
      { referrer: 1 },
      { referee: 1 },
      { referralCode: 1 },
      { status: 1 },
      { "lifetimeStats.totalVolume": -1 }
    ]
  }
);

// Method to check if referral is active
referralSchema.methods.isActive = function (): boolean {
  return this.status === ReferralStatus.ACTIVE;
};

// Method to check if referral is expired
referralSchema.methods.isExpired = function (): boolean {
  return this.expiresAt && this.expiresAt < new Date();
};

// Method to get referral status text
referralSchema.methods.getStatusText = function (): string {
  const statusMap: Record<ReferralStatus, string> = {
    [ReferralStatus.ACTIVE]: "Active",
    [ReferralStatus.INACTIVE]: "Inactive",
    [ReferralStatus.EXPIRED]: "Expired"
  };
  return statusMap[this.status] || "Unknown";
};

// Method to add lifetime trade stats
referralSchema.methods.addLifetimeTrade = function (volume: number, commission: number): this {
  this.lifetimeStats.totalTrades += 1;
  this.lifetimeStats.totalVolume += volume;
  this.lifetimeStats.totalCommissionEarned += commission;
  return this;
};

// Method to add monthly trade stats
referralSchema.methods.addMonthlyTrade = function (volume: number, commission: number): this {
  this.monthlyStats.tradesThisMonth += 1;
  this.monthlyStats.volumeThisMonth += volume;
  this.monthlyStats.commissionEarnedThisMonth += commission;

  // Check if should reset monthly (could be based on calendar month)
  // For now, just accumulate

  return this;
};

// Method to get referral earnings summary
referralSchema.methods.getEarningsSummary = function () => ({
  lifetime: {
    totalTrades: this.lifetimeStats.totalTrades,
    totalVolume: this.lifetimeStats.totalVolume,
    totalCommissionEarned: this.lifetimeStats.totalCommissionEarned,
    totalCommissionPaid: this.lifetimeStats.totalCommissionPaid
  },
  thisMonth: {
    trades: this.monthlyStats.tradesThisMonth,
    volume: this.monthlyStats.volumeThisMonth,
    commissionEarned: this.monthlyStats.commissionEarnedThisMonth
  }
});

// Create and export the Referral model
const Referral = model("Referral", referralSchema);

export default Referral;
export { ReferralTier, ReferralStatus };