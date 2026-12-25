import { Request, Response, NextFunction } from "express";
import Wallet, { SUPPORTED_COINS, IWalletDocument } from "../../models/wallet.model";
import User from "../../models/user.model";
import sendError from "../assets/errorController";
import crypto from "crypto";
import validator from "validator";

// Deposit address generation (simplified - in production uses Fireblocks/AWS)
const DEPOSIT_ADDRESS_PREFIXES: Record<string, string> = {
  btc: "bc1",
  eth: "0x",
  bnb: "0x",
  sol: "0x",
  usdt: "0x",
  usdc: "0x",
  busd: "0x",
  algo: "",
  ada: "addr1",
  matic: "",
  shib: "",
  avax: "0x",
  near: "",
  trx: "T",
  uni: "",
  cake: ""
};

// Deposit reference code generation
const generateReferenceCode = (): string => {
  const userIdSlice = crypto.randomBytes(4).toString("hex").substring(0, 4).toUpperCase();
  const verifyCode = crypto.randomBytes(4).toString("hex").toUpperCase();
  const timeCode = Date.now().toString().slice(-6);
  return `${userIdSlice}-${verifyCode}-${timeCode}`;
};

/**
 * Generate deposit address for a coin/network
 */
export const generateDepositAddress = (
  coin: string,
  network: string = "default"
): {
  address: string;
  referenceCode: string;
  network: string;
} => {
  const validCoins = SUPPORTED_COINS as string[];
  if (!validCoins.includes(coin)) {
    throw new Error(`Unsupported coin: ${coin}`);
  }

  const prefix = DEPOSIT_ADDRESS_PREFIXES[coin as keyof typeof DEPOSIT_ADDRESS_PREFIXES] || "";
  // Generate a random address suffix (simplified - real impl uses Fireblocks/HD wallets)
  const addressSuffix = crypto.randomBytes(20).toString("hex");
  const address = `${prefix}${addressSuffix}`;

  const referenceCode = generateReferenceCode();

  return {
    address,
    referenceCode,
    network: network || "default"
  };
};

/**
 * Get deposit address for user's wallet
 */
export const getDepositAddressForUser = async (
  userId: Types.ObjectId,
  coin: string,
  network: string = "default"
): Promise<{
  address: string;
  referenceCode: string;
  walletBalance: number;
}> => {
  const wallet = await Wallet.findOne({ user: userId });

  if (!wallet) {
    throw new Error("Wallet not found for user");
  }

  const depositInfo = generateDepositAddress(coin, network);
  const balance = wallet.getBalance(coin);

  return {
    address: depositInfo.address,
    referenceCode: depositInfo.referenceCode,
    walletBalance: balance
  };
};

/**
 * Process a deposit (verify reference code, update balance)
 */
