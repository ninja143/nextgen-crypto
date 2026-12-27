// Options & Derivatives Trading Desk — perpetual futures and option
// positions with live mark prices, PnL, settlement ledger, and a
// Black-Scholes-style option pricing calculator.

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

const DERIV_SYMBOLS = ['BTC/USDT', 'ETH/USDT', 'BNB/USDT'];

export default function DerivativesDesk() {
  const [account, setAccount] = useState(null);
  const [positions, setPositions] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // open position dialog
  const [openDialog, setOpenDialog] = useState(false);
  const [oType, setOType] = useState('perpetual');
  const [oSymbol, setOSymbol] = useState('BTC/USDT');
  const [oSide, setOSide] = useState('long');
  const [oQty, setOQty] = useState('');
  const [oEntry, setOEntry] = useState('');
  const [oLev, setOLev] = useState('5');
  const [oStrike, setOStrike] = useState('');
  const [oExpiry, setOExpiry] = useState('');

  // close position dialog
  const [closeTarget, setCloseTarget] = useState(null);
  const [closePrice, setClosePrice] = useState('');

  // option calculator
  const [calcSymbol, setCalcSymbol] = useState('BTC/USDT');
  const [calcStrike, setCalcStrike] = useState('');
  const [calcExpiry, setCalcExpiry] = useState('');
  const [calcResult, setCalcResult] = useState(null);
  const [calcError, setCalcError] = useState(null);

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  const fetchAccount = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/derivatives/account');
      setAccount(res.data.data);
    } catch {
      setAccount(null);
    }
  }, []);

  const fetchPositions = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/derivatives/positions');
      setPositions(res.data.data || []);
    } catch {
      setPositions([]);
    }
  }, []);

  const fetchSettlements = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/derivatives/settlements');
      setSettlements(res.data.data || []);
    } catch {
      setSettlements([]);
    }
  }, []);

  useEffect(() => {
    fetchAccount();
    fetchPositions();
    fetchSettlements();
  }, [fetchAccount, fetchPositions, fetchSettlements]);

  const refresh = useCallback(async () => {
    await Promise.all([fetchAccount(), fetchPositions(), fetchSettlements()]);
  }, [fetchAccount, fetchPositions, fetchSettlements]);

  const resetOpenForm = () => {
    setOType('perpetual');
    setOSymbol('BTC/USDT');
    setOSide('long');
    setOQty('');
    setOEntry('');
    setOLev('5');
    setOStrike('');
    setOExpiry('');
  };

  const openPosition = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const body = { type: oType, symbol: oSymbol, side: oSide, quantity: oQty };
      if (oType === 'perpetual') {
        body.entryPrice = oEntry;
        body.leverage = Number(oLev);
      } else {
        body.strike = oStrike;
        body.expiry = new Date(oExpiry).toISOString();
      }
      await axios.post('/api/v1/derivatives/positions', body);
      flash('Position opened');
      setOpenDialog(false);
      resetOpenForm();
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to open position');
    } finally {
      setLoading(false);
    }
  };

  const closePosition = async (id, price) => {
    setLoading(true);
    try {
      await axios.delete(`/api/v1/derivatives/positions/${id}`, { data: { closePrice: price || undefined } });
      flash('Position closed');
      setCloseTarget(null);
      setClosePrice('');
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to close position');
    } finally {
      setLoading(false);
    }
  };

  const runCalculator = async (e) => {
    e.preventDefault();
    setLoading(true);
    setCalcError(null);
    setCalcResult(null);
    try {
      const params = new URLSearchParams({ symbol: calcSymbol });
      if (calcStrike) params.set('strike', calcStrike);
      if (calcExpiry) params.set('expiry', calcExpiry);
      const res = await axios.get(`/api/v1/derivatives/options?${params.toString()}`);
      setCalcResult(res.data.data);
    } catch (err) {
      setCalcError(err.response?.data?.message?.error || 'Pricing failed');
    } finally {
      setLoading(false);
    }
  };

  const sideColor = { long: 'success', short: 'error', call: 'success', put: 'error' };
  const statusColor = { open: 'info', closed: 'default', liquidated: 'error' };
  const pnlColor = (v) => {
    const n = Number(v);
    if (n > 0) return 'success';
    if (n < 0) return 'error';
    return 'default';
  };
  const pnlText = (v) => `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(4)}`;
  const usdtBalance = account ? Number(account.balances?.USDT || 0) : null;

  return (
    <Page title="Derivatives Desk" subtitle="Perpetual futures, options, and risk calculators">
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
          <Grid item xs={12} md={6}>
            <Card>
              <CardHeader
                title="Derivatives Account"
                subheader="USDT collateral reserved by open positions"
                action={
                  <Button
                    variant="contained"
                    size="small"
                    onClick={() => {
                      resetOpenForm();
                      setOpenDialog(true);
                    }}
                  >
                    Open Position
                  </Button>
                }
              />
              <CardContent>
                {usdtBalance === null ? (
                  <Typography color="text.secondary">Loading account…</Typography>
                ) : (
                  <Box sx={{ display: 'flex', gap: 4 }}>
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        USDT Available
                      </Typography>
                      <Typography variant="h5">{usdtBalance.toLocaleString()}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Open Positions
                      </Typography>
                      <Typography variant="h5">{positions.filter((p) => p.status === 'open').length}</Typography>
                    </Box>
                  </Box>
                )}
              </CardContent>
            </Card>
          </Grid>
          <Grid item xs={12} md={6}>
            <Card>
              <CardHeader title="Option Pricing" subheader="Black-Scholes-style quotes for call & put" />
              <CardContent>
                <Box
                  component="form"
                  onSubmit={runCalculator}
                  sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mb: 2 }}
                >
                  <TextField
                    select
                    size="small"
                    label="Symbol"
                    value={calcSymbol}
                    onChange={(e) => setCalcSymbol(e.target.value)}
                    sx={{ width: 140 }}
                  >
                    {DERIV_SYMBOLS.map((s) => (
                      <MenuItem key={s} value={s}>
                        {s}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    size="small"
                    label="Strike (optional)"
                    type="number"
                    value={calcStrike}
                    onChange={(e) => setCalcStrike(e.target.value)}
                    sx={{ width: 160 }}
                  />
                  <TextField
                    size="small"
                    label="Expiry (optional)"
                    type="date"
                    value={calcExpiry}
                    onChange={(e) => setCalcExpiry(e.target.value)}
                    sx={{ width: 180 }}
                  />
                  <Button type="submit" size="small" variant="outlined" disabled={loading}>
                    Price
                  </Button>
                </Box>
                {calcError && (
                  <Alert severity="error" sx={{ mb: 1 }}>
                    {calcError}
                  </Alert>
                )}
                {calcResult && (
                  <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Spot
                      </Typography>
                      <Typography variant="subtitle1">{calcResult.spot}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Call Premium
                      </Typography>
                      <Typography variant="subtitle1">{Number(calcResult.premium?.call ?? 0).toFixed(2)}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Put Premium
                      </Typography>
                      <Typography variant="subtitle1">{Number(calcResult.premium?.put ?? 0).toFixed(2)}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Moneyness
                      </Typography>
                      <Typography variant="subtitle1">{calcResult.moneyness}</Typography>
                    </Box>
                  </Box>
                )}
              </CardContent>
            </Card>
          </Grid>
        </Grid>

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Positions"
            action={
              <Button size="small" variant="text" onClick={fetchPositions}>
                Refresh
              </Button>
            }
          />
          <CardContent>
            {positions.length === 0 ? (
              <Typography color="text.secondary">No positions yet. Open a perpetual or option to begin.</Typography>
            ) : (
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell>Id</TableCell>
                      <TableCell>Type</TableCell>
                      <TableCell>Symbol</TableCell>
                      <TableCell>Side</TableCell>
                      <TableCell>Entry</TableCell>
                      <TableCell>Qty</TableCell>
                      <TableCell>Leverage</TableCell>
                      <TableCell>Mark</TableCell>
                      <TableCell>Unrealized PnL</TableCell>
                      <TableCell>LiQ Price</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {positions.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>#{p.id}</TableCell>
                        <TableCell>{p.type}</TableCell>
                        <TableCell>{p.symbol}</TableCell>
                        <TableCell>
                          <Chip size="small" label={p.side} color={sideColor[p.side] || 'default'} />
                        </TableCell>
                        <TableCell>{Number(p.entry_price).toLocaleString()}</TableCell>
                        <TableCell>{Number(p.quantity).toLocaleString()}</TableCell>
                        <TableCell>{p.leverage}x</TableCell>
                        <TableCell>{Number(p.mark_price).toLocaleString()}</TableCell>
                        <TableCell>
                          <Chip size="small" label={pnlText(p.unrealized_pnl)} color={pnlColor(p.unrealized_pnl)} />
                        </TableCell>
                        <TableCell>{p.liq_price ? p.liq_price.toLocaleString() : '—'}</TableCell>
                        <TableCell>
                          <Chip size="small" label={p.status} color={statusColor[p.status] || 'default'} />
                        </TableCell>
                        <TableCell>
                          {p.status === 'open' && (
                            <Button
                              size="small"
                              color="error"
                              disabled={loading}
                              onClick={() => {
                                setCloseTarget(p);
                                setClosePrice(String(p.mark_price || ''));
                              }}
                            >
                              Close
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

        <Card>
          <CardHeader title="Settlement History" />
          <CardContent>
            {settlements.length === 0 ? (
              <Typography color="text.secondary">No settlements yet.</Typography>
            ) : (
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell>Id</TableCell>
                      <TableCell>Position</TableCell>
                      <TableCell>Symbol</TableCell>
                      <TableCell>Action</TableCell>
                      <TableCell>Price</TableCell>
                      <TableCell>PnL</TableCell>
                      <TableCell>At</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {settlements.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>#{s.position_id}</TableCell>
                        <TableCell>#{s.id}</TableCell>
                        <TableCell>{s.symbol}</TableCell>
                        <TableCell>
                          <Chip size="small" label={s.action} color={s.action === 'open' ? 'info' : 'default'} />
                        </TableCell>
                        <TableCell>{s.price ? Number(s.price).toLocaleString() : '—'}</TableCell>
                        <TableCell>
                          <Chip size="small" label={pnlText(s.pnl ?? 0)} color={pnlColor(s.pnl ?? 0)} />
                        </TableCell>
                        <TableCell>{new Date(s.created_at).toLocaleString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        {/* Open position dialog */}
        <Dialog open={openDialog} onClose={() => setOpenDialog(false)}>
          <DialogTitle>Open Position</DialogTitle>
          <DialogContent>
            <Box
              component="form"
              onSubmit={openPosition}
              sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1, minWidth: 300 }}
            >
              <TextField
                select
                label="Type"
                value={oType}
                onChange={(e) => {
                  setOType(e.target.value);
                  setOSide(e.target.value === 'option' ? 'call' : 'long');
                }}
              >
                <MenuItem value="perpetual">Perpetual Futures</MenuItem>
                <MenuItem value="option">Option</MenuItem>
              </TextField>
              <TextField select label="Symbol" value={oSymbol} onChange={(e) => setOSymbol(e.target.value)}>
                {DERIV_SYMBOLS.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s}
                  </MenuItem>
                ))}
              </TextField>
              <TextField select label="Side" value={oSide} onChange={(e) => setOSide(e.target.value)}>
                {(oType === 'perpetual' ? ['long', 'short'] : ['call', 'put']).map((s) => (
                  <MenuItem key={s} value={s}>
                    {s}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Quantity"
                type="number"
                value={oQty}
                onChange={(e) => setOQty(e.target.value)}
                inputProps={{ min: 0.00000001 }}
              />
              {oType === 'perpetual' ? (
                <Box sx={{ display: 'flex', gap: 2 }}>
                  <TextField
                    label="Entry Price"
                    type="number"
                    value={oEntry}
                    onChange={(e) => setOEntry(e.target.value)}
                    inputProps={{ min: 0.00000001 }}
                  />
                  <TextField
                    label="Leverage (1-100)"
                    type="number"
                    value={oLev}
                    onChange={(e) => setOLev(e.target.value)}
                    inputProps={{ min: 1, max: 100 }}
                  />
                </Box>
              ) : (
                <Box sx={{ display: 'flex', gap: 2 }}>
                  <TextField
                    label="Strike"
                    type="number"
                    value={oStrike}
                    onChange={(e) => setOStrike(e.target.value)}
                    inputProps={{ min: 0.00000001 }}
                  />
                  <TextField label="Expiry" type="date" value={oExpiry} onChange={(e) => setOExpiry(e.target.value)} />
                </Box>
              )}
              <Typography variant="body2" color="text.secondary">
                {oType === 'perpetual'
                  ? 'Margin = notional × 10%. Close at any time to settle PnL into your USDT balance.'
                  : 'Premium = notional × 5%. Intrinsic value settles at expiry or on manual close.'}
              </Typography>
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpenDialog(false)}>Cancel</Button>
            <Button
              type="submit"
              variant="contained"
              onClick={openPosition}
              disabled={loading || !oQty || (oType === 'perpetual' ? !oEntry : !oStrike || !oExpiry)}
            >
              Open
            </Button>
          </DialogActions>
        </Dialog>

        {/* Close position dialog */}
        <Dialog open={!!closeTarget} onClose={() => setCloseTarget(null)}>
          <DialogTitle>
            Close #{closeTarget?.id} — {closeTarget?.symbol} {closeTarget?.side}
          </DialogTitle>
          <DialogContent>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1, minWidth: 280 }}>
              <Typography variant="body2" color="text.secondary">
                Mark price: {closeTarget ? Number(closeTarget.mark_price).toLocaleString() : ''} · Unrealized PnL:{' '}
                {closeTarget ? pnlText(closeTarget.unrealized_pnl) : ''} USDT
              </Typography>
              <TextField
                label="Close price (optional — mark is used if left blank)"
                type="number"
                value={closePrice}
                onChange={(e) => setClosePrice(e.target.value)}
                autoFocus
              />
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setCloseTarget(null)}>Cancel</Button>
            <Button
              variant="contained"
              color="error"
              disabled={loading}
              onClick={() => closePosition(closeTarget.id, closePrice)}
            >
              Close Position
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Page>
  );
}
