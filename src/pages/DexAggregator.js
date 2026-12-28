// DEX Liquidity Aggregator (#20) — one-click cross-chain swap routing
// across Uniswap, Curve, and PancakeSwap pools: aggregated quotes,
// price-impact analysis, and wallet settlement.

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

const PAIRS = ['USDT/ETH', 'USDT/BTC', 'ETH/BTC'];
const DEXES = ['UNISWAP', 'CURVE', 'PANCAKESWAP'];
const dexColor = { UNISWAP: 'info', CURVE: 'primary', PANCAKESWAP: 'warning' };
const statusColor = { COMPLETED: 'success', FAILED: 'error' };

export default function DexAggregator() {
  const [rates, setRates] = useState([]);
  const [pools, setPools] = useState([]);
  const [swaps, setSwaps] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const [pair, setPair] = useState('USDT/ETH');
  const [reversed, setReversed] = useState(false);
  const [amount, setAmount] = useState('');
  const [dex, setDex] = useState('');

  const [confirmTarget, setConfirmTarget] = useState(null);
  const [routeOptions, setRouteOptions] = useState([]);

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  const fetchRates = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/dex/rates');
      setRates(res.data.data?.quotes || []);
    } catch {
      setRates([]);
    }
  }, []);

  const fetchPools = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/dex/pools');
      setPools(res.data.data?.pools || []);
    } catch {
      setPools([]);
    }
  }, []);

  const fetchSwaps = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/dex/swaps');
      setSwaps(res.data.data?.swaps || []);
    } catch {
      setSwaps([]);
    }
  }, []);

  useEffect(() => {
    fetchRates();
    fetchPools();
    fetchSwaps();
  }, [fetchRates, fetchPools, fetchSwaps]);

  const openSwapDialog = async (e) => {
    e.preventDefault();
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a positive swap amount');
      return;
    }
    const [base, quote] = pair.split('/');
    const from = reversed ? quote : base;
    const to = reversed ? base : quote;
    setConfirmTarget({ from, to, amount: amt, dex: dex || null });
    setRouteOptions([]);
    setError(null);
    try {
      const res = await axios.get(`/api/v1/dex/rates?example=${amt}`);
      const row = (res.data.data?.quotes || []).find((q) => q.from === from && q.to === to);
      setRouteOptions((row?.options || []).filter((o) => !dex || o.dex === dex));
      if ((row?.options || []).length === 0) {
        setError('No active liquidity pool for this pair');
      }
    } catch (err) {
      setRouteOptions([]);
      setError(err.response?.data?.message?.error || 'Failed to route swap');
    }
  };

  const executeSwap = async () => {
    if (!confirmTarget) return;
    setLoading(true);
    setError(null);
    try {
      const res = await axios.post('/api/v1/dex/swap', {
        from: confirmTarget.from,
        to: confirmTarget.to,
        amount: confirmTarget.amount,
        ...(confirmTarget.dex ? { dex: confirmTarget.dex } : {})
      });
      const quote = res.data.data?.quote;
      flash(
        `Swapped ${confirmTarget.amount} ${confirmTarget.from} -> ${res.data.data?.swap?.amount_out} ${confirmTarget.to} via ${quote?.dex} on ${quote?.chain}`
      );
      setAmount('');
      fetchSwaps();
      fetchRates();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Swap failed');
    } finally {
      setLoading(false);
      setConfirmTarget(null);
    }
  };

  return (
    <Page title="DEX Aggregator" subtitle="One-click cross-chain swap routing across Uniswap, Curve and PancakeSwap">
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

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
        <Card>
          <CardHeader title="New Cross-Chain Swap" />
          <CardContent>
            <Box component="form" onSubmit={openSwapDialog} sx={{ display: 'grid', gap: 2 }}>
              <TextField
                select
                label="Pair"
                value={pair}
                onChange={(e) => {
                  setPair(e.target.value);
                  setReversed(false);
                }}
              >
                {PAIRS.map((p) => (
                  <MenuItem key={p} value={p}>
                    {p}
                  </MenuItem>
                ))}
              </TextField>
              <Button
                variant="outlined"
                onClick={() => setReversed((r) => !r)}
                startIcon={<Typography variant="body2">{reversed ? '<-' : '->'}</Typography>}
              >
                Swap direction
              </Button>
              <TextField
                type="number"
                label="Amount"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputProps={{ min: 0, step: 'any' }}
              />
              <TextField select label="DEX (optional)" value={dex} onChange={(e) => setDex(e.target.value)}>
                <MenuItem value="">All DEXs (best route)</MenuItem>
                {DEXES.map((d) => (
                  <MenuItem key={d} value={d}>
                    {d}
                  </MenuItem>
                ))}
              </TextField>
              <Button type="submit" variant="contained" disabled={loading}>
                Route Swap
              </Button>
            </Box>
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Aggregate Quotes" subheader="Best route per pair at 1 unit, refreshed on load" />
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Pair</TableCell>
                  <TableCell>Best DEX</TableCell>
                  <TableCell>Chain</TableCell>
                  <TableCell align="right">Out</TableCell>
                  <TableCell align="right">Impact (bps)</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rates.map((r) => (
                  <TableRow key={r.pair} hover>
                    <TableCell>{r.pair}</TableCell>
                    <TableCell>
                      {r.bestDex ? (
                        <Chip size="small" color={dexColor[r.bestDex]} label={r.bestDex} />
                      ) : (
                        <Chip size="small" label="No liquidity" />
                      )}
                    </TableCell>
                    <TableCell>{r.chain || '—'}</TableCell>
                    <TableCell align="right">{Number(r.amountOut).toFixed(6)}</TableCell>
                    <TableCell align="right">{Number(r.priceImpactBps).toFixed(1)}</TableCell>
                  </TableRow>
                ))}
                {rates.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} align="center">
                      No quotes available
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Card>

        <Card>
          <CardHeader title="Liquidity Pools" subheader="Registered pools across Uniswap, Curve and PancakeSwap" />
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>DEX</TableCell>
                  <TableCell>Chain</TableCell>
                  <TableCell>Pair</TableCell>
                  <TableCell align="right">Reserve A</TableCell>
                  <TableCell align="right">Reserve B</TableCell>
                  <TableCell align="right">Fee (bps)</TableCell>
                  <TableCell>State</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {pools.map((p) => (
                  <TableRow key={p.pool_key} hover>
                    <TableCell>
                      <Chip size="small" color={dexColor[p.dex]} label={p.dex} />
                    </TableCell>
                    <TableCell>{p.chain}</TableCell>
                    <TableCell>
                      {p.symbol_a}/{p.symbol_b}
                    </TableCell>
                    <TableCell align="right">{Number(p.reserve_a).toLocaleString()}</TableCell>
                    <TableCell align="right">{Number(p.reserve_b).toLocaleString()}</TableCell>
                    <TableCell align="right">{p.fee_bps}</TableCell>
                    <TableCell>
                      <Chip
                        size="small"
                        color={p.enabled ? 'success' : 'default'}
                        label={p.enabled ? 'Enabled' : 'Disabled'}
                      />
                    </TableCell>
                  </TableRow>
                ))}
                {pools.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} align="center">
                      No pools registered
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Card>

        <Card>
          <CardHeader title="Swap History" subheader="Last 100 settlements" />
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>DEX</TableCell>
                  <TableCell>Route</TableCell>
                  <TableCell align="right">In</TableCell>
                  <TableCell align="right">Out</TableCell>
                  <TableCell align="right">Impact (bps)</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {swaps.map((s) => (
                  <TableRow key={s.id} hover>
                    <TableCell>
                      <Chip size="small" color={dexColor[s.dex]} label={s.dex} />
                    </TableCell>
                    <TableCell>
                      {s.from_symbol} → {s.to_symbol} ({s.chain})
                    </TableCell>
                    <TableCell align="right">{Number(s.amount_in).toFixed(6)}</TableCell>
                    <TableCell align="right">{Number(s.amount_out).toFixed(6)}</TableCell>
                    <TableCell align="right">{Number(s.price_impact_bps).toFixed(1)}</TableCell>
                    <TableCell>
                      <Chip size="small" color={statusColor[s.status] || 'default'} label={s.status} />
                    </TableCell>
                  </TableRow>
                ))}
                {swaps.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} align="center">
                      No swaps yet
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Card>
      </Box>

      <Dialog open={!!confirmTarget} maxWidth="sm" fullWidth>
        <DialogTitle>Confirm cross-chain swap</DialogTitle>
        <DialogContent>
          {confirmTarget && (
            <Typography variant="body2" sx={{ mb: 1 }}>
              Swap {confirmTarget.amount} {confirmTarget.from} → {confirmTarget.to}
              {confirmTarget.dex ? ` (DEX: ${confirmTarget.dex})` : ''}
            </Typography>
          )}
          {routeOptions.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No routes available
            </Typography>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>DEX</TableCell>
                  <TableCell>Chain</TableCell>
                  <TableCell align="right">Out</TableCell>
                  <TableCell align="right">Impact (bps)</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {routeOptions.map((o) => (
                  <TableRow key={o.poolKey} hover>
                    <TableCell>
                      <Chip size="small" color={dexColor[o.dex]} label={o.dex} />
                    </TableCell>
                    <TableCell>{o.chain}</TableCell>
                    <TableCell align="right">{o.amountOut}</TableCell>
                    <TableCell align="right">{Number(o.priceImpactBps).toFixed(1)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmTarget(null)}>Cancel</Button>
          <Button onClick={executeSwap} variant="contained" disabled={routeOptions.length === 0 || loading}>
            Execute Swap
          </Button>
        </DialogActions>
      </Dialog>
    </Page>
  );
}
