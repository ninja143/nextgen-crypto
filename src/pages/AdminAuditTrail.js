import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

export default function AdminAuditTrail() {
  const [entries, setEntries] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await axios.get('/api/v1/admin/audit-logs', { params: { limit: 100 } });
      setEntries(response.data?.data?.audit_logs || []);
    } catch (err) {
      setError(
        err.response?.data?.message?.error ||
          err.message ||
          'Unable to load audit records. Admin access is required.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return entries;
    return entries.filter((entry) =>
      [
        entry.email,
        entry.action,
        entry.user_id,
        entry.ip_address,
        typeof entry.details === 'string' ? entry.details : JSON.stringify(entry.details || {})
      ].some((value) => String(value ?? '').toLowerCase().includes(needle))
    );
  }, [entries, query]);

  return (
    <Page
      title="Admin Audit Trail | NextGen Crypto"
      subtitle="Read-only review of recorded platform and account actions"
    >
      <Container maxWidth="xl">
        <Stack spacing={2.5}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            justifyContent="space-between"
            alignItems={{ sm: 'center' }}
            spacing={2}
          >
            <Box>
              <Typography
                variant="h3"
                component="h1"
                sx={{ fontSize: { xs: '1.65rem', md: '2rem' } }}
              >
                Admin audit trail
              </Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>
                Latest audit events returned by the server (up to 100 records).
              </Typography>
            </Box>
            <Button variant="outlined" onClick={refresh} disabled={loading}>
              Refresh records
            </Button>
          </Stack>
          <Alert severity="info">
            Read-only view. Events and details are displayed as recorded by the backend; this page
            cannot edit or delete audit history.
          </Alert>
          {error && <Alert severity="error">{error}</Alert>}
          <Card>
            <CardContent>
              <Stack spacing={2}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  justifyContent="space-between"
                  alignItems={{ sm: 'center' }}
                  spacing={1}
                >
                  <Typography variant="h6">Recorded events</Typography>
                  <Chip
                    size="small"
                    label={loading ? 'Loading…' : `${filteredEntries.length} of ${entries.length} records`}
                  />
                </Stack>
                <TextField
                  fullWidth
                  size="small"
                  label="Filter audit records"
                  placeholder="Search action, account, user ID, IP or details"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  inputProps={{ 'aria-label': 'Filter audit records' }}
                />
                <TableContainer sx={{ width: '100%', overflowX: 'auto' }}>
                  <Table size="small" sx={{ minWidth: 760 }} aria-label="Administrative audit events">
                    <TableHead>
                      <TableRow>
                        <TableCell>Timestamp</TableCell>
                        <TableCell>Action</TableCell>
                        <TableCell>Account</TableCell>
                        <TableCell>User ID</TableCell>
                        <TableCell>IP address</TableCell>
                        <TableCell>Details</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {!loading &&
                        filteredEntries.map((entry) => (
                          <TableRow hover key={entry.id}>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                              {formatDate(entry.created_at)}
                            </TableCell>
                            <TableCell>
                              <Typography variant="body2" fontWeight={600}>
                                {entry.action || '—'}
                              </Typography>
                            </TableCell>
                            <TableCell>{entry.email || '—'}</TableCell>
                            <TableCell>{entry.user_id ?? '—'}</TableCell>
                            <TableCell>{entry.ip_address || '—'}</TableCell>
                            <TableCell
                              sx={{ maxWidth: 360, whiteSpace: 'normal', overflowWrap: 'anywhere' }}
                            >
                              <Typography
                                variant="caption"
                                component="pre"
                                sx={{ m: 0, fontFamily: 'inherit', whiteSpace: 'pre-wrap' }}
                              >
                                {typeof entry.details === 'string'
                                  ? entry.details
                                  : JSON.stringify(entry.details ?? {}, null, 2)}
                              </Typography>
                            </TableCell>
                          </TableRow>
                        ))}
                      {!loading && filteredEntries.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={6}>
                            <Typography color="text.secondary" align="center" sx={{ py: 4 }}>
                              {entries.length
                                ? 'No audit records match this filter.'
                                : 'No audit records were returned.'}
                            </Typography>
                          </TableCell>
                        </TableRow>
                      )}
                      {loading && (
                        <TableRow>
                          <TableCell colSpan={6}>Loading audit records…</TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Stack>
            </CardContent>
          </Card>
        </Stack>
      </Container>
    </Page>
  );
}
