import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  let client;
  try {
    client = await dbPool.connect();

    // Competitions table — volume tournaments
    await client.query(`
      CREATE TABLE IF NOT EXISTS competitions (
        id SERIAL PRIMARY KEY,
        name VARCHAR(120) UNIQUE NOT NULL,
        volume_target_usdt NUMERIC(24, 2) NOT NULL DEFAULT 0,
        prize_pool_usdt NUMERIC(24, 2) NOT NULL DEFAULT 0,
        start_at TIMESTAMPTZ NOT NULL,
        end_at TIMESTAMPTZ NOT NULL,
        status VARCHAR(15) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SETTLED')),
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Competition entries table — one row per (competition, user)
    await client.query(`
      CREATE TABLE IF NOT EXISTS competition_entries (
        id SERIAL PRIMARY KEY,
        competition_id INTEGER NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        volume_usdt NUMERIC(24, 2) NOT NULL DEFAULT 0,
        rank INTEGER,
        points INTEGER NOT NULL DEFAULT 0,
        status VARCHAR(15) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'AWARDED')),
        joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (competition_id, user_id)
      )
    `);

    // User badges table — earned achievement records
    await client.query(`
      CREATE TABLE IF NOT EXISTS user_badges (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        badge_key VARCHAR(60) NOT NULL,
        earned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, badge_key)
      )
    `);

    // Seed tournaments
    const now = Date.now();
    const day = 86400000;
    const seeds = [
      {
        name: 'Weekly Volume Sprint',
        target: 50000,
        prize: 500,
        start: new Date(now - day * 1).toISOString(),
        end: new Date(now + day * 6).toISOString(),
        status: 'OPEN'
      },
      {
        name: 'Mega Liquidity Cup',
        target: 500000,
        prize: 2500,
        start: new Date(now - day * 3).toISOString(),
        end: new Date(now + day * 13).toISOString(),
        status: 'OPEN'
      },
      {
        name: 'Genesis Traders Cup',
        target: 100000,
        prize: 1000,
        start: new Date(now - day * 14).toISOString(),
        end: new Date(now - day * 7).toISOString(),
        status: 'SETTLED'
      }
    ];
    for (const s of seeds) {
      await client.query(
        `INSERT INTO competitions (name, volume_target_usdt, prize_pool_usdt, start_at, end_at, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
         ON CONFLICT (name) DO NOTHING`,
        [s.name, s.target, s.prize, s.start, s.end, s.status]
      );
    }

    // Indexes
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_competition_entries_rank ON competition_entries (competition_id, volume_usdt DESC)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_competition_entries_user ON competition_entries (user_id, updated_at DESC)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_user_badges_user ON user_badges (user_id, badge_key)
    `);

    console.log('Gamification competition tables initialized');
  } catch (err) {
    console.error('Gamification competition migration failed:', err);
    throw err;
  } finally {
    if (client) client.release();
  }
};
