// Institutional Liquidity Router — smart order routing across
// centralized and decentralized venues, with provider health, batch
// execution, and risk analysis for institutional-grade fills.

import { useEffect, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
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
  Typography,
  Grid
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const LQ_SYMBOLS = ['BTC', 'ETH', 'BNB'];
const REALTIME_SERVER =
  process.env.REACT_APP_NODE_CLIENT_ENV === 'production' ? 'https://api-cr.onrender.com' : 'http://localhost:5001';

export default function LiquidityRouter() {
  const [providers, setProviders] = useState([]);
  const [health, setHealth] = useState({});
  const [route, setRoute] = useState(null);
  const [savedOrder, setSavedOrder] = useState(null);
  const [liveQuotes, setLiveQuotes] = useState({});
  const [socketStatus, setSocketStatus] = useState('connecting');
  const [risk, setRisk] = useState(null);
  const [batch, setBatch] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // routing form
  const [fSymbol, setFSymbol] = useState('BTC');
  const [fSide, setFSide] = useState('BUY');
  const [fQty, setFQty] = useState('');

  // risk form
  const [rSymbol, setRSymbol] = useState('BTC');
  const [rQty, setRQty] = useState('');
  const [rSide, setRSide] = useState('BUY');
  const [rLev, setRLev] = useState('1');

  // batch dialog
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchText, setBatchText] = useState(
    [
      '{"symbol":"BTC","side":"BUY","quantity":0.5}',
      '{"symbol":"ETH","side":"SELL","quantity":12}',
      '{"symbol":"BNB","side":"BUY","quantity":40}'
    ].join('\n')
  );

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  useEffect(() => {
    const token = window.localStorage.getItem('accessToken');
    if (!token) {
      setSocketStatus('disconnected');
      return undefined;
    }

    const socket = io(`${REALTIME_SERVER}/market-data`, {
      auth: { token },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      timeout: 10000
    });

    const updateQuote = (payload) => {
      if (!payload?.pair) return;
      setLiveQuotes((current) => ({
        ...current,
        [payload.pair]: {
          ...(current[payload.pair] || {}),
          ...payload,
          quote: payload.quote || current[payload.pair]?.quote,
          orderbook: payload.orderbook || current[payload.pair]?.orderbook
        }
      }));
    };

    socket.on('connect', () => {
      setSocketStatus('connected');
      ['BTC/USDT', 'ETH/USDT', 'BNB/USDT'].forEach((pair) => {
        socket.emit('market:subscribe', { pair });
      });
    });
    socket.on('disconnect', () => setSocketStatus('disconnected'));
    socket.on('connect_error', () => setSocketStatus('disconnected'));
    socket.on('market:snapshot', updateQuote);
    socket.on('market:update', updateQuote);
    socket.on('market:error', (payload) => setError(payload?.message || 'Market data subscription failed'));

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, []);

  const fetchProviders = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/liquidity/providers');
      setProviders(res.data.data?.providers || []);
    } catch {
      setProviders([]);
    }
  }, []);

  const fetchHealth = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/liquidity/health');
      const rows = res.data.data?.health || [];
      setHealth(rows.reduce((result, item) => ({ ...result, [item.venue]: item }), {}));
    } catch {
      setHealth({});
    }
  }, []);

  useEffect(() => {
    fetchProviders();
    fetchHealth();
  }, [fetchProviders, fetchHealth]);

  const runRoute = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setRoute(null);
    setSavedOrder(null);
    try {
      const clientOrderId = `router-ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await axios.post(
        '/api/v1/liquidity/orders',
        {
          symbol: fSymbol,
          side: fSide,
          quantity: fQty
        },
        {
          headers: { 'Idempotency-Key': clientOrderId }
        }
      );
      setSavedOrder(res.data.data);
      setRoute(res.data.data.decision);
      flash('Route preview saved. No order was submitted and no funds were moved.');
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Routing failed');
    } finally {
      setLoading(false);
    }
  };

  const downloadReport = async () => {
    if (!savedOrder?.id) return;
    try {
      const res = await axios.get(`/api/v1/liquidity/orders/${savedOrder.id}/report?format=csv`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `router-order-${savedOrder.id}-report.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setError('Unable to download the route report');
    }
  };

  const runRisk = async (e) => {
    e.preventDefault();
    setLoading(true);
    setRisk(null);
    setError(null);
    try {
      const params = new URLSearchParams({
        symbol: rSymbol,
        quantity: rQty,
        side: rSide,
        leverage: rLev
      });
      const res = await axios.get(`/api/v1/liquidity/risk?${params.toString()}`);
      setRisk(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Risk analysis failed');
    } finally {
      setLoading(false);
    }
  };

  const runBatch = async (e) => {
    e.preventDefault();
    setLoading(true);
    setBatch(null);
    setError(null);
    try {
      const orders = batchText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => JSON.parse(l));
      const res = await axios.post('/api/v1/liquidity/batch', { orders });
      setBatch(res.data.data);
      setBatchOpen(false);
      flash('Batch route previews created. No orders were submitted.');
    } catch (err) {
      if (err instanceof SyntaxError) {
        setError('Each batch line must be valid JSON, one order per line');
      } else {
        setError(err.response?.data?.message?.error || 'Batch execution failed');
      }
    } finally {
      setLoading(false);
    }
  };

  const typeColor = { cex: 'primary', dex: 'info' };
  const recColor = { RED: 'error', YELLOW: 'warning', GREEN: 'success' };

  return (
    <Page title="Institutional Liquidity Router" subtitle="Smart order routing across CEX and DEX venues">
      <Box sx={{ mt: 4, mx: 'auto' }}>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Live Market Data"
            subheader="Authenticated real-time quotes and order-book snapshots"
            action={
              <Chip size="small" label={socketStatus} color={socketStatus === 'connected' ? 'success' : 'default'} />
            }
          />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Pair</TableCell>
                    <TableCell>Last / Mid</TableCell>
                    <TableCell>Bid</TableCell>
                    <TableCell>Ask</TableCell>
                    <TableCell>Updated</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {['BTC/USDT', 'ETH/USDT', 'BNB/USDT'].map((pair) => {
                    const quote = liveQuotes[pair]?.quote || {};
                    return (
                      <TableRow key={pair}>
                        <TableCell>{pair}</TableCell>
                        <TableCell>
                          {quote.price ?? quote.midPrice
                            ? Number(quote.price ?? quote.midPrice).toLocaleString()
                            : 'Waiting for feed…'}
                        </TableCell>
                        <TableCell>{quote.bid == null ? '—' : Number(quote.bid).toLocaleString()}</TableCell>
                        <TableCell>{quote.ask == null ? '—' : Number(quote.ask).toLocaleString()}</TableCell>
                        <TableCell>
                          {liveQuotes[pair]?.timestamp
                            ? new Date(liveQuotes[pair].timestamp).toLocaleTimeString()
                            : '—'}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>

        {success && (
          <Alert severity="success" sx={{ mb: 2 }}>
            {success}
          </Alert>
        )}

        <Grid container spacing={3} sx={{ mb: 3 }}>
          <Grid item xs={12} md={7}>
            <Card>
              <CardHeader
                title="Smart Order Router"
                subheader="Compare healthy venue quotes and save an auditable preview"
              />
              <CardContent>
                <Box component="form" onSubmit={runRoute} sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
                  <TextField
                    select
                    size="small"
                    label="Symbol"
                    value={fSymbol}
                    onChange={(e) => setFSymbol(e.target.value)}
                    sx={{ width: 110 }}
                  >
                    {LQ_SYMBOLS.map((s) => (
                      <MenuItem key={s} value={s}>
                        {s}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    select
                    size="small"
                    label="Side"
                    value={fSide}
                    onChange={(e) => setFSide(e.target.value)}
                    sx={{ width: 110 }}
                  >
                    <MenuItem value="BUY">BUY</MenuItem>
                    <MenuItem value="SELL">SELL</MenuItem>
                  </TextField>
                  <TextField
                    size="small"
                    label="Quantity"
                    type="number"
                    value={fQty}
                    onChange={(e) => setFQty(e.target.value)}
                    inputProps={{ min: 0 }}
                    sx={{ width: 140 }}
                  />

                  <Button type="submit" size="small" variant="contained" disabled={loading || !fQty}>
                    Save Route Preview
                  </Button>
                </Box>
                {route && (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    <Alert severity="info">
                      Preview only. No exchange order has been submitted and no funds have moved.
                    </Alert>
                    <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Selected Venue
                        </Typography>
                        <Typography variant="subtitle1">{route.selectedVenue}</Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Indicative Price
                        </Typography>
                        <Typography variant="subtitle1">
                          {Number(route.selectedQuote?.price || 0).toLocaleString()}
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Estimated Fee
                        </Typography>
                        <Typography variant="subtitle1">
                          {Number(route.selectedQuote?.fee || 0).toLocaleString()} USDT
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          {route.side === 'BUY' ? 'Estimated Total Cost' : 'Estimated Net Proceeds'}
                        </Typography>
                        <Typography variant="subtitle1">
                          {Number(
                            route.side === 'BUY'
                              ? route.selectedQuote?.totalCost
                              : route.selectedQuote?.netProceeds || 0
                          ).toLocaleString()}{' '}
                          USDT
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Estimated Impact
                        </Typography>
                        <Typography variant="subtitle1">
                          {Number(route.selectedQuote?.impactBps || 0).toFixed(2)} bps
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Quote Age
                        </Typography>
                        <Typography variant="subtitle1">{route.selectedQuote?.quoteAgeMs} ms</Typography>
                      </Box>
                    </Box>
                    {savedOrder?.id && (
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Chip size="small" color="info" label={`Preview #${savedOrder.id}`} />
                        <Button size="small" variant="outlined" onClick={downloadReport}>
                          Download routing report (CSV)
                        </Button>
                      </Box>
                    )}
                    <Typography variant="subtitle2">Eligible alternatives</Typography>
                    <TableContainer>
                      <Table size="small">
                        <TableHead>
                          <TableRow>
                            <TableCell>Rank</TableCell>
                            <TableCell>Venue</TableCell>
                            <TableCell>Price</TableCell>
                            <TableCell>Fee</TableCell>
                            <TableCell>Score</TableCell>
                            <TableCell>Quote Age</TableCell>
                            <TableCell>Decision</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {[route.selectedQuote, ...(route.alternatives || [])].map((quote) => (
                            <TableRow key={quote.venue}>
                              <TableCell>{quote.rank}</TableCell>
                              <TableCell>{quote.venue}</TableCell>
                              <TableCell>{Number(quote.price).toLocaleString()}</TableCell>
                              <TableCell>{Number(quote.fee).toLocaleString()}</TableCell>
                              <TableCell>{Number(quote.score).toFixed(2)}</TableCell>
                              <TableCell>{quote.quoteAgeMs} ms</TableCell>
                              <TableCell>{quote.selected ? 'Selected' : 'Alternative'}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                    {(route.excludedVenues || []).length > 0 && (
                      <Typography variant="caption" color="text.secondary">
                        Excluded venues:{' '}
                        {route.excludedVenues.map((venue) => `${venue.venue} (${venue.exclusionReason})`).join(', ')}
                      </Typography>
                    )}
                    <Typography variant="caption" color="text.secondary">
                      Method: {route.methodology} · Generated {new Date(route.generatedAt).toLocaleString()}
                    </Typography>
                  </Box>
                )}
              </CardContent>
            </Card>
          </Grid>
          <Grid item xs={12} md={5}>
            <Card>
              <CardHeader title="Risk Analysis" subheader="VaR, margin, and recommendation for a leveraged order" />
              <CardContent>
                <Box component="form" onSubmit={runRisk} sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
                  <TextField
                    select
                    size="small"
                    label="Symbol"
                    value={rSymbol}
                    onChange={(e) => setRSymbol(e.target.value)}
                    sx={{ width: 110 }}
                  >
                    {LQ_SYMBOLS.map((s) => (
                      <MenuItem key={s} value={s}>
                        {s}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    size="small"
                    label="Quantity"
                    type="number"
                    value={rQty}
                    onChange={(e) => setRQty(e.target.value)}
                    inputProps={{ min: 0 }}
                    sx={{ width: 120 }}
                  />
                  <TextField
                    select
                    size="small"
                    label="Side"
                    value={rSide}
                    onChange={(e) => setRSide(e.target.value)}
                    sx={{ width: 100 }}
                  >
                    <MenuItem value="BUY">BUY</MenuItem>
                    <MenuItem value="SELL">SELL</MenuItem>
                  </TextField>
                  <TextField
                    size="small"
                    label="Leverage"
                    type="number"
                    value={rLev}
                    onChange={(e) => setRLev(e.target.value)}
                    inputProps={{ min: 1, max: 50 }}
                    sx={{ width: 100 }}
                  />
                  <Button type="submit" size="small" variant="outlined" disabled={loading || !rQty}>
                    Analyze
                  </Button>
                </Box>
                {risk && (
                  <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Exposure
                      </Typography>
                      <Typography variant="subtitle1">{Number(risk.exposure || 0).toLocaleString()} USDT</Typography>
                    </Box>
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        VaR 95%
                      </Typography>
                      <Typography variant="subtitle1">{Number(risk.var95 || 0).toLocaleString()}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        VaR 99%
                      </Typography>
                      <Typography variant="subtitle1">{Number(risk.var99 || 0).toLocaleString()}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Recommendation
                      </Typography>
                      <Chip
                        size="small"
                        label={risk.recommendation}
                        color={recColor[risk.recommendation] || 'default'}
                      />
                    </Box>
                  </Box>
                )}
              </CardContent>
            </Card>
          </Grid>
        </Grid>

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Liquidity Providers"
            subheader="Active venues and their health"
            action={
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button size="small" variant="text" onClick={fetchHealth}>
                  Health Check
                </Button>
                <Button size="small" variant="contained" onClick={() => setBatchOpen(true)}>
                  Batch Orders
                </Button>
              </Box>
            }
          />
          <CardContent>
            {providers.length === 0 ? (
              <Typography color="text.secondary">No providers registered.</Typography>
            ) : (
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell>Venue</TableCell>
                      <TableCell>Mode</TableCell>
                      <TableCell>Fee Rate</TableCell>
                      <TableCell>Depth</TableCell>
                      <TableCell>Max Order</TableCell>
                      <TableCell>Latency</TableCell>
                      <TableCell>Health</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {providers.map((p) => (
                      <TableRow key={p.name}>
                        <TableCell>{p.name}</TableCell>
                        <TableCell>
                          <Chip size="small" label={p.type} color={p.type === 'MOCK' ? 'info' : 'default'} />
                        </TableCell>
                        <TableCell>{p.feeRate == null ? '—' : `${(p.feeRate * 100).toFixed(3)}%`}</TableCell>
                        <TableCell>
                          {p.liquidityDepth == null ? '—' : Number(p.liquidityDepth).toLocaleString()}
                        </TableCell>
                        <TableCell>{p.maxOrderSize == null ? '—' : Number(p.maxOrderSize).toLocaleString()}</TableCell>
                        <TableCell>{p.latencyMs == null ? '—' : `${p.latencyMs} ms`}</TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={health[p.name]?.healthy ?? p.health?.healthy ? 'Healthy' : 'Disabled'}
                            color={health[p.name]?.healthy ?? p.health?.healthy ? 'success' : 'default'}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        {batch && (
          <Card>
            <CardHeader title="Batch Route Preview" subheader={batch.batchId} />
            <CardContent>
              <Alert severity="info" sx={{ mb: 2 }}>
                Preview only. Batch orders are not submitted to venues.
              </Alert>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                {batch.totalOrders} requested orders · {batch.metadata?.executionMode || 'PREVIEW_ONLY'}
              </Typography>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Symbol</TableCell>
                      <TableCell>Orders</TableCell>
                      <TableCell>Side</TableCell>
                      <TableCell>Selected Venue</TableCell>
                      <TableCell>Indicative Price</TableCell>
                      <TableCell>Status</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {Object.entries(batch.results || {}).map(([sym, result]) => (
                      <TableRow key={sym}>
                        <TableCell>{sym}</TableCell>
                        <TableCell>{(result?.individualOrders || []).length}</TableCell>
                        <TableCell>{result?.route?.side || '—'}</TableCell>
                        <TableCell>{result?.route?.selectedVenue || '—'}</TableCell>
                        <TableCell>{Number(result?.route?.selectedQuote?.price || 0).toLocaleString()}</TableCell>
                        <TableCell>
                          <Chip size="small" label="PREVIEWED" color="info" />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>
        )}

        <Dialog open={batchOpen} onClose={() => setBatchOpen(false)}>
          <DialogTitle>Batch Orders</DialogTitle>
          <DialogContent>
            <Box sx={{ mt: 1, minWidth: 340 }}>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                One JSON order per line: {'{'}symbol, side, quantity{'}'} — max 20 orders.
              </Typography>
              <TextField
                label="Orders"
                multiline
                minRows={4}
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
                sx={{ width: '100%' }}
              />
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setBatchOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={loading} onClick={runBatch}>
              Execute Batch
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Page>
  );
}
