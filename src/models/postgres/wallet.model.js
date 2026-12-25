import { query } from '../database.js';

/**
 * PostgreSQL Wallet Model
 * Mirrors the Mongoose wallet.model.ts structure
 * Uses SUPPORTED_COINS array for validation
 */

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

export class Wallet {
  constructor(userId, accountName) {
    this.user = userId;
    this.accountName = accountName || '';
    this.balances = {};
    this.depositHistory = [];
    this.withdrawalHistory = [];
    this.pendingTransfers = [];

    // Initialize all coin balances to 0
    SUPPORTED_COINS.forEach(coin => {
      this.balances[coin] = 0;
    });
  }

  /**
   * Get balance for a specific coin
   * @param {string} coin - Coin symbol (e.g., 'btc', 'eth')
   * @returns {number} Balance amount
   */
  getBalance(coin) {
    if (!SUPPORTED_COINS.includes(coin)) {
      console.warn(`Invalid coin symbol: ${coin}`);
      return 0;
    }
    return this.balances[coin] || 0;
  }

  /**
   * Add funds to coin balance
   * @param {string} coin - Coin symbol
   * @param {number} amount - Amount to add
   * @returns {this} Wallet instance for chaining
   */
  addBalance(coin, amount) {
    if (amount <= 0) return this;

    if (!SUPPORTED_COINS.includes(coin)) {
      console.warn(`Invalid coin symbol: ${coin}`);
      return this;
    }

    this.balances[coin] = (this.balances[coin] || 0) + amount;
    return this;
  }

  /**
   * Subtract funds from coin balance
   * @param {string} coin - Coin symbol
   * @param {number} amount - Amount to subtract
   * @returns {this} Wallet instance for chaining
   */
  subtractBalance(coin, amount) {
    if (amount <= 0) return this;

    if (!SUPPORTED_COINS.includes(coin)) {
      console.warn(`Invalid coin symbol: ${coin}`);
      return this;
    }

    this.balances[coin] = Math.max(
      0,
      (this.balances[coin] || 0) - amount
    );
    return this;
  }

  /**
   * Transfer between wallets (simplified)
   * @param {Wallet} targetWallet - Target wallet instance
   * @param {string} coin - Coin symbol
   * @param {number} amount - Amount to transfer
   * @returns {Promise<{success: boolean, message: string}>}
   */
  async transferTo(targetWallet, coin, amount) {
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

    // Add to target
    targetWallet.addBalance(coin, amount);

    return {
      success: true,
      message: `${amount} ${coin} transferred successfully`
    };
  }

  /**
   * Save wallet to database
   * @param {Pool} pool - PostgreSQL pool instance
   * @returns {Promise<void>}
   */
  async save(pool) {
    const result = await query(
      `INSERT INTO users (name, email, password, role, referral_code, referred_by, balance)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [this.accountName, this.accountName.toLowerCase(), '', 'user', this.referralCode, this.referredBy, this.getBalance('btc')]
    );
    return result.rows[0];
  }

  /**
   * Find wallet by user ID
   * @param {Pool} pool - PostgreSQL pool instance
   * @param {number} userId - User ID
   * @returns {Promise<Array>} Array of wallet documents
   */
  static findByUserId(pool, userId) {
    return query(
      `SELECT * FROM users WHERE id = $1`,
      [userId]
    );
  }

  /**
   * Find wallet by referral code
   * @param {Pool} pool - PostgreSQL pool instance
   * @param {string} referralCode - Referral code
   * @returns {Promise<Array>} Array of wallet documents
   */
  static findByReferralCode(pool, referralCode) {
    return query(
      `SELECT * FROM users WHERE referral_code = $1`,
      [referralCode]
    );
  }
}

export default Wallet;
