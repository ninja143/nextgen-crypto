import defaultPool from '../connections/database.js';

/**
 * Durable internal spot order book. This schema is deliberately separate from
 * legacy orders/trades until the new lifecycle has completed integration tests.
 */
export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS exchange_order_books (
        pair VARCHAR(30) PRIMARY KEY,
        sequence BIGINT NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS exchange_orders (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        client_order_id VARCHAR(128) NOT NULL,
        pair VARCHAR(30) NOT NULL,
        side VARCHAR(4) NOT NULL CHECK (side IN ('BUY', 'SELL')),
        order_type VARCHAR(8) NOT NULL CHECK (order_type IN ('LIMIT', 'MARKET')),
        time_in_force VARCHAR(3) NOT NULL CHECK (time_in_force IN ('GTC', 'IOC', 'FOK')),
        price NUMERIC(30, 8),
        original_quantity NUMERIC(30, 8) NOT NULL CHECK (original_quantity > 0),
        remaining_quantity NUMERIC(30, 8) NOT NULL CHECK (remaining_quantity >= 0),
        filled_quantity NUMERIC(30, 8) NOT NULL DEFAULT 0 CHECK (filled_quantity >= 0),
        status VARCHAR(24) NOT NULL CHECK (status IN ('OPEN', 'PARTIALLY_FILLED', 'FILLED', 'PARTIALLY_FILLED_CANCELLED', 'CANCELLED', 'REJECTED')),
        sequence BIGINT NOT NULL,
        request_hash CHAR(64) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, client_order_id),
        CHECK (filled_quantity + remaining_quantity = original_quantity),
        CHECK ((order_type = 'MARKET' AND price IS NULL) OR (order_type = 'LIMIT' AND price > 0))
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_exchange_orders_book_priority
      ON exchange_orders (pair, side, price, sequence)
      WHERE status IN ('OPEN', 'PARTIALLY_FILLED') AND remaining_quantity > 0
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_exchange_orders_user_created
      ON exchange_orders (user_id, created_at DESC)
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS exchange_fills (
        id BIGSERIAL PRIMARY KEY,
        pair VARCHAR(30) NOT NULL,
        maker_order_id BIGINT NOT NULL REFERENCES exchange_orders(id),
        taker_order_id BIGINT NOT NULL REFERENCES exchange_orders(id),
        maker_user_id INTEGER NOT NULL REFERENCES users(id),
        taker_user_id INTEGER NOT NULL REFERENCES users(id),
        price NUMERIC(30, 8) NOT NULL CHECK (price > 0),
        quantity NUMERIC(30, 8) NOT NULL CHECK (quantity > 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CHECK (maker_order_id <> taker_order_id),
        CHECK (maker_user_id <> taker_user_id),
        UNIQUE (maker_order_id, taker_order_id)
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_exchange_fills_pair_created
      ON exchange_fills (pair, created_at DESC)
    `);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};
