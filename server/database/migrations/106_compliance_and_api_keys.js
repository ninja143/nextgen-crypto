import defaultPool from '../connections/database.js';

export const up = async (poolArg) => {
  const dbPool = poolArg || defaultPool;
  const client = await dbPool.connect();

  try {
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE api_keys
      ALTER COLUMN secret_key DROP NOT NULL,
      ADD COLUMN IF NOT EXISTS secret_key_hash VARCHAR(64),
      ADD COLUMN IF NOT EXISTS secret_prefix VARCHAR(24),
      ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS last_rotated_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS last_used_ip INET,
      ADD COLUMN IF NOT EXISTS rate_limit_per_minute INTEGER NOT NULL DEFAULT 60
        CHECK (rate_limit_per_minute BETWEEN 1 AND 10000)
    `);

    // Remove legacy plaintext secrets and disable those keys until the owner rotates them.
    await client.query(`
      UPDATE api_keys
      SET secret_key = NULL,
          is_active = CASE WHEN secret_key_hash IS NULL THEN FALSE ELSE is_active END,
          revoked_at = CASE WHEN secret_key_hash IS NULL THEN COALESCE(revoked_at, NOW()) ELSE revoked_at END
      WHERE secret_key IS NOT NULL
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_api_keys_user_active
      ON api_keys (user_id, is_active, created_at DESC)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS api_key_usage_windows (
        api_key_id INTEGER NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
        window_start TIMESTAMPTZ NOT NULL,
        request_count INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (api_key_id, window_start)
      )
    `);

    await client.query(`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS compliance_tier VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (compliance_tier IN ('pending', 'basic', 'verified', 'institutional'))
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS kyc_submissions (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider VARCHAR(40) NOT NULL DEFAULT 'mock',
        external_reference VARCHAR(120) NOT NULL UNIQUE,
        requested_tier VARCHAR(20) NOT NULL DEFAULT 'basic'
          CHECK (requested_tier IN ('basic', 'verified', 'institutional')),
        status VARCHAR(24) NOT NULL DEFAULT 'PENDING_REVIEW'
          CHECK (status IN ('PENDING_REVIEW', 'NEEDS_REVIEW', 'VERIFIED', 'REJECTED')),
        document_types TEXT[] NOT NULL DEFAULT '{}',
        provider_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        reviewer_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        review_note TEXT,
        submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      ALTER TABLE kyc_documents
      ADD COLUMN IF NOT EXISTS submission_id BIGINT REFERENCES kyc_submissions(id) ON DELETE SET NULL
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_kyc_documents_submission
      ON kyc_documents (submission_id)
    `);

    await client.query(`
      ALTER TABLE transactions
      DROP CONSTRAINT IF EXISTS transactions_status_check
    `);
    await client.query(`
      ALTER TABLE transactions
      ADD CONSTRAINT transactions_status_check
      CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED', 'CANCELLED', 'REJECTED'))
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_kyc_submissions_user
      ON kyc_submissions (user_id, submitted_at DESC)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS aml_cases (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
        risk_level VARCHAR(12) NOT NULL CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH')),
        reason_codes TEXT[] NOT NULL DEFAULT '{}',
        status VARCHAR(20) NOT NULL DEFAULT 'OPEN'
          CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'CLOSED', 'ESCALATED')),
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
        resolution_note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        closed_at TIMESTAMPTZ
      )
    `);

    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_aml_cases_user_created
      ON aml_cases (user_id, created_at DESC)
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_aml_cases_status
      ON aml_cases (status, risk_level, created_at DESC)
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS travel_rule_messages (
        id BIGSERIAL PRIMARY KEY,
        transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE RESTRICT,
        provider VARCHAR(60) NOT NULL DEFAULT 'manual',
        jurisdiction VARCHAR(8),
        status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
          CHECK (status IN ('DRAFT', 'READY', 'TRANSMITTED', 'FAILED')),
        originator JSONB NOT NULL DEFAULT '{}'::jsonb,
        beneficiary JSONB NOT NULL DEFAULT '{}'::jsonb,
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        provider_reference VARCHAR(160),
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        transmitted_at TIMESTAMPTZ
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS kyc_tier_policies (
        tier VARCHAR(20) PRIMARY KEY
          CHECK (tier IN ('pending', 'basic', 'verified', 'institutional')),
        daily_withdrawal_limits JSONB NOT NULL DEFAULT '{}'::jsonb,
        max_asset_values JSONB NOT NULL DEFAULT '{}'::jsonb,
        max_leverage NUMERIC(8, 4) NOT NULL DEFAULT 0 CHECK (max_leverage >= 0),
        is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        policy_version INTEGER NOT NULL DEFAULT 1,
        updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await client.query(`
      INSERT INTO kyc_tier_policies (tier, daily_withdrawal_limits, max_asset_values, max_leverage, is_enabled)
      VALUES
        ('pending', '{}'::jsonb, '{}'::jsonb, 0, FALSE),
        ('basic', '{}'::jsonb, '{}'::jsonb, 0, FALSE),
        ('verified', '{}'::jsonb, '{}'::jsonb, 0, FALSE),
        ('institutional', '{}'::jsonb, '{}'::jsonb, 0, FALSE)
      ON CONFLICT (tier) DO NOTHING
    `);

    await client.query('COMMIT');
    console.log('Phase 4 compliance and institutional API tables initialized');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Phase 4 compliance/API migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
};
