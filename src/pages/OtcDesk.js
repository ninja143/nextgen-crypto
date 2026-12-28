// OTC Trading Desk & Block Trades (#19) — zero-slippage over-the-counter
// execution: place block orders against a live reference mid, settle at
// the limit price with no market impact, and track the settlement ledger.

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

const OTC_SYMBOLS = ['BTC', 'ETH', 'BNB'];

export default function OtcDesk() {
  const [orders, setOrders] = useState([]);
  const [executions, setExecutions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // new block-trade form
  const [side, setSide] = useState('BUY');
  const [symbol, setSymbol] = useState('BTC');
  const [quantity, setQuantity] = useState('');
  const [limitPrice, setLimitPrice] = useState('');
  const [quote, setQuote] = useState(null);

  // settle confirmation dialog
  const [settleTarget, setSettleTarget] = useState(null);

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  const fetchOrders = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/otc/orders');
      setOrders(res.data.data?.orders || []);
    } catch {
      setOrders([]);
    }
  }, []);

  const fetchExecutions = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/otc/executions');
      setExecutions(res.data.data?.executions || []);
    } catch {
      setExecutions([]);
    }
  }, []);

  useEffect(() => {
    fetchOrders();
    fetchExecutions();
  }, [fetchOrders, fetchExecutions]);

  const refresh = useCallback(async () => {
    await Promise.all([fetchOrders(), fetchExecutions()]);
  }, [fetchOrders, fetchExecutions]);

  const resetForm = () => {
    setQuantity('');
    setLimitPrice('');
    setQuote(null);
  };

  const placeOrder = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const body = { side, symbol, quantity };
      if (limitPrice) body.limitPrice = limitPrice;
      const res = await axios.post('/api/v1/otc/orders', body);
      setQuote(res.data.data?.referencePrice || null);
      flash('Block trade order placed — reference mid captured, no slippage');
      resetForm();
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to place OTC order');
    } finally {
      setLoading(false);
    }
  };

  const cancelOrder = async (id) => {
    setLoading(true);
    try {
      await axios.post(`/api/v1/otc/orders/${id}/cancel`);
      flash('Order cancelled');
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to cancel order');
    } finally {
      setLoading(false);
    }
  };

  const settleOrder = async (id) => {
    setLoading(true);
    setSettleTarget(null);
    try {
      await axios.post(`/api/v1/otc/orders/${id}/execute`);
      flash('Block trade settled at zero slippage');
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'OTC execution failed');
    } finally {
      setLoading(false);
    }
  };

  const sideColor = { BUY: 'success', SELL: 'error' };
  const statusColor = { PENDING: 'warning', FILLED: 'success', CANCELLED: 'default' };
  const execStatusColor = { COMPLETED: 'success', FAILED: 'error' };

  return (
    <Page title="OTC Desk" subtitle="Zero-slippage block trades for large orders">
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
            title="New Block Trade"
            subheader="Price is captured live at placement; settlement happens exactly at your limit with zero market impact"
          />
          <CardContent>
            <Box component="form" onSubmit={placeOrder} sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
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
                label="Symbol"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                sx={{ width: 140 }}
              >
                {OTC_SYMBOLS.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                size="small"
                label="Quantity"
                type="number"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                inputProps={{ min: 0.00000001 }}
                sx={{ width: 180 }}
              />
              <TextField
                size="small"
                label="Limit Price (optional)"
                type="number"
                value={limitPrice}
                onChange={(e) => setLimitPrice(e.target.value)}
                inputProps={{ min: 0.00000001 }}
                helperText="Blank = settle at the captured reference mid"
                sx={{ width: 260 }}
              />
              <Button type="submit" size="small" variant="contained" disabled={loading || !quantity}>
                Place Order
              </Button>
            </Box>
            {quote !== null && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                Last captured reference mid: {Number(quote).toLocaleString()} USDT
              </Typography>
            )}
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Block Trade Orders"
            action={
              <Button size="small" variant="text" onClick={fetchOrders}>
                Refresh
              </Button>
            }
          />
          <CardContent>
            {orders.length === 0 ? (
              <Typography color="text.secondary">No OTC orders yet. Place a block trade above.</Typography>
            ) : (
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell>Id</TableCell>
                      <TableCell>Side</TableCell>
                      <TableCell>Symbol</TableCell>
                      <TableCell>Quantity</TableCell>
                      <TableCell>Limit</TableCell>
                      <TableCell>Ref. Mid</TableCell>
                      <TableCell>Notional (USDT)</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {orders.map((o) => (
                      <TableRow key={o.id}>
                        <TableCell>#{o.id}</TableCell>
                        <TableCell>
                          <Chip size="small" label={o.side} color={sideColor[o.side] || 'default'} />
                        </TableCell>
                        <TableCell>{o.symbol}</TableCell>
                        <TableCell>{Number(o.quantity).toLocaleString()}</TableCell>
                        <TableCell>{o.limit_price ? Number(o.limit_price).toLocaleString() : 'at ref. mid'}</TableCell>
                        <TableCell>{Number(o.reference_price).toLocaleString()}</TableCell>
                        <TableCell>{Number(o.notional_usdt).toLocaleString()}</TableCell>
                        <TableCell>
                          <Chip size="small" label={o.status} color={statusColor[o.status] || 'default'} />
                        </TableCell>
                        <TableCell>
                          {o.status === 'PENDING' && (
                            <Box sx={{ display: 'flex', gap: 1 }}>
                              <Button
                                size="small"
                                variant="outlined"
                                disabled={loading}
                                onClick={() => setSettleTarget(o)}
                              >
                                Settle
                              </Button>
                              <Button size="small" color="error" disabled={loading} onClick={() => cancelOrder(o.id)}>
                                Cancel
                              </Button>
                            </Box>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Settlement Ledger" subheader="Completed and failed OTC executions" />
          <CardContent>
            {executions.length === 0 ? (
              <Typography color="text.secondary">No settlements yet.</Typography>
            ) : (
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell>Order</TableCell>
                      <TableCell>Side</TableCell>
                      <TableCell>Symbol</TableCell>
                      <TableCell>Quantity</TableCell>
                      <TableCell>Exec. Price</TableCell>
                      <TableCell>Notional</TableCell>
                      <TableCell>Fee</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>At</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {executions.map((x) => (
                      <TableRow key={x.id}>
                        <TableCell>#{x.order_id}</TableCell>
                        <TableCell>
                          <Chip size="small" label={x.side} color={sideColor[x.side] || 'default'} />
                        </TableCell>
                        <TableCell>{x.symbol}</TableCell>
                        <TableCell>{Number(x.quantity).toLocaleString()}</TableCell>
                        <TableCell>{Number(x.execution_price).toLocaleString()}</TableCell>
                        <TableCell>{Number(x.notional_usdt).toLocaleString()}</TableCell>
                        <TableCell>{Number(x.fee_usdt).toLocaleString()}</TableCell>
                        <TableCell>
                          <Chip size="small" label={x.status} color={execStatusColor[x.status] || 'default'} />
                        </TableCell>
                        <TableCell>{new Date(x.created_at).toLocaleString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        <Dialog open={!!settleTarget} onClose={() => setSettleTarget(null)}>
          <DialogTitle>
            Settle #{settleTarget?.id} — {settleTarget?.symbol} {settleTarget?.side}
          </DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              Settles {settleTarget ? Number(settleTarget.quantity).toLocaleString() : ''} {settleTarget?.symbol} at{' '}
              {settleTarget?.limit_price
                ? Number(settleTarget.limit_price).toLocaleString()
                : `reference mid ${Number(settleTarget?.reference_price || 0).toLocaleString()}`}{' '}
              USDT — zero slippage. A 0.1% desk fee applies to the notional.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setSettleTarget(null)}>Cancel</Button>
            <Button variant="contained" disabled={loading} onClick={() => settleOrder(settleTarget.id)}>
              Settle Order
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Page>
  );
}
