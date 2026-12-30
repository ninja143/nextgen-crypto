// ZKP Proof of Reserves (PoR 2.0) — frontend verification page
// Users verify 1:1 asset backing via Merkle tree inclusion proofs.

import { useEffect, useState, useCallback } from 'react';
import {
  Box,
  Container,
  Typography,
  Card,
  CardContent,
  CardHeader,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Alert,
  Chip,
  Paper
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';
import useAuth from '../hooks/useAuth';

const solvencyStatusColor = (status) => {
  if (status === 'SOLVENT') return 'success';
  if (status === 'UNDERCOLLATERALIZED') return 'error';
  return 'warning';
};

export default function ZKPProofOfReserves() {
  const { user } = useAuth();
  const [proof, setProof] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [commitment, setCommitment] = useState(null);
  const [history, setHistory] = useState([]);
  const [verification, setVerification] = useState(null);
  const [success, setSuccess] = useState(null);

  const fetchProof = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get('/api/v1/por/proof');
      setProof(res.data.data);
      return res.data.data;
    } catch (err) {
      setError(err.message || 'Failed to load proof of reserves');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchMyCommitment = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get('/api/v1/por/my-commitment');
      setCommitment(res.data.data);
      setVerification(null);
    } catch (err) {
      setError(err.message || 'Failed to load your commitment');
    } finally {
      setLoading(false);
    }
  }, []);

  const verifyProof = useCallback(async () => {
    if (!commitment) return;
    setLoading(true);
    setError(null);
    try {
      const res = await axios.post('/api/v1/por/verify', { snapshot_id: commitment.snapshot_id });
      setVerification(res.data.data);
    } catch (err) {
      setError(err.message || 'Verification failed');
    } finally {
      setLoading(false);
    }
  }, [commitment]);

  const fetchHistory = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/por/history');
      setHistory(res.data.data.history);
    } catch {
      setHistory([]);
    }
  }, []);

  const publishSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await axios.post('/api/v1/admin/por/snapshots');
      setProof({ available: true, ...res.data.data });
      setSuccess(
        `Snapshot #${res.data.data.snapshot_id} published. Reserve coverage remains ${res.data.data.reserve_status}.`
      );
      await Promise.all([fetchMyCommitment(), fetchHistory()]);
    } catch (err) {
      setError(err.message || 'Failed to publish proof snapshot');
    } finally {
      setLoading(false);
    }
  }, [fetchMyCommitment, fetchHistory]);

  const downloadPublicArtifact = async () => {
    if (!proof?.snapshot_id) return;
    try {
      const res = await axios.get(`/api/v1/por/snapshots/${proof.snapshot_id}/artifact`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `por-snapshot-${proof.snapshot_id}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Unable to download the public snapshot artifact');
    }
  };

  const downloadMyProof = () => {
    if (!commitment) return;
    const blob = new Blob([JSON.stringify(commitment, null, 2)], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `por-proof-${commitment.snapshot_id}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  useEffect(() => {
    fetchProof().then((snapshot) => {
      if (snapshot?.available) fetchMyCommitment();
    });
    fetchHistory();
  }, [fetchProof, fetchHistory, fetchMyCommitment]);

  return (
    <Page title="Proof of Reserves" subtitle="Verify liability inclusion proofs and inspect external reserve evidence">
      <Container maxWidth="lg">
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        {success && (
          <Alert severity="success" sx={{ mb: 2 }}>
            {success}
          </Alert>
        )}

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Published Reserve and Liability Snapshot"
            subheader={proof?.snapshot_id ? `Snapshot #${proof.snapshot_id}` : 'No published snapshot'}
            action={
              user?.role === 'admin' ? (
                <Button variant="contained" onClick={publishSnapshot} disabled={loading}>
                  Publish snapshot
                </Button>
              ) : (
                <Chip
                  label={proof?.solvency_status || 'INCOMPLETE'}
                  color={solvencyStatusColor(proof?.solvency_status)}
                  size="small"
                />
              )
            }
          />
          <CardContent>
            {!proof?.available && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                No snapshot has been published. External reserve coverage is not configured, so this page will not claim
                solvency.
              </Alert>
            )}
            {proof?.available && (
              <>
                <Alert severity="warning" sx={{ mb: 2 }}>
                  {proof.coverage_note ||
                    'Merkle inclusion verifies a liability record, not control of external reserves.'}
                </Alert>
                <Box
                  sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 2, mb: 2 }}
                >
                  <Paper sx={{ p: 2, border: '1px solid', borderColor: 'divider' }}>
                    <Typography variant="overline" color="text.secondary">
                      Reserve Evidence
                    </Typography>
                    <Typography variant="h6">{proof.reserve_status || 'UNVERIFIED'}</Typography>
                  </Paper>
                  <Paper sx={{ p: 2, border: '1px solid', borderColor: 'divider' }}>
                    <Typography variant="overline" color="text.secondary">
                      Solvency Status
                    </Typography>
                    <Typography variant="h6">{proof.solvency_status || 'INCOMPLETE'}</Typography>
                  </Paper>
                  <Paper sx={{ p: 2, border: '1px solid', borderColor: 'divider' }}>
                    <Typography variant="overline" color="text.secondary">
                      Users Included
                    </Typography>
                    <Typography variant="h6">{proof.user_count ?? 0}</Typography>
                  </Paper>
                </Box>
                <Typography variant="subtitle2" color="text.secondary">
                  Merkle Root
                </Typography>
                <Typography variant="body2" fontFamily="monospace" sx={{ wordBreak: 'break-all', mb: 2 }}>
                  {proof.merkle_root || '—'}
                </Typography>
                <Typography variant="subtitle2" color="text.secondary">
                  Snapshot SHA-256 Checksum
                </Typography>
                <Typography variant="body2" fontFamily="monospace" sx={{ wordBreak: 'break-all', mb: 2 }}>
                  {proof.snapshot_checksum || '—'}
                </Typography>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>
                  Asset-by-asset totals
                </Typography>
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Asset</TableCell>
                        <TableCell align="right">Liabilities</TableCell>
                        <TableCell align="right">Observed Reserves</TableCell>
                        <TableCell>Evidence</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {Array.from(
                        new Set([
                          ...Object.keys(proof.liability_totals || {}),
                          ...Object.keys(proof.reserve_totals || {})
                        ])
                      )
                        .sort()
                        .map((asset) => (
                          <TableRow key={asset}>
                            <TableCell>{asset}</TableCell>
                            <TableCell align="right">{proof.liability_totals?.[asset] ?? '0'}</TableCell>
                            <TableCell align="right">{proof.reserve_totals?.[asset] ?? 'Not observed'}</TableCell>
                            <TableCell>
                              {proof.reserve_totals?.[asset] != null ? 'Partial observation' : 'Not verified'}
                            </TableCell>
                          </TableRow>
                        ))}
                    </TableBody>
                  </Table>
                </TableContainer>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 2, flexWrap: 'wrap', gap: 1 }}>
                  <Typography variant="caption" color="text.secondary">
                    Generated: {proof.generated_at ? new Date(proof.generated_at).toLocaleString() : '—'}
                  </Typography>
                  <Button size="small" variant="outlined" onClick={downloadPublicArtifact}>
                    Download public JSON artifact
                  </Button>
                </Box>
              </>
            )}
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader title="Your Liability Inclusion Proof" />
          <CardContent sx={{ minHeight: 200 }}>
            {loading && <Typography>Loading your proof…</Typography>}
            {!loading && commitment && (
              <Box>
                <Typography variant="subtitle2" color="text.secondary">
                  Snapshot
                </Typography>
                <Typography variant="body2" sx={{ mb: 1 }}>
                  #{commitment.snapshot_id}
                </Typography>
                <Typography variant="subtitle2" color="text.secondary">
                  Your asset balance vector
                </Typography>
                <Typography variant="body2" fontFamily="monospace" sx={{ whiteSpace: 'pre-wrap', mb: 2 }}>
                  {JSON.stringify(commitment.balance_vector, null, 2)}
                </Typography>
                <Typography variant="subtitle2" color="text.secondary">
                  Commitment leaf
                </Typography>
                <Typography variant="body2" fontFamily="monospace" sx={{ wordBreak: 'break-all', mb: 2 }}>
                  {commitment.commitment}
                </Typography>
                <Typography variant="subtitle2" color="text.secondary">
                  Merkle root
                </Typography>
                <Typography variant="body2" fontFamily="monospace" sx={{ wordBreak: 'break-all', mb: 2 }}>
                  {commitment.merkle_root}
                </Typography>
                <Typography variant="subtitle2" color="text.secondary">
                  Inclusion proof ({commitment.proof?.length || 0} hashes)
                </Typography>
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Sibling hash</TableCell>
                        <TableCell>Position</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {(commitment.proof || []).map((item, index) => (
                        <TableRow key={index}>
                          <TableCell sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{item.hash}</TableCell>
                          <TableCell>{item.side}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
                {verification && (
                  <Alert severity={verification.valid ? 'success' : 'error'} sx={{ mt: 2 }}>
                    {verification.valid
                      ? 'Inclusion proof verified against the published Merkle root.'
                      : 'Proof verification failed.'}
                  </Alert>
                )}
                <Box sx={{ mt: 2, display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                  <Button variant="outlined" onClick={fetchMyCommitment}>
                    Refresh proof
                  </Button>
                  <Button variant="contained" onClick={verifyProof} disabled={!commitment}>
                    Verify inclusion
                  </Button>
                  <Button variant="outlined" onClick={downloadMyProof}>
                    Download proof JSON
                  </Button>
                </Box>
              </Box>
            )}
            {!loading && !commitment && (
              <Box textAlign="center" sx={{ py: 3 }}>
                <Typography color="text.secondary">
                  No user proof is available for the latest published snapshot.
                </Typography>
                <Button variant="outlined" onClick={fetchMyCommitment} sx={{ mt: 1 }}>
                  Load my proof
                </Button>
              </Box>
            )}
          </CardContent>
        </Card>

        {/* History */}
        <Card>
          <CardHeader title="PoR History" />
          <CardContent>
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Snapshot</TableCell>
                    <TableCell>Commitment</TableCell>
                    <TableCell>Merkle root</TableCell>
                    <TableCell>Verification</TableCell>
                    <TableCell>Created</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(history || []).map((row) => (
                    <TableRow key={row.snapshot_id}>
                      <TableCell>#{row.snapshot_id}</TableCell>
                      <TableCell sx={{ fontFamily: 'monospace' }}>{row.commitment}</TableCell>
                      <TableCell sx={{ fontFamily: 'monospace' }}>{row.merkle_root}</TableCell>
                      <TableCell>{row.solvency_status}</TableCell>
                      <TableCell>{new Date(row.created_at).toLocaleString()}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      </Container>
    </Page>
  );
}
