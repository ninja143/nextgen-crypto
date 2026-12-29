import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMerkleTree, canonicalizeBalanceVector, hashLeaf, verifyMerkleProof } from './merkle.js';

const leaves = ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64), 'd'.repeat(64)];

test('builds and verifies proofs for an even-sized tree', () => {
  const tree = buildMerkleTree(leaves);
  leaves.forEach((leaf, index) => {
    assert.equal(verifyMerkleProof(leaf, tree.proofs[index], tree.root), true);
  });
});

test('builds and verifies proofs for an odd-sized tree with a duplicated final node', () => {
  const tree = buildMerkleTree(leaves.slice(0, 3));
  leaves.slice(0, 3).forEach((leaf, index) => {
    assert.equal(verifyMerkleProof(leaf, tree.proofs[index], tree.root), true);
  });
});

test('returns a valid root for a single-leaf tree', () => {
  const tree = buildMerkleTree([leaves[0]]);
  assert.equal(tree.root, leaves[0]);
  assert.deepEqual(tree.proofs, [[]]);
  assert.equal(verifyMerkleProof(leaves[0], [], tree.root), true);
});

test('rejects tampered leaves and invalid proof directions', () => {
  const tree = buildMerkleTree(leaves.slice(0, 3));
  assert.equal(verifyMerkleProof('f'.repeat(64), tree.proofs[0], tree.root), false);
  assert.equal(verifyMerkleProof(leaves[0], [{ hash: leaves[1], side: 'middle' }], tree.root), false);
});

test('canonicalizes asset order and decimal representation', () => {
  assert.deepEqual(
    canonicalizeBalanceVector({ usdt: '10.00000000', BTC: '0.01000000' }),
    { BTC: '0.01', USDT: '10' }
  );
  assert.equal(
    hashLeaf(7, { USDT: '10.0', BTC: '0.01' }, 'salt'),
    hashLeaf(7, { BTC: '0.010000', USDT: '10.000' }, 'salt')
  );
});
