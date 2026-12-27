import defaultPool from '../connections/database.js';

// Automated KYC/AML Compliance Engine — documents and verification history.
export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();
  try {
    // KYC Documents — store user ID proofs, selfies, etc.
    await client.query(`
      CREATE TABLE IF NOT EXISTS kyc_documents (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        doc_type VARCHAR(50) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        file_path VARCHAR(255),
        verified_at TIMESTAMP WITH TIME ZONE,
        metadata JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    // KYC Verification Logs — for AML check audit trails
    await client.query(`
      CREATE TABLE IF NOT EXISTS kyc_verification_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        action VARCHAR(100) NOT NULL,
        result VARCHAR(50),
        score DECIMAL(5, 2),
        details JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_kyc_docs_user ON kyc_documents (user_id)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_kyc_logs_user ON kyc_verification_logs (user_id)
    `);

    console.log('KYC compliance tables initialized');
  } catch (err) {
    console.error('Error initializing KYC compliance tables:', err);
    throw err;
  } finally {
    client.release();
  }
};