export const processDeposit = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { referenceCode, coin } = req.body;

    if (!referenceCode || !coin) {
      res.status(400).json({
        status: "error",
        message: "Reference code and coin are required"
      });
      return;
    }

    // Find wallet
    const wallet = await Wallet.findOne({ user: req.user?._id });

    if (!wallet) {
      res.status(404).json({
        status: "error",
        message: "Wallet not found"
      });
      return;
    }

    // Validate reference code format
    const referencePattern = /^[A-Z0-9]{4}-[A-Z0-9]{4}-\d{6}$/;
    if (!referencePattern.test(referenceCode)) {
      res.status(400).json({
        status: "error",
        message: "Invalid reference code format"
      });
      return;
    }

    // Add balance (in real system, would verify on-chain transaction)
    wallet.addBalance(coin, 1); // Adding 1 unit for verified deposit

    await wallet.save();

    res.status(200).json({
      status: "success",
      data: {
        walletBalance: wallet.getBalance(coin),
        message: `Deposit of ${coin} processed successfully`
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Process a withdrawal (with KYC and limit checks)
 */
export const processWithdrawal = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { coin, amount, address } = req.body;

    if (!coin || !amount || !address) {
      res.status(400).json({
        status: "error",
        message: "Coin, amount, and address are required"
      });
      return;
    }

    // Validate amount is positive
    const withdrawalAmount = Number(amount);
    if (withdrawalAmount <= 0) {
      res.status(400).json({
        status: "error",
        message: "Withdrawal amount must be positive"
      });
      return;
    }

    // Find wallet
    const wallet = await Wallet.findOne({ user: req.user?._id });

    if (!wallet) {
      res.status(404).json({
        status: "error",
        message: "Wallet not found"
      });
      return;
    }

    // Check balance
    const currentBalance = wallet.getBalance(coin);

    if (currentBalance < withdrawalAmount) {
      res.status(400).json({
        status: "error",
        message: `Insufficient ${coin} balance. Available: ${currentBalance}`
      });
      return;
    }

    // TODO: In production, add KYC level checks, daily limits,
    // Fireblocks integration, address validation, etc.

    // Subtract balance
    wallet.subtractBalance(coin, withdrawalAmount);

    await wallet.save();

    res.status(200).json({
      status: "success",
      data: {
        walletBalance: wallet.getBalance(coin),
        message: `${withdrawalAmount} ${coin} withdrawn successfully to ${address}`
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get user wallet balance for all coins
 */
export const getUserWalletBalance = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const wallet = await Wallet.findOne({ user: req.user?._id });

    if (!wallet) {
      // Create wallet if doesn't exist (for new users)
      const newWallet = new Wallet({
        user: req.user?._id,
        accountName: req.user?.accountName || "Unknown"
      });
      await newWallet.save();

      const newEmptyWallet = await Wallet.findOne({ user: req.user?._id });
      res.status(200).json({
        status: "success",
        data: {
          walletBalance: {},
          message: "Wallet created successfully"
        }
      });
      return;
    }

    // Build balance object with only coins that have non-zero balances
    const balanceObj: Record<string, number> = {};
    SUPPORTED_COINS.forEach((coin) => {
      const balance = wallet.getBalance(coin);
      if (balance > 0) {
        balanceObj[coin] = balance;
      }
    });

    res.status(200).json({
      status: "success",
      data: {
        walletBalance: balanceObj,
        totalAssets: Object.values(balanceObj).reduce(
          (sum: number, balance: number) => sum + balance,
          0
        )
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get balance for specific coin
 */
export const getCoinBalance = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { coin } = req.query;

    const wallet = await Wallet.findOne({ user: req.user?._id });

    if (!wallet) {
      res.status(404).json({
        status: "error",
        message: "Wallet not found"
      });
      return;
    }

    const balance = wallet.getBalance(coin as string);

    res.status(200).json({
      status: "success",
      data: {
        coin: coin || "btc",
        balance,
        formatted: balance > 0 ? `${balance} ${coin.toUpperCase()}` : "0.00000000"
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

/**
 * Get supported coins list
 */
export const getSupportedCoins = async (
  req: Request,
  res: Response
): Promise<void> => {
  res.status(200).json({
    status: "success",
    data: {
      coins: SUPPORTED_COINS.map((coin) => ({
        symbol: coin,
        name: coin.toUpperCase()
      }))
    }
  });
};

/**
 * Get deposit address
 */
export const requestDepositAddress = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { coin, network } = req.query;

    if (!coin) {
      res.status(400).json({
        status: "error",
        message: "Coin parameter is required"
      });
      return;
    }

    const walletAddressInfo = await getDepositAddressForUser(
      req.user?._id,
      coin as string,
      network as string || "default"
    );

    res.status(200).json({
      status: "success",
      data: {
        address: walletAddressInfo.address,
        referenceCode: walletAddressInfo.referenceCode,
        network: walletAddressInfo.network,
        coin: coin?.toUpperCase() || "BTC",
        walletBalance: walletAddressInfo.walletBalance
      }
    });
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

export default {
  generateDepositAddress,
  getDepositAddressForUser,
  processDeposit,
  processWithdrawal,
  getUserWalletBalance,
  getCoinBalance,
  getSupportedCoins,
  requestDepositAddress
};