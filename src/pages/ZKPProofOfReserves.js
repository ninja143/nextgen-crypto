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

export default function ZKPProofOfReserves() {
  const [proof, setProof] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [commitment, setCommitment] = useState(null);
  const [history, setHistory] = useState([]);

  const fetchProof = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get('/api/v1/por/proof');
      setProof(res.data.data);
    } catch (err) {
      setError(err.message || 'Failed to load proof of reserves');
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
      const res = await axios.post('/api/v1/por/verify', { commitment });
      setProof(res.data.data);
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

  useEffect(() => {
    fetchProof();
    fetchHistory();
  }, [fetchProof, fetchHistory]);

  return (
    <Page title="Proof of Reserves" subtitle="Verify 1:1 asset backing via Merkle tree inclusion proofs">
      <Container maxWidth="lg">
        {error && <Alert severity="error">{error}</Alert>}

        {/* Global snapshot */}
        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Reserve Snapshot"
            action={
              <Chip
                label={proof?.is_solvent ? 'Solvent' : 'Insolvent'}
                color={proof?.is_solvent ? 'success' : 'error'}
                size="small"
              />
            }
          />
          <CardContent>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 2, textAlign: 'center', mb: 2 }}>
              <Paper sx={{ p: 2, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider' }}>
                <Typography variant="overline" color="text.secondary">
                  Total Assets
                </Typography>
                <Typography variant="h5" component="span">
                  ${Number(proof?.total_assets || 0).toLocaleString()}
                </Typography>
              </Paper>
              <Paper sx={{ p: 2, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider' }}>
                <Typography variant="overline" color="text.secondary">
                  Total Liabilities
                </Typography>
                <Typography variant="h5" component="span">
                  ${Number(proof?.total_liabilities || 0).toLocaleString()}
                </Typography>
              </Paper>
              <Paper sx={{ p: 2, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider' }}>
                <Typography variant="overline" color="text.secondary">
                  Solvency Ratio
                </Typography>
                <Typography variant="h5" component="span">
                  {proof?.solvency_ratio ? (proof.solvency_ratio * 100).toFixed(2) : 0}%
                </Typography>
              </Paper>
            </Box>
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '0.875rem',
                color: 'text.secondary'
              }}
            >
              <Typography>Users committed: {proof?.user_count || 0}</Typography>
              <Typography>
                Generated: {proof?.generated_at ? new Date(proof.generated_at).toLocaleString() : '—'}
              </Typography>
            </Box>
          </CardContent>
        </Card>

        {/* User commitment & proof */}
        <Card sx={{ mb: 3 }}>
          <CardHeader title="Your Balance Commitment" />
          <CardContent sx={{ minHeight: 200 }}>
            {loading && <Typography>Loading your commitment…</Typography>}
            {!loading && commitment && !error && (
              <Box>
                <Typography variant="subtitle2" color="text.secondary">
                  Your commitment leaf:
                </Typography>
                <Typography variant="body2" fontFamily="monospace" sx={{ wordBreak: 'break-all', mb: 2 }}>
                  {commitment.commitment}
                </Typography>
                <Typography variant="subtitle2" color="text.secondary">
                  Merkle root:
                </Typography>
                <Typography variant="body2" fontFamily="monospace" sx={{ wordBreak: 'break-all', mb: 2 }}>
                  {commitment.merkle_root}
                </Typography>
                <Typography variant="subtitle2" color="text.secondary">
                  Inclusion proof ({commitment.proof?.length || 0} hashes):
                </Typography>
                <TableContainer>
                  <Table>
                    <TableHead>
                      <TableRow>
                        <TableCell>Sibling hash</TableCell>
                        <TableCell>Position</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {(commitment.proof || []).map((p, i) => (
                        <TableRow key={i}>
                          <TableCell fontFamily="monospace">{p.hash}</TableCell>
                          <TableCell>{p.side}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
                <Box sx={{ mt: 2, display: 'flex', gap: 1 }}>
                  <Button variant="outlined" onClick={() => fetchMyCommitment()}>
                    Refresh commitment
                  </Button>
                  <Button variant="contained" onClick={() => verifyProof()} disabled={!commitment}>
                    Verify inclusion
                  </Button>
                </Box>
              </Box>
            )}
            {!loading && !commitment && !error && (
              <Box textAlign="center" sx={{ py: 3 }}>
                <Typography color="text.secondary">No commitment found.</Typography>
                <Button variant="outlined" onClick={fetchMyCommitment} sx={{ mt: 1 }}>
                  Generate my commitment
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
                    <TableCell>Commitment</TableCell>
                    <TableCell>Merkle root</TableCell>
                    <TableCell>Created</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(history || []).map((row) => (
                    <TableRow key={row.id}>
                      <TableCell fontFamily="monospace">{row.balance_commitment}</TableCell>
                      <TableCell fontFamily="monospace">{row.merkle_root}</TableCell>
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
