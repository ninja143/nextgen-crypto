-- Migration: Create wallets table
-- This table stores user wallet balances and transaction history

CREATE TABLE IF NOT EXISTS wallets (
  id SERIAL PRIMARY KEY,
  user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  balances JSONB DEFAULT '{}'::jsonb NOT NULL,
  deposit_history JSONB DEFAULT '[]'::jsonb NOT NULL,
  withdrawal_history JSONB DEFAULT '[]'::jsonb NOT NULL,
  pending_transfers JSONB DEFAULT '[]'::jsonb NOT NULL,
  total_deposited NUMERIC(30, 8) DEFAULT 0,
  total_withdrawn NUMERIC(30, 8) DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Index for user_id lookups
CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON wallets(user_id);
-- Index for balances queries (GIN for JSONB)
CREATE INDEX IF NOT EXISTS idx_wallets_balances ON wallets USING GIN(balances);
-- Index for pending transfers
CREATE INDEX IF NOT EXISTS idx_wallets_pending ON wallets USING GIN(pending_transfers);

-- Comment: Stores user wallet balances with support for 16+ supported coins
