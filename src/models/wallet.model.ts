import { Document, model, Schema, Types } from "mongoose";

// Supported coins (15+ as per roadmap)
export const SUPPORTED_COINS = [
  "btc",
  "eth",
  "bnb",
  "sol",
  "usdt",
  "usdc",
  "busd",
  "algo",
  "ada",
  "matic",
  "shib",
  "avax",
  "near",
  "trx",
  "uni",
  "cake"
];

export interface IWalletDocument extends Document {
  user: Types.ObjectId;
  accountName: string;

  // Balances per coin (default: 0)
  balances: {
    [coin in typeof SUPPORTED_COINS[number]]: number;
  };

  // Deposit/Withdrawal metadata
  depositHistory: Types.Array<Types.ObjectId>;
  withdrawalHistory: Types.Array<Types.ObjectId>;

  // Friendly transfers
  pendingTransfers: Types.Array<Types.ObjectId>;

  // Timestamps
  createdAt: Date;
  updatedAt: Date;
}

const walletSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Wallet must belong to a user."]
    },
    accountName: {
      type: String,
      required: [true, "Account name is required."],
      trim: true
    },

    // Balances - default all to 0
    balances: {
      btc: {
        type: Number,
        default: 0
      },
      eth: {
        type: Number,
        default: 0
      },
      bnb: {
        type: Number,
        default: 0
      },
      sol: {
        type: Number,
        default: 0
      },
      usdt: {
        type: Number,
        default: 0
      },
      usdc: {
        type: Number,
        default: 0
      },
      busd: {
        type: Number,
        default: 0
      },
      algo: {
        type: Number,
        default: 0
      },
      ada: {
        type: Number,
        default: 0
      },
      matic: {
        type: Number,
        default: 0
      },
      shib: {
        type: Number,
        default: 0
      },
      avax: {
        type: Number,
        default: 0
      },
      near: {
        type: Number,
        default: 0
      },
      trx: {
        type: Number,
        default: 0
      },
      uni: {
        type: Number,
        default: 0
      },
      cake: {
        type: Number,
        default: 0
      }
    },

    // Deposit/Withdrawal history references
    depositHistory: {
      type: Schema.Types.ObjectId,
      ref: "Deposit"
    },
    withdrawalHistory: {
      type: Schema.Types.ObjectId,
      ref: "Withdrawal"
    },

    // Pending friendly transfers
    pendingTransfers: {
      type: Schema.Types.ObjectId,
      ref: "FriendlyTransfer"
    }
  },
  {
    timestamps: true
  }
);

// Index for quick balance lookups
walletSchema.index({ user: 1 });

// Method to get balance for specific coin
walletSchema.methods.getBalance = function (coin: string): number {
  // Validate coin symbol
  const validCoins = SUPPORTED_COINS as string[];
  if (!validCoins.includes(coin)) {
    console.warn(`Invalid coin symbol: ${coin}`);
    return 0;
  }
  return (this.balances as any)[coin] || 0;
};

// Method to add funds to coin balance
walletSchema.methods.addBalance = function (
  coin: string,
  amount: number
): this {
  if (amount <= 0) return this;

  const validCoins = SUPPORTED_COINS as string[];
  if (!validCoins.includes(coin)) {
    console.warn(`Invalid coin symbol: ${coin}`);
    return this;
  }

  ;(this.balances as any)[coin] = ((this.balances as any)[coin] || 0) + amount;
  return this;
};

// Method to subtract funds from coin balance
walletSchema.methods.subtractBalance = function (
  coin: string,
  amount: number
): this {
  if (amount <= 0) return this;

  const validCoins = SUPPORTED_COINS as string[];
  if (!validCoins.includes(coin)) {
    console.warn(`Invalid coin symbol: ${coin}`);
    return this;
  }

  ;(this.balances as any)[coin] = Math.max(
    0,
    ((this.balances as any)[coin] || 0) - amount
  );
  return this;
};

// Method to transfer between wallets (simplified)
walletSchema.methods.transferTo = async function (
  targetWallet: Types.ObjectId,
  coin: string,
  amount: number
): Promise<{ success: boolean; message: string }> {
  if (amount <= 0) {
    return { success: false, message: "Amount must be positive" };
  }

  const sourceBalance = this.getBalance(coin);

  if (sourceBalance < amount) {
    return {
      success: false,
      message: `Insufficient ${coin} balance. Available: ${sourceBalance}`
    };
  }

  // Subtract from source
  this.subtractBalance(coin, amount);

  // Add to target (will need to fetch target wallet)
  // This is a simplified version - full implementation would use
  // Wallet.findByIdAndUpdate with the same coin/amount

  return {
    success: true,
    message: `${amount} ${coin} transferred successfully`
  };
};

const Wallet = model<IWalletDocument>("Wallet", walletSchema);

export default Wallet;
export { SUPPORTED_COINS };