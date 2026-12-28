import defaultPool from '../connections/database.js';

// Copy-trading leader profiles are served from an in-memory seed roster
// (same convention as the liquidity router). We only persist the
// per-user follow relationships and the copied trades they produce.

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS copy_follows (
        id SERIAL PRIMARY KEY,
        follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        leader_id INTEGER NOT NULL,
        leader_name VARCHAR(100) NOT NULL,
        allocation_usdt NUMERIC(20, 8) NOT NULL,
        max_drawdown_limit_pct NUMERIC(10, 4) NOT NULL DEFAULT 25,
        status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'stopped')),
        realized_pnl_usdt NUMERIC(20, 8) NOT NULL DEFAULT 0,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        UNIQUE (follower_id, leader_id)
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS copied_trades (
        id SERIAL PRIMARY KEY,
        follow_id INTEGER NOT NULL REFERENCES copy_follows(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        leader_trade_id VARCHAR(50) NOT NULL,
        symbol VARCHAR(20) NOT NULL,
        side VARCHAR(10) NOT NULL CHECK (side IN ('BUY', 'SELL')),
        leader_price NUMERIC(20, 8) NOT NULL,
        copied_price NUMERIC(20, 8) NOT NULL,
        leader_quantity NUMERIC(20, 8) NOT NULL,
        copied_quantity NUMERIC(20, 8) NOT NULL,
        allocation_ratio NUMERIC(10, 6) NOT NULL DEFAULT 0,
        pnl_usdt NUMERIC(20, 8) NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        closed_at TIMESTAMP WITH TIME ZONE
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_copy_follows_follower ON copy_follows (follower_id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_copied_trades_user ON copied_trades (user_id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_copied_trades_follow ON copied_trades (follow_id)`);
    console.log('Copy trading tables initialized');
  } catch (err) {
    console.error('Error initializing copy trading tables:', err);
    throw err;
  } finally {
    client.release();
  }
};
