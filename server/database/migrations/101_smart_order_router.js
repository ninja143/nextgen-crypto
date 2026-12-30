import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();

  try {
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS router_orders (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        client_order_id VARCHAR(128) NOT NULL,
        request_hash CHAR(64) NOT NULL,
        symbol VARCHAR(20) NOT NULL,
        side VARCHAR(4) NOT NULL CHECK (side IN ('BUY', 'SELL')),
        quantity NUMERIC(30, 8) NOT NULL CHECK (quantity > 0),
        status VARCHAR(24) NOT NULL DEFAULT 'PREVIEWED'
          CHECK (status IN ('PREVIEWED', 'SUBMITTED', 'ACCEPTED', 'PARTIALLY_FILLED', 'FILLED', 'REJECTED', 'CANCELLED', 'EXPIRED')),
        selected_venue VARCHAR(100) NOT NULL,
        quote_snapshot JSONB NOT NULL,
        decision JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, client_order_id)
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_router_orders_user_created
      ON router_orders (user_id, created_at DESC)
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_router_orders_status_created
      ON router_orders (status, created_at DESC)
    `);

    await client.query('COMMIT');
    console.log('Smart router order preview table initialized');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Smart router migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
};
