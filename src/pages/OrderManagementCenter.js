/* eslint-disable prettier/prettier */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '@iconify/react';
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Container,
  Dialog, DialogActions, DialogContent, DialogTitle, FormControl, InputLabel,
  MenuItem, Select, Skeleton, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Typography
} from '@mui/material';
import api from '../utils/axios';
import Page from '../components/Page';

const STATUS_OPTIONS = ['ALL', 'PENDING', 'FILLED', 'PARTIALLY_FILLED', 'TRIGGERED', 'CANCELLED', 'REJECTED'];
const formatNumber = (value, digits = 8) => {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString(undefined, { maximumFractionDigits: digits }) : '—';
};
const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};
const statusColor = (status) => {
  if (status === 'FILLED') return 'success';
  if (status === 'PENDING' || status === 'PARTIALLY_FILLED') return 'warning';
  if (status === 'REJECTED') return 'error';
  return 'default';
};

export default function OrderManagementCenter() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [status, setStatus] = useState('ALL');
  const [pair, setPair] = useState('ALL');
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const loadOrders = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const response = await api.get('/api/v1/orders');
      const list = response.data?.data?.orders;
      setOrders(Array.isArray(list) ? list : []);
    } catch (requestError) {
      setError(requestError?.message?.error || requestError?.response?.data?.message?.error || 'Orders could not be loaded. Please retry.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
    const interval = window.setInterval(() => loadOrders(true), 30000);
    return () => window.clearInterval(interval);
  }, [loadOrders]);

  const pairs = useMemo(() => [...new Set(orders.map((order) => order.pair).filter(Boolean))].sort(), [orders]);
  const visibleOrders = useMemo(() => orders.filter((order) => (
    (status === 'ALL' || String(order.status).toUpperCase() === status) &&
    (pair === 'ALL' || order.pair === pair)
  )), [orders, pair, status]);
  const counts = useMemo(() => ({
    total: orders.length,
    pending: orders.filter((order) => ['PENDING', 'PARTIALLY_FILLED'].includes(String(order.status).toUpperCase())).length,
    filled: orders.filter((order) => String(order.status).toUpperCase() === 'FILLED').length,
    cancelled: orders.filter((order) => String(order.status).toUpperCase() === 'CANCELLED').length
  }), [orders]);

  const openDetails = async (order) => {
    setSelected(order);
    setDetail(null);
    setDetailLoading(true);
    try {
      const response = await api.get(`/api/v1/orders/${order.id}`);
      setDetail(response.data?.data || null);
    } catch (requestError) {
      setError(requestError?.message?.error || requestError?.response?.data?.message?.error || 'Order details could not be loaded.');
    } finally {
      setDetailLoading(false);
    }
  };

  const cancelOrder = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    setError('');
    try {
      await api.delete(`/api/v1/orders/${cancelTarget.id}`);
      setNotice(`Order #${cancelTarget.id} cancelled.`);
      setCancelTarget(null);
      await loadOrders(true);
      if (selected?.id === cancelTarget.id) {
        setSelected(null);
        setDetail(null);
      }
    } catch (requestError) {
      setError(requestError?.message?.error || requestError?.response?.data?.message?.error || 'Order could not be cancelled.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <Page title="Order Management | NextGen Crypto">
      <Container maxWidth="xl">
        <Stack spacing={3}>
          <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} justifyContent="space-between" spacing={2}>
            <Box>
              <Typography component="h1" variant="h3" sx={{ fontSize: { xs: '1.65rem', md: '2rem' } }}>Orders & execution history</Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>Review your submitted orders, execution status and associated trade details.</Typography>
            </Box>
            <Button variant="outlined" onClick={() => loadOrders(true)} disabled={refreshing} startIcon={<Icon icon="carbon:renew" />}>
              {refreshing ? 'Refreshing…' : 'Refresh orders'}
            </Button>
          </Stack>

          {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
          {notice && <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert>}

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, minmax(0, 1fr))' }, gap: 2 }}>
            {[
              { label: 'Total orders', value: counts.total },
              { label: 'Open / pending', value: counts.pending },
              { label: 'Filled', value: counts.filled },
              { label: 'Cancelled', value: counts.cancelled }
            ].map((item) => (
              <Card key={item.label}><CardContent>
                <Typography variant="body2" color="text.secondary">{item.label}</Typography>
                <Typography variant="h4" sx={{ mt: 1, fontVariantNumeric: 'tabular-nums' }}>{loading ? <Skeleton width={48} /> : item.value}</Typography>
              </CardContent></Card>
            ))}
          </Box>

          <Card>
            <CardContent>
              <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} spacing={2}>
                <Typography variant="h6" sx={{ flexGrow: 1 }}>Order ledger</Typography>
                <FormControl size="small" sx={{ minWidth: 160 }}>
                  <InputLabel id="order-status-label">Status</InputLabel>
                  <Select labelId="order-status-label" value={status} label="Status" onChange={(event) => setStatus(event.target.value)}>
                    {STATUS_OPTIONS.map((option) => <MenuItem key={option} value={option}>{option === 'ALL' ? 'All statuses' : option.replaceAll('_', ' ')}</MenuItem>)}
                  </Select>
                </FormControl>
                <FormControl size="small" sx={{ minWidth: 160 }}>
                  <InputLabel id="order-pair-label">Market</InputLabel>
                  <Select labelId="order-pair-label" value={pair} label="Market" onChange={(event) => setPair(event.target.value)}>
                    <MenuItem value="ALL">All markets</MenuItem>
                    {pairs.map((item) => <MenuItem key={item} value={item}>{item}</MenuItem>)}
                  </Select>
                </FormControl>
              </Stack>
            </CardContent>
            <TableContainer sx={{ overflowX: 'auto' }}>
              <Table size="small" sx={{ minWidth: 850 }} aria-label="Your orders">
                <TableHead><TableRow>
                  <TableCell>Order</TableCell><TableCell>Market</TableCell><TableCell>Side</TableCell>
                  <TableCell>Type</TableCell><TableCell align="right">Price</TableCell>
                  <TableCell align="right">Amount</TableCell><TableCell align="right">Filled</TableCell>
                  <TableCell>Status</TableCell><TableCell>Created</TableCell><TableCell align="right">Actions</TableCell>
                </TableRow></TableHead>
                <TableBody>
                  {loading && !orders.length ? Array.from({ length: 4 }).map((_, index) => (
                    <TableRow key={index}><TableCell colSpan={10}><Skeleton /></TableCell></TableRow>
                  )) : visibleOrders.map((order) => {
                    const orderStatus = String(order.status || '').toUpperCase();
                    return (
                      <TableRow hover key={order.id}>
                        <TableCell>#{order.id}</TableCell>
                        <TableCell>{order.pair || '—'}</TableCell>
                        <TableCell><Chip size="small" color={String(order.side).toLowerCase() === 'buy' ? 'success' : 'error'} label={String(order.side || '—').toUpperCase()} /></TableCell>
                        <TableCell>{String(order.type || '—').replaceAll('_', ' ').toUpperCase()}</TableCell>
                        <TableCell align="right">{formatNumber(order.price, 8)}</TableCell>
                        <TableCell align="right">{formatNumber(order.amount)}</TableCell>
                        <TableCell align="right">{formatNumber(order.filled)}</TableCell>
                        <TableCell><Chip size="small" color={statusColor(orderStatus)} label={orderStatus || 'UNKNOWN'} /></TableCell>
                        <TableCell>{formatDate(order.created_at)}</TableCell>
                        <TableCell align="right">
                          <Stack direction="row" justifyContent="flex-end" spacing={0.5}>
                            <Button size="small" onClick={() => openDetails(order)}>Details</Button>
                            {orderStatus === 'PENDING' && <Button size="small" color="error" onClick={() => setCancelTarget(order)}>Cancel</Button>}
                          </Stack>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {!loading && !visibleOrders.length && <TableRow><TableCell colSpan={10}>
                    <Box sx={{ py: 5, textAlign: 'center' }}>
                      <Typography color="text.secondary">{orders.length ? 'No orders match the selected filters.' : 'No orders have been submitted yet.'}</Typography>
                    </Box>
                  </TableCell></TableRow>}
                </TableBody>
              </Table>
            </TableContainer>
            <Box sx={{ px: 2, py: 1.5 }}>
              <Typography variant="caption" color="text.secondary">Order records are loaded from your authenticated account. Pending orders can be cancelled through the existing API; this page does not submit new orders.</Typography>
            </Box>
          </Card>
        </Stack>
      </Container>

      <Dialog open={Boolean(selected)} onClose={() => setSelected(null)} fullWidth maxWidth="sm">
        <DialogTitle>Order details {selected ? `#${selected.id}` : ''}</DialogTitle>
        <DialogContent dividers>
          {detailLoading && <Box sx={{ display: 'grid', placeItems: 'center', py: 4 }}><CircularProgress size={28} /></Box>}
          {!detailLoading && detail && (
            <Stack spacing={2}>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
                {Object.entries(detail.order || {}).filter(([key]) => ['pair', 'side', 'type', 'price', 'amount', 'filled', 'status', 'created_at'].includes(key)).map(([key, value]) => (
                  <Box key={key}>
                    <Typography variant="caption" color="text.secondary">{key.replaceAll('_', ' ')}</Typography>
                    <Typography variant="body2">{key === 'created_at' ? formatDate(value) : String(value ?? '—')}</Typography>
                  </Box>
                ))}
              </Box>
              <Typography variant="subtitle2">Associated trades</Typography>
              {Array.isArray(detail.trades) && detail.trades.length ? detail.trades.map((trade) => (
                <Box key={trade.id} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                  <Typography variant="body2">{trade.pair} · {formatNumber(trade.amount)} @ {formatNumber(trade.price)}</Typography>
                  <Typography variant="caption" color="text.secondary">{formatDate(trade.created_at)}</Typography>
                </Box>
              )) : <Typography variant="body2" color="text.secondary">No trade records are associated with this order.</Typography>}
            </Stack>
          )}
          {!detailLoading && !detail && <Typography color="text.secondary">Order details are unavailable.</Typography>}
        </DialogContent>
        <DialogActions><Button onClick={() => setSelected(null)}>Close</Button></DialogActions>
      </Dialog>

      <Dialog open={Boolean(cancelTarget)} onClose={() => !cancelling && setCancelTarget(null)}>
        <DialogTitle>Cancel pending order?</DialogTitle>
        <DialogContent>
          <Typography>Cancel order #{cancelTarget?.id} for {cancelTarget?.pair}? This action cannot be undone.</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCancelTarget(null)} disabled={cancelling}>Keep order</Button>
          <Button color="error" variant="contained" onClick={cancelOrder} disabled={cancelling}>
            {cancelling ? 'Cancelling…' : 'Confirm cancellation'}
          </Button>
        </DialogActions>
      </Dialog>
    </Page>
  );
}
