import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  Container,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Tab,
  Tabs,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const STATUS_COLORS = {
  COMPLETED: 'success',
  CONFIRMED: 'success',
  PENDING: 'warning',
  PROCESSING: 'info',
  FAILED: 'error',
  REJECTED: 'error',
  CANCELLED: 'default'
};

const formatAmount = (value, coin) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: 8 })} ${coin || ''}`.trim();
};

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

const statusColor = (status) => STATUS_COLORS[String(status || '').toUpperCase()] || 'default';

export default function TransactionHistory() {
  const [deposits, setDeposits] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [tab, setTab] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    const results = await Promise.allSettled([axios.get('/api/v1/deposits'), axios.get('/api/v1/withdrawals')]);

    const failures = [];
    if (results[0].status === 'fulfilled') {
      setDeposits(results[0].value?.data?.data?.deposits || []);
    } else {
      failures.push('deposits');
    }
    if (results[1].status === 'fulfilled') {
      setWithdrawals(results[1].value?.data?.data?.withdrawals || []);
    } else {
      failures.push('withdrawals');
    }
    if (failures.length) {
      setError(`Unable to load ${failures.join(' and ')}. Please refresh to try again.`);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const rows = useMemo(() => {
    const combined = [
      ...deposits.map((item) => ({ ...item, direction: 'DEPOSIT' })),
      ...withdrawals.map((item) => ({ ...item, direction: 'WITHDRAWAL' }))
    ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    return combined.filter((item) => {
      const matchesTab = tab === 'all' || item.direction === tab;
      const matchesStatus = statusFilter === 'all' || String(item.status || '').toUpperCase() === statusFilter;
      return matchesTab && matchesStatus;
    });
  }, [deposits, withdrawals, tab, statusFilter]);

  const countLabel = tab === 'all' ? `${deposits.length + withdrawals.length} records` : `${rows.length} shown`;

  return (
    <Page title="Transaction History | NextGen Crypto">
      <Container maxWidth="lg">
        <Box sx={{ mb: 3 }}>
          <Typography variant="h3" component="h1" sx={{ fontSize: { xs: '1.65rem', md: '2rem' } }}>
            Transaction history
          </Typography>
          <Typography color="text.secondary" sx={{ mt: 0.75 }}>
            Track deposit and withdrawal requests recorded against your account.
          </Typography>
        </Box>

        {error && (
          <Alert severity="warning" sx={{ mb: 2 }} action={<Chip label="Retry" clickable onClick={refresh} />}>
            {error}
          </Alert>
        )}

        <Card>
          <CardContent>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              justifyContent="space-between"
              alignItems={{ sm: 'center' }}
              spacing={2}
              sx={{ mb: 2 }}
            >
              <Tabs
                value={tab}
                onChange={(_, value) => setTab(value)}
                variant="scrollable"
                allowScrollButtonsMobile
                aria-label="Transaction type"
              >
                <Tab value="all" label="All activity" />
                <Tab value="DEPOSIT" label="Deposits" />
                <Tab value="WITHDRAWAL" label="Withdrawals" />
              </Tabs>
              <FormControl size="small" sx={{ minWidth: 160 }}>
                <InputLabel id="transaction-status-label">Status</InputLabel>
                <Select
                  labelId="transaction-status-label"
                  value={statusFilter}
                  label="Status"
                  onChange={(event) => setStatusFilter(event.target.value)}
                >
                  <MenuItem value="all">All statuses</MenuItem>
                  <MenuItem value="PENDING">Pending</MenuItem>
                  <MenuItem value="PROCESSING">Processing</MenuItem>
                  <MenuItem value="COMPLETED">Completed</MenuItem>
                  <MenuItem value="CONFIRMED">Confirmed</MenuItem>
                  <MenuItem value="FAILED">Failed</MenuItem>
                  <MenuItem value="REJECTED">Rejected</MenuItem>
                  <MenuItem value="CANCELLED">Cancelled</MenuItem>
                </Select>
              </FormControl>
            </Stack>

            <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
              <Chip size="small" label={countLabel} />
              <Chip size="small" variant="outlined" label={`${deposits.length} deposits`} />
              <Chip size="small" variant="outlined" label={`${withdrawals.length} withdrawals`} />
            </Stack>

            <TableContainer sx={{ overflowX: 'auto' }}>
              <Table sx={{ minWidth: 720 }} aria-label="Deposit and withdrawal history">
                <TableHead>
                  <TableRow>
                    <TableCell>Type</TableCell>
                    <TableCell>Asset</TableCell>
                    <TableCell align="right">Amount</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Reference</TableCell>
                    <TableCell>Date</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {loading && (
                    <TableRow>
                      <TableCell colSpan={6}>
                        <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                          Loading transaction history…
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                  {!loading &&
                    rows.map((item) => (
                      <TableRow hover key={`${item.direction}-${item.id}`}>
                        <TableCell>
                          <Chip
                            size="small"
                            color={item.direction === 'DEPOSIT' ? 'success' : 'info'}
                            label={item.direction === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'}
                          />
                        </TableCell>
                        <TableCell>{item.coin || '—'}</TableCell>
                        <TableCell
                          align="right"
                          sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}
                        >
                          {formatAmount(item.amount, item.coin)}
                        </TableCell>
                        <TableCell>
                          <Chip size="small" label={item.status || 'Unknown'} color={statusColor(item.status)} />
                        </TableCell>
                        <TableCell sx={{ maxWidth: 180, overflowWrap: 'anywhere' }}>
                          {item.txid || item.address || `#${item.id}`}
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDate(item.created_at)}</TableCell>
                      </TableRow>
                    ))}
                  {!loading && rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6}>
                        <Box sx={{ py: 5, textAlign: 'center' }}>
                          <Typography variant="subtitle1">No transactions found</Typography>
                          <Typography variant="body2" color="text.secondary">
                            {deposits.length + withdrawals.length
                              ? 'Try changing the transaction type or status filter.'
                              : 'Your deposit and withdrawal records will appear here.'}
                          </Typography>
                        </Box>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      </Container>
    </Page>
  );
}
