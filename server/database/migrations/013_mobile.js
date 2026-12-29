import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  let client;
  try {
    client = await dbPool.connect();

    // Registered mobile devices (biometric unlock + push token)
    await client.query(`
      CREATE TABLE IF NOT EXISTS mobile_devices (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        platform VARCHAR(10) NOT NULL CHECK (platform IN ('android','ios')),
        device_token TEXT NOT NULL,
        device_model VARCHAR(120),
        app_version VARCHAR(40),
        biometric_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        push_subscribed BOOLEAN NOT NULL DEFAULT TRUE,
        last_seen_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_mobile_devices_token ON mobile_devices (device_token)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_mobile_devices_user ON mobile_devices (user_id, created_at DESC)
    `);

    // Push / in-app notification inbox
    await client.query(`
      CREATE TABLE IF NOT EXISTS mobile_notifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        device_id INTEGER REFERENCES mobile_devices(id) ON DELETE SET NULL,
        ntype VARCHAR(30) NOT NULL DEFAULT 'info',
        title VARCHAR(160) NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_mobile_notifications_user ON mobile_notifications (user_id, read, created_at DESC)
    `);

    console.log('Mobile device / notification tables initialized');
  } catch (err) {
    console.error('Mobile migration failed:', err);
    throw err;
  } finally {
    if (client) client.release();
  }
};
