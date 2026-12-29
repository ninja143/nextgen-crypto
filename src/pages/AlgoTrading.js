// Algo Execution Desk (#4) — TWAP / VWAP order slicing: split large
// intents into timed slices, auto-settled at the mark price by the server
// scheduler, with a per-slice execution ledger and progress tracking.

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
  LinearProgress,
  TextField,
  MenuItem,
  Typography
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const PAIRS = ['BTC/USDT', 'ETH/USDT', 'BNB/USDT'];
const STRATEGIES = ['TWAP', 'VWAP'];

export default function AlgoTrading() {
  const [orders, setOrders] = useState([]);
  const [slices, setSlices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // new algo plan form
  const [pair, setPair] = useState('BTC/USDT');
  const [side, setSide] = useState('BUY');
  const [strategy, setStrategy] = useState('TWAP');
  const [totalQuantity, setTotalQuantity] = useState('');
  const [slicesCount, setSlicesCount] = useState('10');
  const [intervalSec, setIntervalSec] = useState('60');
  const [limitPrice, setLimitPrice] = useState('');
  const [planQuote, setPlanQuote] = useState(null);

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  const fetchOrders = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/algo/orders');
      setOrders(res.data.data?.orders || []);
    } catch {
      setOrders([]);
    }
  }, []);

  const fetchSlices = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/algo/slices');
      setSlices(res.data.data?.slices || []);
    } catch {
      setSlices([]);
    }
  }, []);

  useEffect(() => {
    fetchOrders();
    fetchSlices();
  }, [fetchOrders, fetchSlices]);

  const refresh = useCallback(async () => {
    await Promise.all([fetchOrders(), fetchSlices()]);
  }, [fetchOrders, fetchSlices]);

  const createPlan = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const body = {
        pair,
        side,
        strategy,
        totalQuantity,
        slices: Number(slicesCount),
        intervalSec: Number(intervalSec)
      };
      if (limitPrice) body.limitPrice = limitPrice;
      const res = await axios.post('/api/v1/algo/orders', body);
      const qs = res.data.data?.sliceQuantities;
      if (Array.isArray(qs) && qs.length) {
        setPlanQuote({ total: qs.reduce((a, b) => a + Number(b), 0), perSlice: Number((qs[0] || 0).toFixed(8)) });
      }
      flash(`${strategy} plan started — ${body.slices} slices every ${body.intervalSec}s`);
      setTotalQuantity('');
      setLimitPrice('');
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to create algo plan');
    } finally {
      setLoading(false);
    }
  };

  const cancelOrder = async (id) => {
    setLoading(true);
    try {
      await axios.post(`/api/v1/algo/orders/${id}/cancel`);
      flash('Algo plan cancelled — pending slices removed');
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to cancel algo plan');
    } finally {
      setLoading(false);
    }
  };

  const sideColor = { BUY: 'success', SELL: 'error' };
  const orderStatusColor = { RUNNING: 'info', COMPLETED: 'success', CANCELLED: 'default' };
  const sliceStatusColor = { PENDING: 'warning', FILLED: 'success', FAILED: 'error', CANCELLED: 'default' };

  const fmt = (v) => Number(v ?? 0).toLocaleString(undefined, { maximumFractionDigits: 8 });

  return (
    <Page title="Algo Trading" subtitle="TWAP / VWAP execution — split large orders into timed auto-settled slices">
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
            title="New Algo Plan"
            subheader="Slices auto-settle at the mark price every interval. An optional limit caps the fill price per slice"
          />
          <CardContent>
            <Box component="form" onSubmit={createPlan} sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
              <TextField
                select
                size="small"
                label="Pair"
                value={pair}
                onChange={(e) => setPair(e.target.value)}
                sx={{ width: 140 }}
              >
                {PAIRS.map((p) => (
                  <MenuItem key={p} value={p}>
                    {p}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label="Side"
                value={side}
                onChange={(e) => setSide(e.target.value)}
                sx={{ width: 120 }}
              >
                <MenuItem value="BUY">Buy</MenuItem>
                <MenuItem value="SELL">Sell</MenuItem>
              </TextField>
              <TextField
                select
                size="small"
                label="Strategy"
                value={strategy}
                onChange={(e) => setStrategy(e.target.value)}
                sx={{ width: 130 }}
              >
                {STRATEGIES.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s === 'TWAP' ? 'TWAP (equal slices)' : 'VWAP (volume-weighted)'}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                size="small"
                label="Total Quantity"
                type="number"
                value={totalQuantity}
                onChange={(e) => setTotalQuantity(e.target.value)}
                inputProps={{ min: 0.00000001 }}
                sx={{ width: 160 }}
              />
              <TextField
                size="small"
                label="Slices (2-50)"
                type="number"
                value={slicesCount}
                onChange={(e) => setSlicesCount(e.target.value)}
                inputProps={{ min: 2, max: 50 }}
                sx={{ width: 130 }}
              />
              <TextField
                size="small"
                label="Interval (sec)"
                type="number"
                value={intervalSec}
                onChange={(e) => setIntervalSec(e.target.value)}
                inputProps={{ min: 2, max: 3600 }}
                sx={{ width: 140 }}
              />
              <TextField
                size="small"
                label="Limit Price (optional)"
                type="number"
                value={limitPrice}
                onChange={(e) => setLimitPrice(e.target.value)}
                inputProps={{ min: 0.00000001 }}
                helperText="Blank = fill at mark price"
                sx={{ width: 200 }}
              />
              <Button type="submit" size="small" variant="contained" disabled={loading || !totalQuantity}>
                Start Plan
              </Button>
            </Box>
            {planQuote && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                Plan total {fmt(planQuote.total)} — ≈ {fmt(planQuote.perSlice)} per slice
              </Typography>
            )}
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Algo Plans"
            action={
              <Button size="small" variant="text" onClick={refresh}>
                Refresh
              </Button>
            }
          />
          <CardContent>
            {orders.length === 0 ? (
              <Typography color="text.secondary">No algo plans yet. Start a TWAP or VWAP plan above.</Typography>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Id</TableCell>
                      <TableCell>Pair</TableCell>
                      <TableCell>Side</TableCell>
                      <TableCell>Strategy</TableCell>
                      <TableCell>Quantity</TableCell>
                      <TableCell>Slices</TableCell>
                      <TableCell>Interval</TableCell>
                      <TableCell>Limit</TableCell>
                      <TableCell>Avg Price</TableCell>
                      <TableCell>Fee (USDT)</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell sx={{ minWidth: 160 }}>Progress</TableCell>
                      <TableCell>Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {orders.map((o) => {
                      const totalSlices = Number(o.total_slices || o.slices || 0);
                      const filledSlices = Number(o.filled_slices || 0);
                      const failedSlices = Number(o.failed_slices || 0);
                      const pct = totalSlices ? Math.round(((filledSlices + failedSlices) / totalSlices) * 100) : 0;
                      return (
                        <TableRow key={o.id}>
                          <TableCell>#{o.id}</TableCell>
                          <TableCell>{o.pair}</TableCell>
                          <TableCell>
                            <Chip size="small" label={o.side} color={sideColor[o.side] || 'default'} />
                          </TableCell>
                          <TableCell>{o.strategy}</TableCell>
                          <TableCell>
                            {fmt(o.filled_quantity)} / {fmt(o.total_quantity)}
                          </TableCell>
                          <TableCell>
                            {filledSlices}/{totalSlices}
                            {failedSlices > 0 && (
                              <Chip size="small" label={`${failedSlices} failed`} color="error" sx={{ ml: 1 }} />
                            )}
                          </TableCell>
                          <TableCell>{o.interval_sec}s</TableCell>
                          <TableCell>{o.limit_price ? fmt(o.limit_price) : 'mark'}</TableCell>
                          <TableCell>{o.avg_price ? fmt(o.avg_price) : '—'}</TableCell>
                          <TableCell>{fmt(o.total_fee)}</TableCell>
                          <TableCell>
                            <Chip size="small" label={o.status} color={orderStatusColor[o.status] || 'default'} />
                          </TableCell>
                          <TableCell>
                            <LinearProgress variant="determinate" value={pct} size="small" />
                          </TableCell>
                          <TableCell>
                            {o.status === 'RUNNING' && (
                              <Button size="small" color="error" disabled={loading} onClick={() => cancelOrder(o.id)}>
                                Cancel
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title="Slice Execution Ledger"
            subheader="Per-slice settlements, failures and cancellations (latest 100)"
          />
          <CardContent>
            {slices.length === 0 ? (
              <Typography color="text.secondary">No slice executions yet.</Typography>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Plan</TableCell>
                      <TableCell>Pair</TableCell>
                      <TableCell>Side</TableCell>
                      <TableCell>Strategy</TableCell>
                      <TableCell>slice</TableCell>
                      <TableCell>Quantity</TableCell>
                      <TableCell>Exec. Price</TableCell>
                      <TableCell>Notional</TableCell>
                      <TableCell>Fee</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>At</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {slices.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>#{s.algo_order_id_ref ?? s.algo_order_id}</TableCell>
                        <TableCell>{s.pair}</TableCell>
                        <TableCell>
                          <Chip size="small" label={s.side} color={sideColor[s.side] || 'default'} />
                        </TableCell>
                        <TableCell>{s.strategy}</TableCell>
                        <TableCell>{s.slice_number}</TableCell>
                        <TableCell>{fmt(s.quantity)}</TableCell>
                        <TableCell>{s.execution_price ? fmt(s.execution_price) : '—'}</TableCell>
                        <TableCell>{s.notional_usdt ? fmt(s.notional_usdt) : '—'}</TableCell>
                        <TableCell>{s.fee_usdt ? fmt(s.fee_usdt) : '—'}</TableCell>
                        <TableCell>
                          <Chip size="small" label={s.status} color={sliceStatusColor[s.status] || 'default'} />
                        </TableCell>
                        <TableCell>{s.filled_at ? new Date(s.filled_at).toLocaleString() : '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>
      </Box>
    </Page>
  );
}
