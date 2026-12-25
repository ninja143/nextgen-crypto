-- Migration: Create referrals table
-- This table stores referral program data with commission tracking

CREATE TABLE IF NOT EXISTS referrals (
  id SERIAL PRIMARY KEY,
  referrer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referral_code VARCHAR(50) UNIQUE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'EXPIRED')),
  commission_settings JSONB DEFAULT '{
    "takerCommissionPct": 0.1,
    "makerCommissionPct": 0.05,
    "commissionType": "percentage",
    "tierLevels": {}
}'::jsonb NOT NULL,
  lifetime_stats JSONB DEFAULT '{
    "totalTrades": 0,
    "totalVolume": 0,
    "totalEarnings": 0
}'::jsonb NOT NULL,
  monthly_stats JSONB DEFAULT '{
    "tradesThisMonth": 0,
    "volumeThisMonth": 0,
    "earningsThisMonth": 0
}'::jsonb NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Index for referrer lookups
CREATE INDEX IF NOT EXISTS idx_referrals_referrer_id ON referrals(referrer_id);
-- Index for referee lookups
CREATE INDEX IF NOT EXISTS idx_referrals_referee_id ON referrals(referee_id);
-- Index for referral code lookups
CREATE INDEX IF NOT EXISTS idx_referrals_referral_code ON referrals(referral_code);
-- Index for status lookups
CREATE INDEX IF NOT EXISTS idx_referrals_status ON referrals(status);
-- Index for composite queries
CREATE INDEX IF NOT EXISTS idx_referrals_composite ON referrals(referrer_id, status);

-- Comment: Referral program tracking with commission calculations
