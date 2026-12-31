/* eslint-disable prettier/prettier */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  MenuItem,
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
import { Icon } from '@iconify/react';
import axios from '../utils/axios';
import Page from '../components/Page';

const SOURCE_REQUESTS = [
  { key: 'orders', label: 'Spot orders', request: () => axios.get('/api/v1/orders') },
  { key: 'deposits', label: 'Deposits', request: () => axios.get('/api/v1/deposits') },
  { key: 'withdrawals', label: 'Withdrawals', request: () => axios.get('/api/v1/withdrawals') },
  { key: 'settlements', label: 'Derivatives settlements', request: () => axios.get('/api/v1/derivatives/settlements') }
];

const toDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatAmount = (value, asset) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: 8 })} ${asset || ''}`.trim();
};

const statusColor = (status) => {
  const normalized = String(status || '').toLowerCase();
  if (['filled', 'completed', 'confirmed', 'closed', 'success'].includes(normalized)) return 'success';
  if (['failed', 'rejected', 'cancelled', 'liquidated'].includes(normalized)) return 'error';
  if (['pending', 'processing', 'open', 'partially_filled'].includes(normalized)) return 'warning';
  return 'default';
};

export default function AccountActivity() {
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sourceErrors, setSourceErrors] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [typeFilter, setTypeFilter] = useState('all');
  const [query, setQuery] = useState('');

  const refresh = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);

    const results = await Promise.allSettled(SOURCE_REQUESTS.map((source) => source.request()));
    const errors = [];
    const next = [];

    results.forEach((result, index) => {
      const source = SOURCE_REQUESTS[index];
      if (result.status !== 'fulfilled') {
        errors.push(source.label);
        return;
      }

      const payload = result.value?.data?.data;
      let rows = [];
      if (source.key === 'orders') rows = payload?.orders || [];
      if (source.key === 'deposits') rows = payload?.deposits || [];
      if (source.key === 'withdrawals') rows = payload?.withdrawals || [];
      if (source.key === 'settlements') rows = Array.isArray(payload) ? payload : [];

      rows.forEach((item) => {
        const createdAt = item.created_at;
        if (source.key === 'orders') {
          next.push({
            id: `order-${item.id}`,
            type: 'Spot order',
            reference: `#${item.id}`,
            description: `${String(item.side || '').toUpperCase()} ${item.pair || ''} · ${item.type || 'order'}`,
            amount: `${formatAmount(item.filled, item.pair)} / ${formatAmount(item.amount, item.pair)}`,
            status: item.status,
            createdAt,
            timestamp: toDate(createdAt)?.getTime() || 0
          });
        } else if (source.key === 'deposits' || source.key === 'withdrawals') {
          const isDeposit = source.key === 'deposits';
          let description = 'Wallet transaction';
          if (item.txid) description = `Transaction ${item.txid}`;
          else if (item.address) description = `Address ${item.address}`;
          next.push({
            id: `${source.key}-${item.id}`,
            type: isDeposit ? 'Deposit' : 'Withdrawal',
            reference: `#${item.id}`,
            description,
            amount: formatAmount(item.amount, item.coin),
            status: item.status,
            createdAt,
            timestamp: toDate(createdAt)?.getTime() || 0
          });
        } else {
          next.push({
            id: `settlement-${item.id}`,
            type: 'Derivatives settlement',
            reference: `#${item.id}`,
            description: `${String(item.action || 'settlement').toUpperCase()} ${item.symbol || ''} · ${item.side || item.type || ''}`,
            amount: Number.isFinite(Number(item.pnl))
              ? `PnL ${Number(item.pnl).toLocaleString(undefined, { maximumFractionDigits: 4 })} USDT`
              : '—',
            status: item.action,
            createdAt,
            timestamp: toDate(createdAt)?.getTime() || 0
          });
        }
      });
    });

    if (next.length || !errors.length) setActivity(next);
    setSourceErrors(errors);
    setUpdatedAt(new Date());
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const filteredActivity = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return activity
      .filter((item) => typeFilter === 'all' || item.type === typeFilter)
      .filter((item) =>
        !normalized || [item.type, item.reference, item.description, item.status].join(' ').toLowerCase().includes(normalized)
      )
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [activity, query, typeFilter]);

  const activityTypes = useMemo(() => ['all', ...new Set(activity.map((item) => item.type))], [activity]);

  return (
    <Page title="Account Activity | NextGen Crypto">
      <Container maxWidth="xl">
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          justifyContent="space-between"
          alignItems={{ sm: 'center' }}
          spacing={2}
          sx={{ mb: 3 }}
        >
          <Box>
            <Typography variant="h3" component="h1" sx={{ fontSize: { xs: '1.65rem', md: '2rem' } }}>
              Account activity
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 0.75 }}>
              A read-only timeline of orders, wallet transactions and derivatives settlements.
            </Typography>
          </Box>
          <Button variant="outlined" onClick={() => refresh(true)} disabled={refreshing} startIcon={<Icon icon="carbon:renew" />}>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </Button>
        </Stack>

        {sourceErrors.length > 0 && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            Could not load: {sourceErrors.join(', ')}. Other available records are still shown.
          </Alert>
        )}

        <Card>
          <CardContent>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              justifyContent="space-between"
              alignItems={{ sm: 'center' }}
            >
              <Box>
                <Typography variant="h6">Recent records</Typography>
                <Typography variant="caption" color="text.secondary">
                  {updatedAt ? `Last refreshed ${updatedAt.toLocaleTimeString()}` : 'Not yet refreshed'}
                </Typography>
              </Box>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                <TextField
                  select
                  size="small"
                  label="Activity type"
                  value={typeFilter}
                  onChange={(event) => setTypeFilter(event.target.value)}
                  sx={{ minWidth: { xs: '100%', sm: 190 } }}
                >
                  {activityTypes.map((type) => (
                    <MenuItem key={type} value={type}>
                      {type === 'all' ? 'All activity' : type}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  size="small"
                  label="Search activity"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search reference or asset"
                  sx={{ minWidth: { xs: '100%', sm: 240 } }}
                />
              </Stack>
            </Stack>
          </CardContent>
          <TableContainer sx={{ width: '100%', overflowX: 'auto' }}>
            <Table size="small" sx={{ minWidth: 760 }} aria-label="Account activity history">
              <TableHead>
                <TableRow>
                  <TableCell>Activity</TableCell>
                  <TableCell>Reference</TableCell>
                  <TableCell>Details</TableCell>
                  <TableCell align="right">Amount / value</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Date</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={6}>
                      <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                        Loading account activity…
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : filteredActivity.length ? (
                  filteredActivity.map((item) => (
                    <TableRow hover key={item.id}>
                      <TableCell>{item.type}</TableCell>
                      <TableCell>{item.reference}</TableCell>
                      <TableCell sx={{ maxWidth: 300, overflowWrap: 'anywhere' }}>{item.description}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{item.amount}</TableCell>
                      <TableCell>
                        <Chip size="small" label={item.status || 'Unknown'} color={statusColor(item.status)} />
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {toDate(item.createdAt)?.toLocaleString() || '—'}
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={6}>
                      <Box sx={{ py: 5, textAlign: 'center' }}>
                        <Typography variant="subtitle1">No activity found</Typography>
                        <Typography variant="body2" color="text.secondary">
                          {activity.length ? 'Try a different search or activity type.' : 'No records are available from the connected activity sources.'}
                        </Typography>
                      </Box>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Box sx={{ px: 2, py: 1.5 }}>
            <Typography variant="caption" color="text.secondary">
              This page is read-only. Records are loaded from the authenticated account APIs; unavailable sources are identified above.
            </Typography>
          </Box>
        </Card>
      </Container>
    </Page>
  );
}
