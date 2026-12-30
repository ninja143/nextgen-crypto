#!/usr/bin/env node
import fs from 'node:fs';
import { hashLeaf, hashSnapshotArtifact, verifyMerkleProof } from '../server/services/proofOfReserves/merkle.js';

const filePath = process.argv[2];
if (!filePath) {
  process.stderr.write('Usage: node scripts/verify-por-proof.js <proof.json>\n');
  process.exitCode = 2;
} else {
  try {
    const proof = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const computedLeaf = hashLeaf(proof.user_id, proof.balance_vector, proof.salt);
    const leafMatches = computedLeaf === proof.commitment;
    const inclusionValid = leafMatches
      && verifyMerkleProof(computedLeaf, proof.proof, proof.merkle_root);
    const snapshotChecksumValid = hashSnapshotArtifact(proof) === proof.snapshot_checksum;

    const result = {
      valid: inclusionValid,
      snapshot_id: proof.snapshot_id,
      user_id: proof.user_id,
      leaf_matches: leafMatches,
      merkle_inclusion_valid: inclusionValid,
      snapshot_checksum_valid: snapshotChecksumValid,
      solvency_status: proof.solvency_status,
      reserve_status: proof.reserve_status,
      note: 'This verifies liability inclusion in the published Merkle root. It does not prove control of external reserve assets.'
    };

    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!inclusionValid || !snapshotChecksumValid) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`Unable to verify proof: ${error.message}\n`);
    process.exitCode = 1;
  }
}
