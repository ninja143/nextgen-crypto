import defaultPool from '../connections/database.js';

// Multi-Signature Custody — vaults, signers, and custody proposals.
// A vault holds N signers; proposals (e.g. custody transfers) only
// execute once threshold distinct signers have signed.
export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();
  try {
    // Vaults — the custody safe itself
    await client.query(`
      CREATE TABLE IF NOT EXISTS multi_sig_vaults (
        id SERIAL PRIMARY KEY,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(100) NOT NULL,
        threshold INTEGER NOT NULL CHECK (threshold >= 1 AND threshold <= 10),
        status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    // Signers — users authorized to co-sign vault proposals
    await client.query(`
      CREATE TABLE IF NOT EXISTS multi_sig_signers (
        id SERIAL PRIMARY KEY,
        vault_id INTEGER NOT NULL REFERENCES multi_sig_vaults(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        label VARCHAR(100),
        added_by INTEGER NOT NULL REFERENCES users(id),
        added_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        UNIQUE (vault_id, user_id)
      )
    `);

    // Proposals — custody actions awaiting threshold signatures
    await client.query(`
      CREATE TABLE IF NOT EXISTS multi_sig_proposals (
        id SERIAL PRIMARY KEY,
        vault_id INTEGER NOT NULL REFERENCES multi_sig_vaults(id) ON DELETE CASCADE,
        initiator_id INTEGER NOT NULL REFERENCES users(id),
        coin VARCHAR(20) NOT NULL CHECK (coin IN ('USDT', 'BTC', 'ETH')),
        amount DECIMAL(18, 8) NOT NULL CHECK (amount > 0),
        destination VARCHAR(128),
        description VARCHAR(255),
        status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'executed', 'rejected', 'canceled')),
        signatures JSONB NOT NULL DEFAULT '[]'::jsonb,
        signed_count INTEGER NOT NULL DEFAULT 0,
        executed_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_multi_sig_signers_vault ON multi_sig_signers (vault_id)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_multi_sig_proposals_vault ON multi_sig_proposals (vault_id, status)
    `);

    console.log('Multi-sig custody tables initialized');
  } catch (err) {
    console.error('Error initializing multi-sig custody tables:', err);
    throw err;
  } finally {
    client.release();
  }
};
