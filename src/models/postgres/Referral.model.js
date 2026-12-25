import { query } from '../database.js';

export class Referral {
  constructor(refData = {}) {
    this.id = refData.id || null;
    this.referrerId = refData.referrerId || null;
    this.refereeId = refData.refereeId || null;
    this.referralCode = refData.referralCode || '';
    this.status = refData.status || 'ACTIVE'; // ACTIVE, INACTIVE, EXPIRED
    this.commissionSettings = refData.commissionSettings || {
      takerCommissionPct: 0.1,
      makerCommissionPct: 0.05,
      commissionType: 'percentage', // percentage, fixed, tiered
      tierLevels: {}
    };
    this.lifetimeStats = refData.lifetimeStats || {
      totalTrades: 0,
      totalVolume: 0,
      totalEarnings: 0
    };
    this.monthlyStats = refData.monthlyStats || {
      tradesThisMonth: 0,
      volumeThisMonth: 0,
      earningsThisMonth: 0
    };
    this.createdAt = refData.createdAt || new Date();
    this.updatedAt = refData.updatedAt || new Date();
  }

  /**
   * Check if referral is active
   * @returns {boolean}
   */
  isActive() {
    return this.status === 'ACTIVE';
  }

  /**
   * Check if referral is inactive
   * @returns {boolean}
   */
  isInactive() {
    return this.status === 'INACTIVE';
  }

  /**
   * Check if referral is expired
   * @returns {boolean}
   */
  isExpired() {
    return this.status === 'EXPIRED';
  }

  /**
   * Set referral status
   * @param {string} status - ACTIVE, INACTIVE, or EXPIRED
   */
  setStatus(status) {
    this.status = status;
  }

  /**
   * Add lifetime trade
   * @param {number} tradeCount - Trade count
   * @param {number} volume - Trade volume
   * @param {number} earnings - Earnings amount
   */
  addLifetimeTrade(tradeCount, volume, earnings) {
    this.lifetimeStats.totalTrades += tradeCount;
    this.lifetimeStats.totalVolume += volume;
    this.lifetimeStats.totalEarnings += earnings || 0;
  }

  /**
   * Add monthly trade
   * @param {number} tradeCount - Trade count
   * @param {number} volume - Trade volume
   * @param {number} earnings - Earnings amount
   */
  addMonthlyTrade(tradeCount, volume, earnings) {
    this.monthlyStats.tradesThisMonth += tradeCount;
    this.monthlyStats.volumeThisMonth += volume;
    this.monthlyStats.earningsThisMonth += earnings || 0;
  }

  /**
   * Reset monthly stats
   */
  resetMonthlyStats() {
    this.monthlyStats = {
      tradesThisMonth: 0,
      volumeThisMonth: 0,
      earningsThisMonth: 0
    };
  }

  /**
   * Get earnings summary
   * @returns {Object}
   */
  getEarningsSummary() {
    return {
      referrerId: this.referrerId,
      refereeId: this.refereeId,
      referralCode: this.referralCode,
      status: this.status,
      lifetimeStats: { ...this.lifetimeStats },
      monthlyStats: { ...this.monthlyStats },
      commissionSettings: { ...this.commissionSettings }
    };
  }

  /**
   * Calculate referral earnings based on trade volume
   * @param {number} tradeVolume - Total trade volume
   * @returns {number} Calculated earnings
   */
  calculateEarnings(tradeVolume) {
    const { commissionType, takerCommissionPct, makerCommissionPct } = this.commissionSettings;

    if (commissionType === 'percentage') {
      // Simple percentage based on taker volume
      return tradeVolume * takerCommissionPct;
    } else if (commissionType === 'tiered') {
      // Tiered commission based on referral tier
      const tierRates = this.commissionSettings.tierLevels[this.referrerTier] || takerCommissionPct;
      return tradeVolume * tierRates;
    }

    return 0;
  }

  /**
   * Format referral for serialization
   * @returns {Object}
   */
  toJSON() {
    return {
      id: this.id,
      referrerId: this.referrerId,
      refereeId: this.refereeId,
      referralCode: this.referralCode,
      status: this.status,
      commissionSettings: { ...this.commissionSettings },
      lifetimeStats: { ...this.lifetimeStats },
      monthlyStats: { ...this.monthlyStats },
      createdAt: this.createdAt
    };
  }

  /**
   * Save referral to database
   * @param {Object} pool - PostgreSQL query helper
   * @returns {Promise<Object>} Created referral
   */
  async save(pool) {
    const result = await query(
      `INSERT INTO referrals (referrer_id, referee_id, referral_code, status, commission_settings, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
       RETURNING *`,
      [
        this.referrerId,
        this.refereeId,
        this.referralCode,
        this.status,
        JSON.stringify(this.commissionSettings)
      ]
    );
    return result.rows[0];
  }

  /**
   * Find referral by code
   * @param {Object} pool - PostgreSQL query helper
   * @param {string} referralCode - Referral code
   * @returns {Promise<Object>} Referral document
   */
  static async findByCode(pool, referralCode) {
    const result = await query(
      `SELECT * FROM referrals WHERE referral_code = $1`,
      [referralCode]
    );
    return result.rows[0];
  }

  /**
   * Find referrals by referrer ID
   * @param {Object} pool - PostgreSQL query helper
   * @param {number} referrerId - Referrer user ID
   * @returns {Promise<Array>} Array of referral documents
   */
  static async findByReferrerId(pool, referrerId) {
    const result = await query(
      `SELECT * FROM referrals WHERE referrer_id = $1 ORDER BY created_at DESC`,
      [referrerId]
    );
    return result.rows;
  }

  /**
   * Find referrals by referee ID
   * @param {Object} pool - PostgreSQL query helper
   * @param {number} refereeId - Referee user ID
   * @returns {Promise<Array>} Array of referral documents
   */
  static async findByRefereeId(pool, refereeId) {
    const result = await query(
      `SELECT * FROM referrals WHERE referee_id = $1 ORDER BY created_at DESC`,
      [refereeId]
    );
    return result.rows;
  }

  /**
   * Update referral status
   * @param {Object} pool - PostgreSQL query helper
   * @param {number} referralId - Referral ID
   * @param {string} status - New status
   * @returns {Promise<Object>} Updated referral
   */
  static async updateStatus(pool, referralId, status) {
    const result = await query(
      `UPDATE referrals SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [status, referralId]
    );
    return result.rows[0];
  }

  /**
   * Check if referral exists and is valid
   * @param {Object} pool - PostgreSQL query helper
   * @param {string} referralCode - Referral code
   * @returns {Promise<Object>} Referral validation
   */
  static async validateReferral(pool, referralCode) {
    const referral = await this.findByCode(pool, referralCode);
    if (!referral) {
      return { valid: false, message: 'Invalid referral code' };
    }
    if (referral.isExpired()) {
      return { valid: false, message: 'Referral code has expired' };
    }
    if (referral.isInactive()) {
      return { valid: false, message: 'Referral code is inactive' };
    }
    return { valid: true, referral };
  }
}

export default Referral;
