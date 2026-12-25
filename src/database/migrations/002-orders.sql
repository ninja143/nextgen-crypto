-- Orders table migration
-- Run: psql -U postgres -d nextgen_crypto -f 002-orders.sql

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  symbol VARCHAR(50) NOT NULL,
  side VARCHAR(10) NOT NULL CHECK (side IN ('BUY', 'SELL')),
  order_type VARCHAR(20) NOT NULL CHECK (order_type IN ('LIMIT', 'MARKET', 'STOP', 'STOP_LIMIT', 'OCO', 'TRAILING_STOP')),
  price DECIMAL(18, 8),
  original_quantity DECIMAL(18, 8) NOT NULL,
  remaining_quantity DECIMAL(18, 8) DEFAULT 0,
  filled_quantity DECIMAL(18, 8) DEFAULT 0,
  average_price DECIMAL(18, 8) DEFAULT 0,
  time_in_force VARCHAR(10) CHECK (time_in_force IN ('GTC', 'IOC', 'FOK', 'DAY')),
  status VARCHAR(20) DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'NEW', 'PARTIALLY_FILLED', 'FULLY_FILLED', 'CANCELLED', 'REJECTED', 'EXPIRED')),
  post_only BOOLEAN DEFAULT FALSE,
  oco_partner_order_id INTEGER REFERENCES orders(id),
  trigger_price DECIMAL(18, 8),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create indexes
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_symbol ON orders(symbol);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);

-- Trigger for updated_at
CREATE OR REPLACE FUNCTION update_orders_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_orders_timestamp_trigger
BEFORE UPDATE ON orders
FOR EACH ROW
EXECUTE FUNCTION update_orders_timestamp();
