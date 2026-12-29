// Mock-first KYC submissions, internal transaction monitoring and review history.

import { useEffect, useState, useCallback } from 'react';
import {
  Box,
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
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  MenuItem,
  Typography
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const DOC_TYPES = [
  { value: 'id_document', label: 'ID Document' },
  { value: 'selfie', label: 'Selfie' },
  { value: 'proof_of_address', label: 'Proof of Address' }
];

export default function KycCompliance() {
  const [kyc, setKyc] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [lastAml, setLastAml] = useState(null);

  // submit document dialog
  const [submitOpen, setSubmitOpen] = useState(false);
  const [docType, setDocType] = useState('id_document');
  const [filePath, setFilePath] = useState('');

  const fetchStatus = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/kyc');
      setKyc(res.data.data || null);
    } catch {
      setKyc(null);
    }
  }, []);

  const fetchDocuments = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/kyc/documents');
      setDocuments(res.data.data.documents || []);
    } catch {
      setDocuments([]);
    }
  }, []);

  const fetchLogs = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/kyc/verification-logs');
      setLogs(res.data.data.logs || []);
    } catch {
      setLogs([]);
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    fetchDocuments();
    fetchLogs();
  }, [fetchStatus, fetchDocuments, fetchLogs]);

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  const submitDocument = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await axios.post('/api/v1/kyc/documents', { docType, filePath });
      setSubmitOpen(false);
      setFilePath('');
      flash(res.data.data.message || 'Document submitted for manual review');
      await Promise.all([fetchStatus(), fetchDocuments()]);
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to submit document');
    } finally {
      setLoading(false);
    }
  };

  const runAmlCheck = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.post('/api/v1/kyc/aml-check');
      setLastAml(res.data.data.aml || null);
      flash(
        res.data.data.aml.status === 'FLAGGED_FOR_REVIEW'
          ? 'Internal transaction rules created a review case'
          : 'No internal transaction-monitoring rule matched'
      );
      await Promise.all([fetchStatus(), fetchDocuments()]);
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to run AML check');
    } finally {
      setLoading(false);
    }
  };

  const docChipColor = { approved: 'success', pending: 'warning', rejected: 'error' };
  const kycChipColor = { verified: 'success', pending: 'warning', rejected: 'error' };
  const resultChipColor = {
    cleared: 'success',
    approved: 'success',
    flagged: 'warning',
    rejected: 'error',
    pending_review: 'warning'
  };

  return (
    <Page
      title="KYC & AML Compliance"
      subtitle="Mock-provider KYC submissions and internal transaction monitoring with human review"
    >
      <Box sx={{ mt: 4, mx: 'auto' }}>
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
            title="Your Compliance Status"
            action={
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button
                  variant="outlined"
                  size="small"
                  onClick={() => {
                    setSubmitOpen(true);
                    setDocType('id_document');
                    setFilePath('');
                  }}
                >
                  Submit Document
                </Button>
                <Button variant="contained" size="small" onClick={runAmlCheck} disabled={loading}>
                  Run AML Check
                </Button>
              </Box>
            }
          />
          <CardContent>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Typography variant="h6">KYC Level:</Typography>
              <Chip
                label={(kyc && kyc.kyc_level) || 'pending'}
                color={kycChipColor[(kyc && kyc.kyc_level) || 'pending']}
              />
              <Chip label={`Tier: ${kyc?.compliance_tier || 'pending'}`} />
              {lastAml && (
                <Chip
                  label={lastAml.status || 'AML review'}
                  color={lastAml.status === 'FLAGGED_FOR_REVIEW' ? 'warning' : 'success'}
                />
              )}
            </Box>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              The current provider is a mock adapter: submissions remain pending until an administrator reviews them.
              Identity verification and sanctions screening are not performed. Internal AML rules only flag withdrawal
              velocity for human review; they do not freeze accounts.
            </Typography>
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader title="Submitted Documents" />
          <CardContent>
            {documents.length === 0 ? (
              <Typography color="text.secondary">No documents submitted yet.</Typography>
            ) : (
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell>Id</TableCell>
                      <TableCell>Type</TableCell>
                      <TableCell>File</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Submitted</TableCell>
                      <TableCell>Verified</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {documents.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell>#{d.id}</TableCell>
                        <TableCell>
                          {(DOC_TYPES.find((t) => t.value === d.doc_type) || {}).label || d.doc_type}
                        </TableCell>
                        <TableCell>{d.file_path || '—'}</TableCell>
                        <TableCell>
                          <Chip label={d.status} color={docChipColor[d.status] || 'default'} size="small" />
                        </TableCell>
                        <TableCell>{new Date(d.created_at).toLocaleString()}</TableCell>
                        <TableCell>{d.verified_at ? new Date(d.verified_at).toLocaleString() : '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Verification & AML History" />
          <CardContent>
            {logs.length === 0 ? (
              <Typography color="text.secondary">No verification events yet.</Typography>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Action</TableCell>
                      <TableCell>Result</TableCell>
                      <TableCell>Score</TableCell>
                      <TableCell>Time</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {logs.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell>{l.action}</TableCell>
                        <TableCell>
                          <Chip label={l.result || '—'} color={resultChipColor[l.result] || 'default'} size="small" />
                        </TableCell>
                        <TableCell>{l.score ?? '—'}</TableCell>
                        <TableCell>{new Date(l.created_at).toLocaleString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        {/* Submit document dialog */}
        <Dialog open={submitOpen} onClose={() => setSubmitOpen(false)}>
          <DialogTitle>Submit KYC Document</DialogTitle>
          <DialogContent>
            <Box
              component="form"
              onSubmit={submitDocument}
              sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1, minWidth: 280 }}
            >
              <TextField select label="Document type" value={docType} onChange={(e) => setDocType(e.target.value)}>
                {DOC_TYPES.map((t) => (
                  <MenuItem key={t.value} value={t.value}>
                    {t.label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Secure document reference (optional)"
                value={filePath}
                onChange={(e) => setFilePath(e.target.value)}
              />
              <Typography variant="body2" color="text.secondary">
                Only a reference is stored here. The mock provider does not inspect document contents or verify
                identity.
              </Typography>
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setSubmitOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" onClick={submitDocument} disabled={loading}>
              Submit
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Page>
  );
}
