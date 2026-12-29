import crypto from 'node:crypto';

export const canonicalDecimal = (value) => {
  const raw = String(value ?? '').trim();
  const match = raw.match(/^(0|[1-9]\d*)(?:\.(\d+))?$/);
  if (!match) throw new Error('Balance values must be non-negative decimal strings');

  const whole = match[1];
  const fraction = (match[2] || '').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
};

export const canonicalizeBalanceVector = (balances = {}) => {
  return Object.keys(balances)
    .map((asset) => asset.trim().toUpperCase())
    .sort()
    .reduce((result, asset) => {
      const sourceKey = Object.keys(balances).find((key) => key.trim().toUpperCase() === asset);
      result[asset] = canonicalDecimal(balances[sourceKey]);
      return result;
    }, {});
};

export const hashLeaf = (userId, balances, salt) => {
  const payload = {
    version: 1,
    userId: String(userId),
    balances: canonicalizeBalanceVector(balances),
    salt: String(salt)
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
};

const hashPair = (left, right) => crypto.createHash('sha256')
  .update(Buffer.concat([Buffer.from(left, 'hex'), Buffer.from(right, 'hex')]))
  .digest('hex');

export const buildMerkleTree = (leafHashes) => {
  if (!Array.isArray(leafHashes) || leafHashes.length === 0) {
    return { root: null, proofs: [] };
  }

  let level = leafHashes.map((hash) => String(hash).toLowerCase());
  const proofs = leafHashes.map(() => []);
  let positions = leafHashes.map((_, index) => index);

  while (level.length > 1) {
    for (let leafIndex = 0; leafIndex < positions.length; leafIndex += 1) {
      const position = positions[leafIndex];
      const siblingPosition = position % 2 === 0
        ? Math.min(position + 1, level.length - 1)
        : position - 1;
      proofs[leafIndex].push({
        hash: level[siblingPosition],
        side: siblingPosition < position ? 'left' : 'right'
      });
      positions[leafIndex] = Math.floor(position / 2);
    }

    const next = [];
    for (let index = 0; index < level.length; index += 2) {
      const left = level[index];
      const right = index + 1 < level.length ? level[index + 1] : left;
      next.push(hashPair(left, right));
    }
    level = next;
  }

  return { root: level[0], proofs };
};

const normalizeForHash = (value) => {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normalizeForHash);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((result, key) => {
      result[key] = normalizeForHash(value[key]);
      return result;
    }, {});
  }
  return value;
};

export const stableStringify = (value) => JSON.stringify(normalizeForHash(value));

export const hashSnapshotArtifact = (artifact) => {
  const payload = {
    version: Number(artifact.schema_version || artifact.version || 1),
    merkle_root: artifact.merkle_root || null,
    liability_totals: artifact.liability_totals || {},
    reserve_totals: artifact.reserve_totals || {},
    reserve_sources: artifact.reserve_sources || [],
    reserve_status: artifact.reserve_status || 'UNVERIFIED',
    solvency_status: artifact.solvency_status || 'INCOMPLETE',
    user_count: Number(artifact.user_count || 0),
    asset_count: Number(artifact.asset_count || 0),
    generated_at: new Date(artifact.generated_at || artifact.created_at).toISOString()
  };
  return crypto.createHash('sha256').update(stableStringify(payload)).digest('hex');
};

export const verifyMerkleProof = (leafHash, proof, expectedRoot) => {
  if (!/^[a-f0-9]{64}$/i.test(String(leafHash)) || !/^[a-f0-9]{64}$/i.test(String(expectedRoot))) {
    return false;
  }
  let node = String(leafHash).toLowerCase();
  for (const step of proof || []) {
    if (!step || !/^[a-f0-9]{64}$/i.test(String(step.hash))) return false;
    if (step.side === 'left') node = hashPair(step.hash, node);
    else if (step.side === 'right') node = hashPair(node, step.hash);
    else return false;
  }
  return node === String(expectedRoot).toLowerCase();
};
