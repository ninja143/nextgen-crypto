import defaultPool from '../connections/database.js';

// Referral & Affiliate Commission Engine (roadmap #8).
//
// Tier-1 referral links already live in `referrals` (001_init). This adds the
// engine around it:
//   - referral_profiles : per-user affiliate tier + running referral volume
//   - affiliate_commissions : real-time commission ledger (3 tiers)
//   - affiliate_payouts : automated payout pipeline
//
// The commission hot path credits all 3 tiers of the referral chain in one
// insert, so no per-tier `referrals` rows are required.

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS referral_profiles (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        tier VARCHAR(20) NOT NULL DEFAULT 'BRONZE'
          CHECK (tier IN ('BRONZE', 'SILVER', 'GOLD', 'PLATINUM')),
        total_referral_volume_usdt NUMERIC(20, 8) NOT NULL DEFAULT 0,
        pending_earnings_usdt NUMERIC(20, 8) NOT NULL DEFAULT 0,
        lifetime_earnings_usdt NUMERIC(20, 8) NOT NULL DEFAULT 0,
        direct_referrals INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS affiliate_commissions (
        id SERIAL PRIMARY KEY,
        referrer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        trader_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tier_level INTEGER NOT NULL CHECK (tier_level IN (1, 2, 3)),
        symbol VARCHAR(20) NOT NULL,
        trade_volume_usdt NUMERIC(20, 8) NOT NULL,
        commission_pct NUMERIC(6, 2) NOT NULL DEFAULT 0,
        commission_usdt NUMERIC(20, 8) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
          CHECK (status IN ('PENDING', 'PAID', 'CANCELLED')),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS affiliate_payouts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount_usdt NUMERIC(20, 8) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED'
          CHECK (status IN ('COMPLETED', 'FAILED')),
        note VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_aff_commissions_referrer ON affiliate_commissions (referrer_id, status)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_aff_commissions_trader ON affiliate_commissions (trader_id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_aff_payouts_user ON affiliate_payouts (user_id)`);
    console.log('Referral & affiliate commission tables initialized');
  } catch (err) {
    console.error('Error initializing referral & affiliate tables:', err);
    throw err;
  } finally {
    client.release();
  }
};
