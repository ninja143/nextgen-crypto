import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography
} from '@mui/material';
import { Icon } from '@iconify/react';
import PropTypes from 'prop-types';
import { Navigate } from 'react-router-dom';
import axios from '../utils/axios';
import useAuth from '../hooks/useAuth';
import Page from '../components/Page';
import { PATH_DASHBOARD } from '../routes/paths';

const PAGE_SIZE = 20;
const STATUSES = ['PENDING', 'COMPLETED', 'REJECTED', 'FAILED', 'CANCELLED'];

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

const formatValue = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
};

const statusColor = (status) => {
  if (status === 'COMPLETED') return 'success';
  if (status === 'PENDING') return 'warning';
  if (status === 'REJECTED' || status === 'FAILED') return 'error';
  return 'default';
};

function DetailField({ label, value }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" sx={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
        {formatValue(value)}
      </Typography>
    </Box>
  );
}

DetailField.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.number, PropTypes.bool, PropTypes.object])
};

export default function AdminFinancialOperations() {
  const { user } = useAuth();
  const [tab, setTab] = useState('DEPOSIT');
  const [deposits, setDeposits] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errors, setErrors] = useState({});
  const [selected, setSelected] = useState(null);

  const refresh = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    setErrors({});

    const results = await Promise.allSettled([
      axios.get('/api/v1/admin/deposits'),
      axios.get('/api/v1/admin/withdrawals')
    ]);

    const nextErrors = {};
    if (results[0].status === 'fulfilled') {
      const rows = results[0].value.data?.data?.deposits;
      setDeposits(Array.isArray(rows) ? rows : []);
    } else {
      nextErrors.deposits =
        results[0].reason?.response?.data?.message?.error ||
        results[0].reason?.message ||
        'Unable to load deposit records.';
    }

    if (results[1].status === 'fulfilled') {
      const rows = results[1].value.data?.data?.withdrawals;
      setWithdrawals(Array.isArray(rows) ? rows : []);
    } else {
      nextErrors.withdrawals =
        results[1].reason?.response?.data?.message?.error ||
        results[1].reason?.message ||
        'Unable to load withdrawal records.';
    }

    setErrors(nextErrors);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const sourceRows = tab === 'DEPOSIT' ? deposits : withdrawals;
  const filteredRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return sourceRows.filter((row) => {
      if (status !== 'ALL' && row.status !== status) return false;
      if (!needle) return true;
      return [row.id, row.user_id, row.email, row.coin, row.amount, row.fee, row.address, row.txid, row.status].some(
        (value) =>
          String(value ?? '')
            .toLowerCase()
            .includes(needle)
      );
    });
  }, [search, sourceRows, status]);

  useEffect(() => {
    setPage(0);
  }, [tab, status, search]);

  const pendingCount = sourceRows.filter((row) => row.status === 'PENDING').length;
  const pageRows = filteredRows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  if (user?.role !== 'admin') {
    return <Navigate to={PATH_DASHBOARD.general.wallet} replace />;
  }

  return (
    <Page
      title="Admin Financial Operations | NextGen Crypto"
      subtitle="Read-only oversight of deposit and withdrawal requests"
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
              <Typography variant="h3" component="h1" sx={{ fontSize: { xs: '1.65rem', md: '2rem' } }}>
                Financial operations
              </Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>
                Review backend-recorded deposit and withdrawal activity.
              </Typography>
            </Box>
            <Button
              variant="outlined"
              onClick={() => refresh(true)}
              disabled={loading || refreshing}
              startIcon={<Icon icon="carbon:renew" />}
            >
              {refreshing ? 'Refreshing…' : 'Refresh records'}
            </Button>
          </Stack>

          <Alert severity="info">
            Read-only workspace. Approval, rejection, wallet credit and external payout actions are intentionally not
            available here.
          </Alert>

          <Grid container spacing={2}>
            <Grid item xs={12} sm={6} md={3}>
              <Card>
                <CardContent>
                  <Typography variant="body2" color="text.secondary">
                    Deposit records
                  </Typography>
                  <Typography variant="h4">{loading ? '—' : deposits.length}</Typography>
                </CardContent>
              </Card>
            </Grid>
            <Grid item xs={12} sm={6} md={3}>
              <Card>
                <CardContent>
                  <Typography variant="body2" color="text.secondary">
                    Withdrawal records
                  </Typography>
                  <Typography variant="h4">{loading ? '—' : withdrawals.length}</Typography>
                </CardContent>
              </Card>
            </Grid>
            <Grid item xs={12} sm={6} md={3}>
              <Card>
                <CardContent>
                  <Typography variant="body2" color="text.secondary">
                    Pending deposits
                  </Typography>
                  <Typography variant="h4">
                    {loading ? '—' : deposits.filter((row) => row.status === 'PENDING').length}
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
            <Grid item xs={12} sm={6} md={3}>
              <Card>
                <CardContent>
                  <Typography variant="body2" color="text.secondary">
                    Pending withdrawals
                  </Typography>
                  <Typography variant="h4">
                    {loading ? '—' : withdrawals.filter((row) => row.status === 'PENDING').length}
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
          </Grid>

          {(errors.deposits || errors.withdrawals) && (
            <Alert severity="error">{[errors.deposits, errors.withdrawals].filter(Boolean).join(' ')}</Alert>
          )}

          <Card>
            <CardContent>
              <Stack spacing={2}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  justifyContent="space-between"
                  alignItems={{ sm: 'center' }}
                  spacing={1.5}
                >
                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    <Button variant={tab === 'DEPOSIT' ? 'contained' : 'outlined'} onClick={() => setTab('DEPOSIT')}>
                      Deposits ({deposits.length})
                    </Button>
                    <Button
                      variant={tab === 'WITHDRAWAL' ? 'contained' : 'outlined'}
                      onClick={() => setTab('WITHDRAWAL')}
                    >
                      Withdrawals ({withdrawals.length})
                    </Button>
                  </Stack>
                  <Chip
                    size="small"
                    color={pendingCount ? 'warning' : 'default'}
                    label={`${pendingCount} pending in this view`}
                  />
                </Stack>

                <Grid container spacing={2}>
                  <Grid item xs={12} md={8}>
                    <TextField
                      fullWidth
                      size="small"
                      label="Search financial records"
                      placeholder="User email, ID, asset, address or transaction ID"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      inputProps={{ 'aria-label': 'Search financial records' }}
                    />
                  </Grid>
                  <Grid item xs={12} md={4}>
                    <FormControl fullWidth size="small">
                      <InputLabel id="admin-financial-status-label">Status</InputLabel>
                      <Select
                        labelId="admin-financial-status-label"
                        label="Status"
                        value={status}
                        onChange={(event) => setStatus(event.target.value)}
                      >
                        <MenuItem value="ALL">All statuses</MenuItem>
                        {STATUSES.map((value) => (
                          <MenuItem key={value} value={value}>
                            {value}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Grid>
                </Grid>

                <TableContainer sx={{ width: '100%', overflowX: 'auto' }}>
                  <Table
                    size="small"
                    sx={{ minWidth: 900 }}
                    aria-label={tab === 'DEPOSIT' ? 'Deposit records' : 'Withdrawal records'}
                  >
                    <TableHead>
                      <TableRow>
                        <TableCell>ID</TableCell>
                        <TableCell>User</TableCell>
                        <TableCell>Asset</TableCell>
                        <TableCell align="right">Amount</TableCell>
                        <TableCell align="right">Fee</TableCell>
                        <TableCell>Status</TableCell>
                        <TableCell>Created</TableCell>
                        <TableCell align="right">Details</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {loading && (
                        <TableRow>
                          <TableCell colSpan={8}>Loading financial records…</TableCell>
                        </TableRow>
                      )}
                      {!loading &&
                        pageRows.map((row) => (
                          <TableRow hover key={row.id}>
                            <TableCell>{row.id}</TableCell>
                            <TableCell>
                              <Typography variant="body2" fontWeight={600}>
                                {row.email || '—'}
                              </Typography>
                              <Typography variant="caption" color="text.secondary">
                                User #{row.user_id}
                              </Typography>
                            </TableCell>
                            <TableCell>{row.coin || '—'}</TableCell>
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                              {formatValue(row.amount)}
                            </TableCell>
                            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                              {formatValue(row.fee)}
                            </TableCell>
                            <TableCell>
                              <Chip size="small" color={statusColor(row.status)} label={row.status || 'UNKNOWN'} />
                            </TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDate(row.created_at)}</TableCell>
                            <TableCell align="right">
                              <Button size="small" onClick={() => setSelected({ ...row, type: tab })}>
                                View
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      {!loading && pageRows.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={8}>
                            <Typography color="text.secondary" align="center" sx={{ py: 4 }}>
                              No {tab.toLowerCase()} records match the selected filters.
                            </Typography>
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
                <TablePagination
                  component="div"
                  count={filteredRows.length}
                  page={page}
                  onPageChange={(_event, nextPage) => setPage(nextPage)}
                  rowsPerPage={PAGE_SIZE}
                  rowsPerPageOptions={[PAGE_SIZE]}
                />
              </Stack>
            </CardContent>
          </Card>
        </Stack>
      </Container>

      <Dialog
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        fullWidth
        maxWidth="sm"
        aria-labelledby="admin-financial-detail-title"
      >
        <DialogTitle id="admin-financial-detail-title">
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            {selected?.type === 'DEPOSIT' ? 'Deposit details' : 'Withdrawal details'}
            <IconButton onClick={() => setSelected(null)} aria-label="Close financial record details">
              <Icon icon="carbon:close" />
            </IconButton>
          </Stack>
        </DialogTitle>
        <DialogContent dividers>
          {selected && (
            <Stack spacing={2}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="h6">Record #{selected.id}</Typography>
                <Chip size="small" color={statusColor(selected.status)} label={selected.status || 'UNKNOWN'} />
              </Stack>
              <Divider />
              <Grid container spacing={2}>
                <Grid item xs={12} sm={6}>
                  <DetailField label="User ID" value={selected.user_id} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailField label="Email" value={selected.email} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailField label="Asset" value={selected.coin} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailField label="Amount" value={selected.amount} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailField label="Fee" value={selected.fee} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailField label="Created" value={formatDate(selected.created_at)} />
                </Grid>
                <Grid item xs={12}>
                  <DetailField label="Address" value={selected.address} />
                </Grid>
                <Grid item xs={12}>
                  <DetailField label="External transaction ID" value={selected.txid} />
                </Grid>
              </Grid>
            </Stack>
          )}
        </DialogContent>
      </Dialog>
    </Page>
  );
}
