import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  let client;
  try {
    client = await dbPool.connect();

    // Parent algo orders — TWAP / VWAP execution plans
    await client.query(`
      CREATE TABLE IF NOT EXISTS algo_orders (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        pair VARCHAR(20) NOT NULL,
        side VARCHAR(8) NOT NULL CHECK (side IN ('BUY','SELL')),
        strategy VARCHAR(10) NOT NULL CHECK (strategy IN ('TWAP','VWAP')),
        total_quantity NUMERIC(30, 8) NOT NULL,
        slices INT NOT NULL CHECK (slices >= 2 AND slices <= 50),
        interval_sec INT NOT NULL CHECK (interval_sec >= 2 AND interval_sec <= 3600),
        limit_price NUMERIC(30, 8),
        status VARCHAR(12) NOT NULL DEFAULT 'RUNNING'
          CHECK (status IN ('RUNNING','COMPLETED','CANCELLED')),
        filled_quantity NUMERIC(30, 8) NOT NULL DEFAULT 0,
        total_notional NUMERIC(30, 2) NOT NULL DEFAULT 0,
        total_fee NUMERIC(30, 2) NOT NULL DEFAULT 0,
        avg_price NUMERIC(30, 8),
        next_slice_at TIMESTAMPTZ,
        last_slice_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_algo_orders_user ON algo_orders (user_id, created_at DESC)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_algo_orders_status ON algo_orders (status)
    `);

    // Slice execution ledger
    await client.query(`
      CREATE TABLE IF NOT EXISTS algo_slices (
        id SERIAL PRIMARY KEY,
        algo_order_id INTEGER NOT NULL REFERENCES algo_orders(id) ON DELETE CASCADE,
        slice_number INT NOT NULL,
        quantity NUMERIC(30, 8) NOT NULL,
        execution_price NUMERIC(30, 8),
        notional_usdt NUMERIC(30, 2),
        fee_usdt NUMERIC(30, 2),
        status VARCHAR(10) NOT NULL DEFAULT 'PENDING'
          CHECK (status IN ('PENDING','FILLED','FAILED','CANCELLED')),
        note VARCHAR(300),
        filled_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_algo_slices_order ON algo_slices (algo_order_id, slice_number)
    `);

    console.log('Algo TWAP/VWAP execution tables initialized');
  } catch (err) {
    console.error('Algo migration failed:', err);
    throw err;
  } finally {
    if (client) client.release();
  }
};
