-- Migration: Create orders table
-- This table stores order book data for the matching engine

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol VARCHAR(20) NOT NULL,
  side VARCHAR(10) NOT NULL CHECK (side IN ('buy', 'sell')),
  order_type VARCHAR(20) NOT NULL CHECK (order_type IN ('limit', 'market', 'stop', 'stop-limit', 'oco', 'trailing-stop')),
  price NUMERIC(30, 8),
  original_quantity NUMERIC(30, 8) NOT NULL,
  remaining_quantity NUMERIC(30, 8) NOT NULL DEFAULT 0,
  filled_quantity NUMERIC(30, 8) NOT NULL DEFAULT 0,
  average_price NUMERIC(30, 8) DEFAULT 0,
  time_in_force VARCHAR(10) NOT NULL DEFAULT 'gtc' CHECK (time_in_force IN ('gtc', 'ioct', 'fok', 'day')),
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'new', 'partially_filled', 'fully_filled', 'cancelled', 'rejected', 'expired')),
  post_only BOOLEAN DEFAULT FALSE,
  oco_partner_order_id INTEGER REFERENCES orders(id),
  trigger_price NUMERIC(30, 8),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Index for user_id lookups
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
-- Index for symbol lookups
CREATE INDEX IF NOT EXISTS idx_orders_symbol ON orders(symbol);
-- Index for status lookups
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
-- Index for time_in_force lookups
CREATE INDEX IF NOT EXISTS idx_orders_time_in_force ON orders(time_in_force);
-- Index for active orders queries
CREATE INDEX IF NOT EXISTS idx_orders_active ON orders(user_id, status) WHERE status IN ('pending', 'new', 'partially_filled');
-- Index for OCO partner lookups
CREATE INDEX IF NOT EXISTS idx_orders_oco_partner ON orders(oco_partner_order_id);

-- Comment: Core orders table for the hybrid CEX-DEX matching engine
