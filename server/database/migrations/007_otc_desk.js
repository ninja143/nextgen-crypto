import defaultPool from '../connections/database.js';

// OTC Trading Desk & Block Trades (roadmap #19).
// Zero-slippage over-the-counter execution for high-net-worth users:
//   - otc_orders     : block-trade orders with optional limit price and
//                      captured zero-slippage reference price
//   - otc_executions : settlement ledger (price, fee, status, audit note)

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS otc_orders (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        side VARCHAR(8) NOT NULL CHECK (side IN ('BUY', 'SELL')),
        symbol VARCHAR(20) NOT NULL,
        quantity NUMERIC(24, 8) NOT NULL CHECK (quantity > 0),
        limit_price NUMERIC(24, 8),
        reference_price NUMERIC(24, 8) NOT NULL,
        notional_usdt NUMERIC(24, 2) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
          CHECK (status IN ('PENDING', 'FILLED', 'CANCELLED')),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS otc_executions (
        id SERIAL PRIMARY KEY,
        order_id INTEGER NOT NULL REFERENCES otc_orders(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        symbol VARCHAR(20) NOT NULL,
        side VARCHAR(8) NOT NULL CHECK (side IN ('BUY', 'SELL')),
        quantity NUMERIC(24, 8) NOT NULL,
        execution_price NUMERIC(24, 8) NOT NULL,
        notional_usdt NUMERIC(24, 2) NOT NULL,
        fee_usdt NUMERIC(24, 2) NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED'
          CHECK (status IN ('COMPLETED', 'FAILED')),
        note VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_otc_orders_user ON otc_orders (user_id, status)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_otc_orders_status ON otc_orders (status)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_otc_executions_order ON otc_executions (order_id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_otc_executions_user ON otc_executions (user_id)`);
    console.log('OTC desk tables initialized');
  } catch (err) {
    console.error('Error initializing OTC desk tables:', err);
    throw err;
  } finally {
    client.release();
  }
};
