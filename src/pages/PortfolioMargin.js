// Portfolio Margin & Cross-Collateralization — frontend page
// Users can transfer collateral, view margin health, and manage cross-collateral positions.

import { useEffect, useState, useCallback, useRef } from 'react';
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
  Paper,
  TextField,
  Grid,
  MenuItem
} from '@mui/material';
import io from 'socket.io-client';
import axios from '../utils/axios';
import Page from '../components/Page';

export default function PortfolioMargin() {
  const [account, setAccount] = useState(null);
  const [positions, setPositions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [livePrices, setLivePrices] = useState({});
  const [subscribedSymbols, setSubscribedSymbols] = useState(new Set());
  const socketRef = useRef(null);

  const [transferForm, setTransferForm] = useState({ coin: 'USDT', amount: '', direction: 'to_margin' });
  const [positionForm, setPositionForm] = useState({
    symbol: 'BTC',
    side: 'LONG',
    entryPrice: '',
    quantity: '',
    leverage: 1
  });

  const fetchAccount = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await axios.get('/api/v1/margin/account');
      setAccount(res.data.data);
    } catch (err) {
      setError(err.message || 'Failed to load margin account');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchPositions = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/margin/positions');
      setPositions(res.data.data.positions || []);
    } catch {
      setPositions([]);
    }
  }, []);

  const fetchHealth = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/margin/health');
      return res.data.data;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    fetchAccount();
    fetchPositions();

    const accessToken = window.localStorage.getItem('accessToken');
    const socket = io(
      process.env.REACT_APP_NODE_CLIENT_ENV === 'production' ? 'https://api-cr.onrender.com' : 'http://localhost:5001',
      {
        auth: { token: accessToken },
        transports: ['websocket', 'polling']
      }
    );

    socketRef.current = socket;

    socket.on('connect', () => {
      console.log('Price WebSocket connected:', socket.id);
    });

    socket.on('connect_error', (err) => {
      console.error('Price WebSocket connection error:', err.message);
    });

    socket.on('price-update', (data) => {
      setLivePrices((prev) => ({ ...prev, [data.symbol]: data }));
    });

    // Subscribe to price rooms for each open position symbol
    positions.forEach((pos) => {
      if (!subscribedSymbols.has(pos.symbol)) {
        socket.emit('join-price-room', pos.symbol);
        setSubscribedSymbols((prev) => new Set([...prev, pos.symbol]));
      }
    });

    return () => {
      subscribedSymbols.forEach((symbol) => socket.emit('leave-price-room', symbol));
      socket.disconnect();
    };
  }, [fetchAccount, fetchPositions, positions, subscribedSymbols]);

  const handleTransfer = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await axios.post('/api/v1/margin/transfer', transferForm);
      setTransferForm({ ...transferForm, amount: '' });
      fetchAccount();
      fetchPositions();
      fetchHealth();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Transfer failed');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenPosition = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await axios.post('/api/v1/margin/position', {
        ...positionForm,
        entryPrice: Number(positionForm.entryPrice),
        quantity: Number(positionForm.quantity),
        leverage: Number(positionForm.leverage)
      });
      setPositionForm({ ...positionForm, entryPrice: '', quantity: '', leverage: 1 });
      fetchAccount();
      fetchPositions();
      fetchHealth();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Failed to open position');
    } finally {
      setLoading(false);
    }
  };

  const handleClosePosition = async (id) => {
    setLoading(true);
    setError(null);
    try {
      await axios.delete(`/api/v1/margin/position/${id}`);
      fetchAccount();
      fetchPositions();
      fetchHealth();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Failed to close position');
    } finally {
      setLoading(false);
    }
  };

  const handleSubscribePrice = (symbol) => {
    const socket = socketRef.current;
    if (!socket || subscribedSymbols.has(symbol)) return;
    socket.emit('join-price-room', symbol);
    setSubscribedSymbols((prev) => new Set([...prev, symbol]));
  };

  const handleUnsubscribePrice = (symbol) => {
    const socket = socketRef.current;
    if (!socket || !subscribedSymbols.has(symbol)) return;
    socket.emit('leave-price-room', symbol);
    setSubscribedSymbols((prev) => {
      const next = new Set(prev);
      next.delete(symbol);
      return next;
    });
    setLivePrices((prev) => {
      const next = { ...prev };
      delete next[symbol];
      return next;
    });
  };

  const health = account ? fetchHealth() : null;

  return (
    <Page title="Portfolio Margin" subtitle="Cross-collateralized margin trading with health factor monitoring">
      <Container maxWidth="lg">
        {error && <Alert severity="error">{error}</Alert>}

        <Grid container spacing={3}>
          {/* Account Overview */}
          <Grid item xs={12}>
            <Card>
              <CardHeader title="Margin Account Overview" />
              <CardContent>
                {loading && <Typography>Loading margin account…</Typography>}
                {!loading && account && (
                  <Grid container spacing={2}>
                    <Grid item xs={12} sm={4}>
                      <Paper sx={{ p: 2, textAlign: 'center' }}>
                        <Typography variant="overline" color="text.secondary">
                          Max Leverage
                        </Typography>
                        <Typography variant="h4">{account.max_leverage}x</Typography>
                      </Paper>
                    </Grid>
                    <Grid item xs={12} sm={4}>
                      <Paper sx={{ p: 2, textAlign: 'center' }}>
                        <Typography variant="overline" color="text.secondary">
                          Status
                        </Typography>
                        <Chip
                          label={account.is_active ? 'Active' : 'Inactive'}
                          color={account.is_active ? 'success' : 'error'}
                          size="small"
                          sx={{ mt: 1 }}
                        />
                      </Paper>
                    </Grid>
                    <Grid item xs={12} sm={4}>
                      <Paper sx={{ p: 2, textAlign: 'center' }}>
                        <Typography variant="overline" color="text.secondary">
                          Collateral Balance
                        </Typography>
                        <Typography variant="h5">
                          {Object.entries(account.collateral_balances || {})
                            .reduce((sum, [, bal]) => sum + Number(bal), 0)
                            .toFixed(4)}{' '}
                          USDT
                        </Typography>
                      </Paper>
                    </Grid>
                  </Grid>
                )}
                {!loading && !account && (
                  <Typography color="text.secondary">
                    No margin account found. Call GET /api/v1/margin/account first.
                  </Typography>
                )}
              </CardContent>
            </Card>
          </Grid>

          {/* Health Factor */}
          {health && (
            <Grid item xs={12}>
              <Card>
                <CardHeader title="Margin Health Factor" />
                <CardContent>
                  <Grid container spacing={2}>
                    <Grid item xs={12} sm={6}>
                      <Paper
                        sx={{
                          p: 2,
                          textAlign: 'center',
                          border: health.isLiquidationRisk ? '2px solid #f44336' : '1px solid'
                        }}
                      >
                        <Typography variant="overline" color="text.secondary">
                          Equity
                        </Typography>
                        <Typography variant="h4">{health.equity} USDT</Typography>
                      </Paper>
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <Paper
                        sx={{
                          p: 2,
                          textAlign: 'center',
                          border: health.isLiquidationRisk ? '2px solid #f44336' : '1px solid'
                        }}
                      >
                        <Typography variant="overline" color="text.secondary">
                          Maintenance Margin
                        </Typography>
                        <Typography variant="h4">{health.maintenanceMarginRequired} USDT</Typography>
                      </Paper>
                    </Grid>
                  </Grid>
                  <Box sx={{ mt: 2, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 2 }}>
                    <Typography variant="h3">{health.marginLevel}</Typography>
                    <Chip
                      label={health.isLiquidationRisk ? 'Liquidation Risk' : 'Healthy'}
                      color={health.isLiquidationRisk ? 'error' : 'success'}
                      size="small"
                    />
                  </Box>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center' }}>
                    Margin level below 100% indicates liquidation risk
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
          )}

          {/* Transfer Collateral */}
          <Grid item xs={12} md={6}>
            <Card>
              <CardHeader title="Transfer Collateral" />
              <CardContent>
                <form onSubmit={handleTransfer}>
                  <Grid container spacing={2}>
                    <Grid item xs={12}>
                      <TextField
                        select
                        fullWidth
                        label="Coin"
                        value={transferForm.coin}
                        onChange={(e) => setTransferForm({ ...transferForm, coin: e.target.value })}
                      >
                        <MenuItem value="USDT">USDT</MenuItem>
                        <MenuItem value="BTC">BTC</MenuItem>
                        <MenuItem value="ETH">ETH</MenuItem>
                      </TextField>
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        label="Amount"
                        type="number"
                        step="0.00000001"
                        value={transferForm.amount}
                        onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })}
                        placeholder="0.00"
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        select
                        fullWidth
                        label="Direction"
                        value={transferForm.direction}
                        onChange={(e) => setTransferForm({ ...transferForm, direction: e.target.value })}
                      >
                        <MenuItem value="to_margin">To Margin Account</MenuItem>
                        <MenuItem value="from_margin">From Margin Account</MenuItem>
                      </TextField>
                    </Grid>
                    <Grid item xs={12}>
                      <Button
                        type="submit"
                        fullWidth
                        variant="contained"
                        disabled={loading || !transferForm.amount || Number(transferForm.amount) <= 0}
                      >
                        Transfer
                      </Button>
                    </Grid>
                  </Grid>
                </form>
              </CardContent>
            </Card>
          </Grid>

          {/* Open Position */}
          <Grid item xs={12} md={6}>
            <Card>
              <CardHeader title="Open Position" />
              <CardContent>
                <form onSubmit={handleOpenPosition}>
                  <Grid container spacing={2}>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        label="Symbol"
                        value={positionForm.symbol}
                        onChange={(e) => setPositionForm({ ...positionForm, symbol: e.target.value.toUpperCase() })}
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        label="Side"
                        select
                        value={positionForm.side}
                        onChange={(e) => setPositionForm({ ...positionForm, side: e.target.value })}
                      >
                        <MenuItem value="LONG">LONG</MenuItem>
                        <MenuItem value="SHORT">SHORT</MenuItem>
                      </TextField>
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        label="Entry Price"
                        type="number"
                        step="0.00000001"
                        value={positionForm.entryPrice}
                        onChange={(e) => setPositionForm({ ...positionForm, entryPrice: e.target.value })}
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        label="Quantity"
                        type="number"
                        step="0.00000001"
                        value={positionForm.quantity}
                        onChange={(e) => setPositionForm({ ...positionForm, quantity: e.target.value })}
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        label="Leverage"
                        type="number"
                        value={positionForm.leverage}
                        onChange={(e) => setPositionForm({ ...positionForm, leverage: Number(e.target.value) })}
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <Button
                        type="submit"
                        fullWidth
                        variant="contained"
                        disabled={loading || !positionForm.entryPrice || !positionForm.quantity}
                      >
                        Open Position
                      </Button>
                    </Grid>
                  </Grid>
                </form>
              </CardContent>
            </Card>
          </Grid>

          {/* Open Positions */}
          <Grid item xs={12}>
            <Card>
              <CardHeader title="Open Positions" />
              <CardContent>
                {loading && <Typography>Loading positions…</Typography>}
                {!loading && positions.length === 0 && (
                  <Typography color="text.secondary">No open positions.</Typography>
                )}
                {!loading && positions.length > 0 && (
                  <TableContainer>
                    <Table>
                      <TableHead>
                        <TableRow>
                          <TableCell>Symbol</TableCell>
                          <TableCell>Side</TableCell>
                          <TableCell>Entry Price</TableCell>
                          <TableCell>Quantity</TableCell>
                          <TableCell>Notional Value</TableCell>
                          <TableCell>Maintenance Req</TableCell>
                          <TableCell>Action</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {positions.map((pos) => {
                          const notional = Number(pos.entry_price) * Number(pos.quantity);
                          return (
                            <TableRow key={pos.id}>
                              <TableCell>{pos.symbol}</TableCell>
                              <TableCell>
                                <Chip
                                  label={pos.side}
                                  color={pos.side === 'LONG' ? 'primary' : 'secondary'}
                                  size="small"
                                />
                              </TableCell>
                              <TableCell>{Number(pos.entry_price).toFixed(8)}</TableCell>
                              <TableCell>{Number(pos.quantity).toFixed(8)}</TableCell>
                              <TableCell>{notional.toFixed(4)}</TableCell>
                              <TableCell>{(notional * Number(pos.maintenance_margin_req)).toFixed(4)}</TableCell>
                              <TableCell>
                                <Button variant="outlined" size="small" onClick={() => handleClosePosition(pos.id)}>
                                  Close
                                </Button>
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
          </Grid>

          {/* Live Price Feed */}
          <Grid item xs={12}>
            <Card>
              <CardHeader title="Live Price Feed" />
              <CardContent>
                <Box sx={{ mb: 2, display: 'flex', gap: 2, flexWrap: 'wrap' }}>
                  {positions.length > 0 ? (
                    positions.map((pos) => (
                      <Button
                        key={pos.symbol}
                        size="small"
                        variant={subscribedSymbols.has(pos.symbol) ? 'contained' : 'outlined'}
                        onClick={() =>
                          subscribedSymbols.has(pos.symbol)
                            ? handleUnsubscribePrice(pos.symbol)
                            : handleSubscribePrice(pos.symbol)
                        }
                      >
                        {subscribedSymbols.has(pos.symbol) ? `Unsubscribe ${pos.symbol}` : `Subscribe ${pos.symbol}`}
                      </Button>
                    ))
                  ) : (
                    <Typography color="text.secondary">Open a position to subscribe to its price feed.</Typography>
                  )}
                </Box>

                {Object.keys(livePrices).length === 0 && !loading && (
                  <Typography color="text.secondary">No live price updates yet.</Typography>
                )}

                {Object.keys(livePrices).length > 0 && (
                  <TableContainer>
                    <Table>
                      <TableHead>
                        <TableRow>
                          <TableCell>Symbol</TableCell>
                          <TableCell>Bid</TableCell>
                          <TableCell>Ask</TableCell>
                          <TableCell>Mid Price</TableCell>
                          <TableCell>24h Volume</TableCell>
                          <TableCell>24h Change</TableCell>
                          <TableCell>Updated</TableCell>
                          <TableCell>Action</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {Object.entries(livePrices).map(([symbol, data]) => (
                          <TableRow key={symbol}>
                            <TableCell>
                              <Chip label={symbol} size="small" />
                            </TableCell>
                            <TableCell>{data.bid?.toFixed(2)}</TableCell>
                            <TableCell>{data.ask?.toFixed(2)}</TableCell>
                            <TableCell>{data.midPrice?.toFixed(2)}</TableCell>
                            <TableCell>{data.volume24h?.toLocaleString()}</TableCell>
                            <TableCell>
                              <Chip
                                label={`${data.priceChange24h >= 0 ? '+' : ''}${data.priceChange24h?.toFixed(2)}%`}
                                color={data.priceChange24h >= 0 ? 'success' : 'error'}
                                size="small"
                              />
                            </TableCell>
                            <TableCell>{new Date(data.timestamp).toLocaleTimeString()}</TableCell>
                            <TableCell>
                              {subscribedSymbols.has(symbol) && (
                                <Button variant="outlined" size="small" onClick={() => handleUnsubscribePrice(symbol)}>
                                  Unsubscribe
                                </Button>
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
          </Grid>
        </Grid>
      </Container>
    </Page>
  );
}
