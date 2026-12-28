import defaultPool from '../connections/database.js';

// DEX Liquidity Aggregator (roadmap #20).
// One-click cross-chain swap routing across Uniswap, Curve, and PancakeSwap
// pools:
//   - dex_pools  : aggregated liquidity pool registry with depth and chain
//   - dex_swaps  : swap execution ledger (route, impact, fee, status)

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS dex_pools (
        id SERIAL PRIMARY KEY,
        pool_key VARCHAR(80) UNIQUE NOT NULL,
        dex VARCHAR(30) NOT NULL CHECK (dex IN ('UNISWAP', 'CURVE', 'PANCAKESWAP')),
        chain VARCHAR(30) NOT NULL,
        symbol_a VARCHAR(20) NOT NULL,
        symbol_b VARCHAR(20) NOT NULL,
        reserve_a NUMERIC(24, 8) NOT NULL CHECK (reserve_a > 0),
        reserve_b NUMERIC(24, 8) NOT NULL CHECK (reserve_b > 0),
        fee_bps INTEGER NOT NULL DEFAULT 30 CHECK (fee_bps > 0),
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS dex_swaps (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        dex VARCHAR(30) NOT NULL,
        chain VARCHAR(30) NOT NULL,
        from_symbol VARCHAR(20) NOT NULL,
        to_symbol VARCHAR(20) NOT NULL,
        amount_in NUMERIC(24, 8) NOT NULL CHECK (amount_in > 0),
        amount_out NUMERIC(24, 8) NOT NULL CHECK (amount_out > 0),
        price NUMERIC(24, 8) NOT NULL,
        price_impact_bps NUMERIC(12, 4) NOT NULL DEFAULT 0,
        fee_usdt NUMERIC(24, 2) NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED'
          CHECK (status IN ('COMPLETED', 'FAILED')),
        note VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await client.query(
      `INSERT INTO dex_pools (pool_key, dex, chain, symbol_a, symbol_b, reserve_a, reserve_b, fee_bps)
       VALUES
         ('uniswap:eth:USDT', 'UNISWAP', 'ETH', 'ETH', 'USDT', 1200, 11000000, 30),
         ('uniswap:eth:BTC', 'UNISWAP', 'ETH', 'ETH', 'BTC', 3000, 21000, 30),
         ('curve:USDT:ETH', 'CURVE', 'ETH', 'USDT', 'ETH', 8000000, 85, 4),
         ('curve:USDT:BTC', 'CURVE', 'ETH', 'USDT', 'BTC', 5000000, 410, 4),
         ('pancakeswap:eth:USDT', 'PANCAKESWAP', 'BSC', 'ETH', 'USDT', 600, 5000000, 25),
         ('pancakeswap:eth:BTC', 'PANCAKESWAP', 'BSC', 'ETH', 'BTC', 1500, 10500, 25)
       ON CONFLICT (pool_key) DO NOTHING`
    );
    await client.query(
      `CREATE INDEX IF NOT EXISTS idx_dex_pools_symbols ON dex_pools (symbol_a, symbol_b, enabled)`
    );
    await client.query(
      `CREATE INDEX IF NOT EXISTS idx_dex_swaps_user ON dex_swaps (user_id, created_at)`
    );
    await client.query(
      `CREATE INDEX IF NOT EXISTS idx_dex_swaps_status ON dex_swaps (status)`
    );
    console.log('DEX aggregator tables initialized');
  } catch (err) {
    console.error('Error initializing DEX aggregator tables:', err);
    throw err;
  } finally {
    client.release();
  }
};
