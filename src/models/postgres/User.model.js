import { query } from '../database.js';
import bcrypt from 'bcryptjs';

export class User {
  constructor(userData = {}) {
    this.id = userData.id || null;
    this.name = userData.name || '';
    this.email = userData.email || '';
    this.password = userData.password || '';
    this.role = userData.role || 'user';
    this.referralCode = userData.referralCode || this.generateReferralCode();
    this.referredBy = userData.referredBy || null;
    this.referralTier = userData.referralTier || 'bronze';
    this.referralStats = userData.referralStats || { lifetimeTrades: 0, monthlyTrades: 0, earnings: 0 };
    this.isActive = userData.isActive !== undefined ? userData.isActive : true;
    this.createdAt = userData.createdAt || new Date();
    this.updatedAt = userData.updatedAt || new Date();
  }

  /**
   * Generate a unique referral code
   * @returns {string}
   */
  generateReferralCode() {
    const timestamp = Date.now().toString(36).toUpperCase();
    const random = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `NGC${timestamp}${random}`;
  }

  /**
   * Validate email format
   * @returns {boolean}
   */
  isValidEmail() {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(this.email);
  }

  /**
   * Get full name
   * @returns {string}
   */
  getFullName() {
    return this.name || 'User';
  }

  /**
   * Get referral earnings summary
   * @returns {Object}
   */
  getEarningsSummary() {
    const { lifetimeTrades, monthlyTrades, earnings } = this.referralStats;
    return {
      lifetimeTrades,
      monthlyTrades,
      earnings,
      referralCode: this.referralCode
    };
  }

  /**
   * Add lifetime trade to referral stats
   * @param {number} tradeAmount - Trade amount
   */
  addLifetimeTrade(tradeAmount) {
    this.referralStats.lifetimeTrades += 1;
    this.referralStats.earnings += tradeAmount * 0.1; // 10% example commission
  }

  /**
   * Add monthly trade to referral stats
   * @param {number} tradeAmount - Trade amount
   */
  addMonthlyTrade(tradeAmount) {
    this.referralStats.monthlyTrades += 1;
  }

  /**
   * Reset monthly stats
   */
  resetMonthlyStats() {
    this.referralStats.monthlyTrades = 0;
  }

  /**
   * Check if user has referral tier
   * @param {string} tier - Tier to check (bronze, silver, gold, platinum)
   * @returns {boolean}
   */
  hasReferralTier(tier) {
    const tierOrder = { bronze: 1, silver: 2, gold: 3, platinum: 4 };
    return (tierOrder[this.referralTier] || 0) >= (tierOrder[tier] || 0);
  }

  /**
   * Format user for serialization
   * @returns {Object}
   */
  toJSON() {
    return {
      id: this.id,
      name: this.name,
      email: this.email,
      role: this.role,
      referralCode: this.referralCode,
      referralTier: this.referralTier,
      isActive: this.isActive,
      createdAt: this.createdAt,
      referralStats: this.referralStats
    };
  }

  /**
   * Save user to database
   * @param {Object} pool - PostgreSQL pool/query helper
   * @returns {Promise<Object>} Created/updated user
   */
  async save(pool) {
    const hashedPassword = this.password
      ? await bcrypt.hash(this.password, 12)
      : null;
    const result = await query(
      `INSERT INTO users (name, email, password, role, referral_code, referred_by, balance, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
       ON CONFLICT (email) DO UPDATE SET
         name = EXCLUDED.name,
         referral_code = EXCLUDED.referral_code,
         referred_by = EXCLUDED.referred_by,
         balance = EXCLUDED.balance,
         is_active = EXCLUDED.is_active,
         updated_at = NOW()
       RETURNING *`,
      [
        this.name,
        this.email,
        hashedPassword,
        this.role,
        this.referralCode,
        this.referredBy,
        this.balances?.btc || 0,
        this.isActive
      ]
    );
    return result.rows[0];
  }

  /**
   * Verify a plaintext password against the stored bcrypt hash
   * @param {string} candidate - plaintext password
   * @returns {Promise<boolean>}
   */
  static async verifyPassword(pool, userId, candidate) {
    const row = await this.findById(pool, userId);
    if (!row || !row.password) return false;
    return bcrypt.compare(candidate, row.password);
  }

  /**
   * Find user by ID
   * @param {Object} pool - PostgreSQL query helper
   * @param {number} userId - User ID
   * @returns {Promise<Object>} User document
   */
  static async findById(pool, userId) {
    const result = await query(
      `SELECT * FROM users WHERE id = $1`,
      [userId]
    );
    return result.rows[0];
  }

  /**
   * Find user by email
   * @param {Object} pool - PostgreSQL query helper
   * @param {string} email - User email
   * @returns {Promise<Object>} User document
   */
  static async findByEmail(pool, email) {
    const result = await query(
      `SELECT * FROM users WHERE email = $1`,
      [email]
    );
    return result.rows[0];
  }

  /**
   * Find user by referral code
   * @param {Object} pool - PostgreSQL query helper
   * @param {string} referralCode - Referral code
   * @returns {Promise<Object>} User document
   */
  static async findByReferralCode(pool, referralCode) {
    const result = await query(
      `SELECT * FROM users WHERE referral_code = $1`,
      [referralCode]
    );
    return result.rows[0];
  }

  /**
   * Find all active users
   * @param {Object} pool - PostgreSQL query helper
   * @returns {Promise<Array>} Array of user documents
   */
  static async findAllActive(pool) {
    const result = await query(
      `SELECT * FROM users WHERE is_active = TRUE ORDER BY created_at DESC`
    );
    return result.rows;
  }

  /**
   * Update user status
   * @param {Object} pool - PostgreSQL query helper
   * @param {number} userId - User ID
   * @param {boolean} isActive - Active status
   * @returns {Promise<Object>} Updated user
   */
  static async updateStatus(pool, userId, isActive) {
    const result = await query(
      `UPDATE users SET is_active = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [isActive, userId]
    );
    return result.rows[0];
  }

  /**
   * Increment referral stats
   * @param {Object} pool - PostgreSQL query helper
   * @param {number} userId - User ID
   * @param {number} tradeAmount - Trade amount
   * @returns {Promise<Object>} Updated user
   */
  static async incrementReferralStats(pool, userId, tradeAmount) {
    const result = await query(
      `UPDATE users SET
        referral_stats = jsonb_set(COALESCE(referral_stats, '{}'::jsonb), '{lifetime_trades}', (COALESCE((referral_stats->>'lifetime_trades')::int, 0) + 1)::text),
        referral_stats = jsonb_set(referral_stats, '{earnings}',
          (COALESCE((referral_stats->>'earnings')::numeric, 0) + $3)::text),
        updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [userId, tradeAmount]
    );
    return result.rows[0];
  }
}

export default User;
