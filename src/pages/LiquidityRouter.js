// Institutional Liquidity Router — smart order routing across
// centralized and decentralized venues, with provider health, batch
// execution, and risk analysis for institutional-grade fills.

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
  Typography,
  Grid
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const LQ_SYMBOLS = ['BTC', 'ETH', 'BNB'];

export default function LiquidityRouter() {
  const [providers, setProviders] = useState([]);
  const [health, setHealth] = useState({});
  const [route, setRoute] = useState(null);
  const [risk, setRisk] = useState(null);
  const [batch, setBatch] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // routing form
  const [fSymbol, setFSymbol] = useState('BTC');
  const [fSide, setFSide] = useState('BUY');
  const [fQty, setFQty] = useState('');
  const [fUseCase, setFUseCase] = useState('institutional');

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
      setHealth(res.data.data?.health || {});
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
    try {
      const res = await axios.post('/api/v1/liquidity/route', {
        symbol: fSymbol,
        side: fSide,
        quantity: fQty,
        useCase: fUseCase
      });
      setRoute(res.data.data);
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Routing failed');
    } finally {
      setLoading(false);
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
      flash('Batch executed');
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
  const healthColor = { healthy: 'success', unhealthy: 'error' };
  const recColor = { RED: 'error', YELLOW: 'warning', GREEN: 'success' };

  return (
    <Page title="Institutional Liquidity Router" subtitle="Smart order routing across CEX and DEX venues">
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

        <Grid container spacing={3} sx={{ mb: 3 }}>
          <Grid item xs={12} md={7}>
            <Card>
              <CardHeader title="Order Routing" subheader="Smart-route an order across all active venues" />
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
                  <TextField
                    select
                    size="small"
                    label="Use Case"
                    value={fUseCase}
                    onChange={(e) => setFUseCase(e.target.value)}
                    sx={{ width: 150 }}
                  >
                    <MenuItem value="institutional">Institutional</MenuItem>
                    <MenuItem value="retail">Retail</MenuItem>
                    <MenuItem value="batch">Batch</MenuItem>
                  </TextField>
                  <Button type="submit" size="small" variant="contained" disabled={loading || !fQty}>
                    Route Order
                  </Button>
                </Box>
                {route && (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Best Venue
                        </Typography>
                        <Typography variant="subtitle1">{route.route?.provider}</Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Avg Price
                        </Typography>
                        <Typography variant="subtitle1">
                          {Number(route.execution?.averagePrice || 0).toLocaleString()}
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Executed
                        </Typography>
                        <Typography variant="subtitle1">
                          {Number(route.execution?.executedQuantity || 0).toLocaleString()}
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Total Cost
                        </Typography>
                        <Typography variant="subtitle1">
                          {Number(route.execution?.totalCost || 0).toLocaleString()} USDT
                        </Typography>
                      </Box>
                    </Box>
                    <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Slippage
                        </Typography>
                        <Typography variant="subtitle1">{route.metadata?.slippageBps?.toFixed(2)}</Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Fee Cost
                        </Typography>
                        <Typography variant="subtitle1">
                          {Number(route.metadata?.feeCostUsd || 0).toLocaleString()} USDT
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Route Score
                        </Typography>
                        <Typography variant="subtitle1">
                          {Number(route.metadata?.bestRouteScore || 0).toFixed(2)}
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Venues Quoted
                        </Typography>
                        <Typography variant="subtitle1">{route.metadata?.providerCount}</Typography>
                      </Box>
                    </Box>
                    <Typography variant="body2" color="text.secondary">
                      Order ref: {route.execution?.orderId} · Execution time {route.execution?.executionTimeMs}ms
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
                      <TableCell>Provider</TableCell>
                      <TableCell>Type</TableCell>
                      <TableCell>Base Fee</TableCell>
                      <TableCell>Liquidity Depth</TableCell>
                      <TableCell>Max Order</TableCell>
                      <TableCell>Speed</TableCell>
                      <TableCell>Risk</TableCell>
                      <TableCell>Health</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {providers.map((p) => (
                      <TableRow key={p.name}>
                        <TableCell>{p.name}</TableCell>
                        <TableCell>
                          <Chip size="small" label={p.type.toUpperCase()} color={typeColor[p.type] || 'default'} />
                        </TableCell>
                        <TableCell>{(p.baseFeeRate * 100).toFixed(2)}%</TableCell>
                        <TableCell>{Number(p.liquidityDepth).toLocaleString()}</TableCell>
                        <TableCell>{Number(p.maxOrderSize).toLocaleString()}</TableCell>
                        <TableCell>{Number(p.speedScore).toFixed(2)}</TableCell>
                        <TableCell>{Number(p.riskScore).toFixed(2)}</TableCell>
                        <TableCell>
                          {health[p.name] ? (
                            <Chip
                              size="small"
                              label={health[p.name].status}
                              color={healthColor[health[p.name].status] || 'default'}
                            />
                          ) : (
                            <Typography variant="body2" color="text.secondary">
                              not checked
                            </Typography>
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

        {batch && (
          <Card>
            <CardHeader title="Batch Execution Result" subheader={batch.batchId} />
            <CardContent>
              <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', mb: 2 }}>
                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Orders
                  </Typography>
                  <Typography variant="subtitle1">{batch.totalOrders}</Typography>
                </Box>
                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Avg Slippage
                  </Typography>
                  <Typography variant="subtitle1">{batch.metadata?.averageSlippage?.toFixed(2)}</Typography>
                </Box>
                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Total Fee
                  </Typography>
                  <Typography variant="subtitle1">
                    {Number(batch.metadata?.totalFee || 0).toLocaleString()} USDT
                  </Typography>
                </Box>
              </Box>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Symbol</TableCell>
                      <TableCell>Orders</TableCell>
                      <TableCell>Side</TableCell>
                      <TableCell>Executed Qty</TableCell>
                      <TableCell>Avg Price</TableCell>
                      <TableCell>Order Ref</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {Object.entries(batch.results || {}).map(([sym, r]) => (
                      <TableRow key={sym}>
                        <TableCell>{sym}</TableCell>
                        <TableCell>{(r?.individualOrders || []).length}</TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={r?.route?.side || '—'}
                            color={r?.route?.side === 'BUY' ? 'success' : 'error'}
                          />
                        </TableCell>
                        <TableCell>{Number(r?.route?.execution?.executedQuantity || 0).toLocaleString()}</TableCell>
                        <TableCell>{Number(r?.route?.execution?.averagePrice || 0).toLocaleString()}</TableCell>
                        <TableCell>{r?.route?.execution?.orderId}</TableCell>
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
