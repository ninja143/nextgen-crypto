import crypto from 'node:crypto';
import defaultPool from '../../database/connections/database.js';
import { buildMerkleTree, canonicalDecimal, hashLeaf, hashSnapshotArtifact, verifyMerkleProof } from './merkle.js';

const DECIMAL_SCALE = 18n;
const DECIMAL_UNIT = 10n ** DECIMAL_SCALE;

const toUnits = (value) => {
  const normalized = canonicalDecimal(value);
  const [whole, fraction = ''] = normalized.split('.');
  if (whole.length > 20 || fraction.length > 18) {
    throw new Error('Balance exceeds NUMERIC(38,18) precision');
  }
  return BigInt(whole) * DECIMAL_UNIT + BigInt(fraction.padEnd(18, '0') || '0');
};

const fromUnits = (value) => {
  const whole = value / DECIMAL_UNIT;
  const fraction = (value % DECIMAL_UNIT).toString().padStart(18, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
};

const addAmount = (left, right) => fromUnits(toUnits(left) + toUnits(right));

const mapTotals = (rows) => rows.reduce((totals, row) => {
  const asset = String(row.asset_code).trim().toUpperCase();
  totals[asset] = addAmount(totals[asset] || '0', row.balance);
  return totals;
}, {});

export const buildAndPersistPorSnapshot = async (poolArg = defaultPool, createdBy = null) => {
  const client = await poolArg.connect();

  try {
    await client.query('BEGIN');

    const { rows: users } = await client.query('SELECT id FROM users ORDER BY id');
    const { rows: liabilityRows } = await client.query(
      `SELECT user_id, asset_code, SUM(balance)::numeric(38,18)::text AS balance
       FROM (
         SELECT w.user_id,
                UPPER(entry.key) AS asset_code,
                entry.value::numeric AS balance
         FROM wallets w
         CROSS JOIN LATERAL jsonb_each_text(COALESCE(w.balances, '{}'::jsonb)) AS entry
         UNION ALL
         SELECT s.user_id,
                UPPER(s.coin) AS asset_code,
                (s.amount::numeric + COALESCE(s.accumulated_reward, 0)::numeric) AS balance
         FROM user_stakes s
         WHERE s.status = 'active'
         UNION ALL
         SELECT t.user_id,
                UPPER(t.coin) AS asset_code,
                t.amount::numeric AS balance
         FROM transactions t
         WHERE t.type = 'WITHDRAWAL'
           AND t.status = 'PENDING'
           AND t.metadata->>'funds_reserved' = 'true'
       ) AS obligations
       GROUP BY user_id, asset_code
       ORDER BY user_id, asset_code`
    );

    const { rows: reserveRows } = await client.query(
      `SELECT DISTINCT ON (asset_code, chain_id, wallet_address)
              asset_code, chain_id, wallet_address, balance::numeric(38,18)::text AS balance,
              block_number, observed_at, source, evidence_uri
       FROM por_reserve_observations
       WHERE verification_status = 'CONFIRMED'
         AND observed_at >= NOW() - INTERVAL '24 hours'
       ORDER BY asset_code, chain_id, wallet_address, observed_at DESC, id DESC`
    );

    const balancesByUser = new Map(users.map(({ id }) => [Number(id), {}]));
    for (const row of liabilityRows) {
      const userId = Number(row.user_id);
      if (!balancesByUser.has(userId)) balancesByUser.set(userId, {});
      balancesByUser.get(userId)[String(row.asset_code).toUpperCase()] = canonicalDecimal(row.balance);
    }

    const leaves = [...balancesByUser.entries()].map(([userId, balanceVector], leafIndex) => {
      const salt = crypto.randomBytes(32).toString('hex');
      return {
        userId,
        leafIndex,
        balanceVector,
        salt,
        commitment: hashLeaf(userId, balanceVector, salt)
      };
    });

    const tree = buildMerkleTree(leaves.map((leaf) => leaf.commitment));
    const liabilityTotals = mapTotals(liabilityRows);
    const reserveTotals = mapTotals(reserveRows);
    const hasReserveEvidence = reserveRows.length > 0;
    // Observations alone do not prove complete control of all reserve addresses.
    // Keep the public solvency state incomplete until a full source-coverage attestation exists.
    const reserveStatus = !hasReserveEvidence ? 'UNVERIFIED' : 'PARTIALLY_VERIFIED';
    const solvencyStatus = 'INCOMPLETE';

    const reserveSources = reserveRows.map((row) => ({
      asset_code: String(row.asset_code).toUpperCase(),
      chain_id: row.chain_id,
      wallet_address: row.wallet_address,
      balance: canonicalDecimal(row.balance),
      block_number: row.block_number,
      observed_at: row.observed_at,
      source: row.source,
      evidence_uri: row.evidence_uri
    }));

    const createdAt = new Date().toISOString();
    const checksumPayload = {
      schema_version: 1,
      merkle_root: tree.root,
      liability_totals: liabilityTotals,
      reserve_totals: reserveTotals,
      reserve_sources: reserveSources,
      reserve_status: reserveStatus,
      solvency_status: solvencyStatus,
      user_count: leaves.length,
      asset_count: Object.keys(liabilityTotals).length,
      generated_at: createdAt
    };
    const checksum = hashSnapshotArtifact(checksumPayload);

    const { rows: [snapshot] } = await client.query(
      `INSERT INTO por_snapshots
         (merkle_root, snapshot_checksum, liability_totals, reserve_totals, reserve_sources,
          reserve_status, solvency_status, user_count, asset_count, created_by, created_at)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6, $7, $8, $9, $10, $11)
       RETURNING id, merkle_root, snapshot_checksum, liability_totals, reserve_totals,
                 reserve_sources, reserve_status, solvency_status, user_count, asset_count, created_at`,
      [
        tree.root,
        checksum,
        JSON.stringify(liabilityTotals),
        JSON.stringify(reserveTotals),
        JSON.stringify(reserveSources),
        reserveStatus,
        solvencyStatus,
        leaves.length,
        Object.keys(liabilityTotals).length,
        createdBy,
        createdAt
      ]
    );

    for (const leaf of leaves) {
      await client.query(
        `INSERT INTO por_snapshot_leaves
           (snapshot_id, user_id, leaf_index, balance_vector, salt, commitment)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6)`,
        [snapshot.id, leaf.userId, leaf.leafIndex, JSON.stringify(leaf.balanceVector), leaf.salt, leaf.commitment]
      );
    }

    await client.query('COMMIT');
    return snapshot;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }
};

export const getLatestPorSnapshot = async (poolArg = defaultPool, snapshotId = null) => {
  const result = snapshotId
    ? await poolArg.query('SELECT * FROM por_snapshots WHERE id = $1', [snapshotId])
    : await poolArg.query('SELECT * FROM por_snapshots ORDER BY created_at DESC, id DESC LIMIT 1');
  return result.rows[0] || null;
};

export const getUserPorProof = async (userId, poolArg = defaultPool, snapshotId = null) => {
  const snapshot = await getLatestPorSnapshot(poolArg, snapshotId);
  if (!snapshot) return null;

  const { rows: [leaf] } = await poolArg.query(
    `SELECT user_id, leaf_index, balance_vector, salt, commitment
     FROM por_snapshot_leaves
     WHERE snapshot_id = $1 AND user_id = $2`,
    [snapshot.id, userId]
  );
  if (!leaf) return null;

  const { rows: commitments } = await poolArg.query(
    `SELECT commitment FROM por_snapshot_leaves
     WHERE snapshot_id = $1 ORDER BY leaf_index`,
    [snapshot.id]
  );
  const tree = buildMerkleTree(commitments.map((row) => row.commitment));
  const proof = tree.proofs[Number(leaf.leaf_index)] || [];
  const computedLeaf = hashLeaf(leaf.user_id, leaf.balance_vector, leaf.salt);
  const valid = computedLeaf === leaf.commitment
    && verifyMerkleProof(computedLeaf, proof, snapshot.merkle_root);

  return {
    snapshot_id: String(snapshot.id),
    user_id: Number(leaf.user_id),
    balance_vector: leaf.balance_vector,
    salt: leaf.salt,
    commitment: leaf.commitment,
    merkle_root: snapshot.merkle_root,
    proof,
    valid,
    snapshot_checksum: snapshot.snapshot_checksum,
    reserve_status: snapshot.reserve_status,
    solvency_status: snapshot.solvency_status,
    liability_totals: snapshot.liability_totals,
    reserve_totals: snapshot.reserve_totals,
    reserve_sources: snapshot.reserve_sources,
    user_count: snapshot.user_count,
    asset_count: snapshot.asset_count,
    generated_at: snapshot.created_at,
    created_at: snapshot.created_at
  };
};

export const getPorHistoryForUser = async (userId, poolArg = defaultPool, limit = 50) => {
  const { rows } = await poolArg.query(
    `SELECT s.id AS snapshot_id, s.merkle_root, s.snapshot_checksum,
            s.reserve_status, s.solvency_status, s.created_at, l.commitment
     FROM por_snapshot_leaves l
     JOIN por_snapshots s ON s.id = l.snapshot_id
     WHERE l.user_id = $1
     ORDER BY s.created_at DESC, s.id DESC
     LIMIT $2`,
    [userId, limit]
  );
  return rows;
};

export const getPorPublicArtifact = (snapshot) => ({
  schema_version: 1,
  snapshot_id: String(snapshot.id),
  merkle_root: snapshot.merkle_root,
  snapshot_checksum: snapshot.snapshot_checksum,
  liability_totals: snapshot.liability_totals,
  reserve_totals: snapshot.reserve_totals,
  reserve_sources: snapshot.reserve_sources,
  reserve_status: snapshot.reserve_status,
  solvency_status: snapshot.solvency_status,
  user_count: snapshot.user_count,
  asset_count: snapshot.asset_count,
  generated_at: snapshot.created_at,
  coverage_note: 'Reserve observations are partial evidence only. Full reserve source coverage and independent attestation are not configured; solvency is therefore INCOMPLETE.'
});

export const porInternals = { toUnits, fromUnits, addAmount, mapTotals };
