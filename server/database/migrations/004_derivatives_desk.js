import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS derivatives_accounts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        balances JSONB DEFAULT '{"USDT": 10000}'::jsonb NOT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS derivatives_positions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type VARCHAR(20) NOT NULL CHECK (type IN ('perpetual', 'option')),
        symbol VARCHAR(20) NOT NULL,
        side VARCHAR(10) NOT NULL CHECK (side IN ('long', 'short', 'call', 'put')),
        entry_price NUMERIC(20, 8) NOT NULL,
        quantity NUMERIC(20, 8) NOT NULL,
        leverage INTEGER NOT NULL DEFAULT 1,
        strike NUMERIC(20, 8),
        expiry TIMESTAMP WITH TIME ZONE,
        open_margin NUMERIC(20, 8) NOT NULL DEFAULT 0,
        realized_pnl NUMERIC(20, 8) NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'liquidated')),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        closed_at TIMESTAMP WITH TIME ZONE
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS derivatives_settlements (
        id SERIAL PRIMARY KEY,
        position_id INTEGER NOT NULL REFERENCES derivatives_positions(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        action VARCHAR(20) NOT NULL CHECK (action IN ('open', 'close', 'liquidate')),
        price NUMERIC(20, 8),
        pnl NUMERIC(20, 8),
        details JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_deriv_pos_user ON derivatives_positions (user_id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_deriv_sett_user ON derivatives_settlements (user_id)`);
    console.log('Derivatives trading desk tables initialized');
  } catch (err) {
    console.error('Error initializing derivatives tables:', err);
    throw err;
  } finally {
    client.release();
  }
};
