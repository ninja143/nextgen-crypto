/* eslint-disable prettier/prettier */
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Grid, MenuItem,
  Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  TextField, Typography
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import Page from '../components/Page';
import axios from '../utils/axios';

const SYMBOLS = ['BTC', 'ETH', 'BNB'];

const formatValue = (value, suffix = '') => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'number') return `${value.toLocaleString(undefined, { maximumFractionDigits: 4 })}${suffix}`;
  return `${value}${suffix}`;
};

export default function LiquidityOperationsCenter() {
  const [providers, setProviders] = useState([]);
  const [health, setHealth] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ symbol: 'BTC', side: 'BUY', quantity: '' });
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const loadOverview = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    setError('');
    const results = await Promise.allSettled([
      axios.get('/api/v1/liquidity/providers'),
      axios.get('/api/v1/liquidity/health')
    ]);
    if (results[0].status === 'fulfilled') {
      setProviders(results[0].value.data?.data?.providers || []);
    } else {
      setError('Provider catalogue is currently unavailable. Retry to refresh the connection.');
    }
    if (results[1].status === 'fulfilled') {
      setHealth(results[1].value.data?.data?.health || []);
    } else {
      setError((current) => current ? `${current} Health data could not be refreshed.` : 'Provider health data is currently unavailable.');
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const runPreview = async (event) => {
    event.preventDefault();
    setPreviewLoading(true);
    setError('');
    setPreview(null);
    try {
      const response = await axios.post('/api/v1/liquidity/route', {
        symbol: form.symbol,
        side: form.side,
        quantity: form.quantity
      });
      setPreview(response.data?.data || null);
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Route preview could not be created.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const healthByVenue = health.reduce((map, item) => {
    if (item?.venue) map[item.venue] = item;
    return map;
  }, {});

  return (
    <Page title="Liquidity Operations Center" subtitle="Venue connectivity, health and auditable route previews">
      <Stack spacing={3} sx={{ mt: 3 }}>
        <Alert severity="info">
          Preview environment: this workspace can inspect venue health and calculate route previews. It does not submit live orders, move funds, or change provider configuration.
        </Alert>
        {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}

        <Grid container spacing={2}>
          <Grid item xs={12} sm={4}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Typography color="text.secondary" variant="body2">Configured venues</Typography>
                <Typography variant="h3" sx={{ mt: 1 }}>{loading ? '—' : providers.length}</Typography>
                <Typography color="text.secondary" variant="caption">Returned by the provider catalogue API</Typography>
              </CardContent>
            </Card>
          </Grid>
          <Grid item xs={12} sm={4}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Typography color="text.secondary" variant="body2">Healthy venues</Typography>
                <Typography variant="h3" sx={{ mt: 1 }}>{loading ? '—' : health.filter((item) => item.healthy).length}</Typography>
                <Typography color="text.secondary" variant="caption">Based on the latest health response</Typography>
              </CardContent>
            </Card>
          </Grid>
          <Grid item xs={12} sm={4}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Typography color="text.secondary" variant="body2">Live execution</Typography>
                <Typography variant="h3" sx={{ mt: 1 }}>Off</Typography>
                <Typography color="text.secondary" variant="caption">No live execution control is exposed</Typography>
              </CardContent>
            </Card>
          </Grid>
        </Grid>

        <Card>
          <CardContent>
            <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} justifyContent="space-between" spacing={1} sx={{ mb: 2 }}>
              <Box>
                <Typography variant="h6">Venue health</Typography>
                <Typography variant="body2" color="text.secondary">Adapter mode and health values returned by the backend</Typography>
              </Box>
              <Button startIcon={refreshing ? <CircularProgress size={16} /> : <RefreshIcon />} onClick={() => loadOverview(true)} disabled={loading || refreshing}>
                Refresh status
              </Button>
            </Stack>
            {loading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 5 }}><CircularProgress size={28} /></Box>
            ) : (
              <TableContainer>
                <Table size="small" aria-label="Liquidity venue health">
                  <TableHead>
                    <TableRow>
                      <TableCell>Venue</TableCell>
                      <TableCell>Adapter mode</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell align="right">Latency</TableCell>
                      <TableCell align="right">Fee rate</TableCell>
                      <TableCell align="right">Liquidity depth</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {providers.map((provider) => {
                      const status = healthByVenue[provider.name] || provider.health || {};
                      const healthy = status.healthy ?? provider.isActive;
                      return (
                        <TableRow key={provider.name} hover>
                          <TableCell sx={{ fontWeight: 600 }}>{provider.name}</TableCell>
                          <TableCell>{provider.type || '—'}</TableCell>
                          <TableCell>
                            <Chip size="small" label={healthy ? 'Healthy' : 'Unavailable'} color={healthy ? 'success' : 'default'} />
                          </TableCell>
                          <TableCell align="right">{formatValue(status.latencyMs ?? provider.latencyMs, ' ms')}</TableCell>
                          <TableCell align="right">{formatValue(provider.feeRate)}</TableCell>
                          <TableCell align="right">{formatValue(provider.liquidityDepth)}</TableCell>
                        </TableRow>
                      );
                    })}
                    {!providers.length && <TableRow><TableCell colSpan={6} align="center">No venue data returned by the API.</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent>
            <Typography variant="h6">Route preview</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Calculate a transparent venue decision using the backend preview endpoint.
            </Typography>
            <Box component="form" onSubmit={runPreview}>
              <Grid container spacing={2} alignItems="center">
                <Grid item xs={12} sm={3}>
                  <TextField fullWidth select label="Asset" size="small" value={form.symbol} onChange={(event) => setForm((current) => ({ ...current, symbol: event.target.value }))}>
                    {SYMBOLS.map((symbol) => <MenuItem key={symbol} value={symbol}>{symbol}</MenuItem>)}
                  </TextField>
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField fullWidth select label="Side" size="small" value={form.side} onChange={(event) => setForm((current) => ({ ...current, side: event.target.value }))}>
                    <MenuItem value="BUY">Buy</MenuItem>
                    <MenuItem value="SELL">Sell</MenuItem>
                  </TextField>
                </Grid>
                <Grid item xs={12} sm={3}>
                  <TextField fullWidth required size="small" label="Quantity" type="number" inputProps={{ min: 0, step: 'any' }} value={form.quantity} onChange={(event) => setForm((current) => ({ ...current, quantity: event.target.value }))} />
                </Grid>
                <Grid item xs={12} sm={3}>
                  <Button fullWidth type="submit" variant="contained" disabled={previewLoading || !form.quantity || Number(form.quantity) <= 0}>
                    {previewLoading ? 'Calculating…' : 'Preview route'}
                  </Button>
                </Grid>
              </Grid>
            </Box>
            {preview && (
              <Box sx={{ mt: 3, p: 2, borderRadius: 1, bgcolor: 'background.neutral' }}>
                <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1}>
                  <Box>
                    <Typography variant="subtitle2">Selected venue</Typography>
                    <Typography variant="h5">{preview.selectedVenue || 'Not selected'}</Typography>
                  </Box>
                  <Chip label={preview.status || 'Preview generated'} color="info" />
                </Stack>
                <Grid container spacing={2} sx={{ mt: 1 }}>
                  <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Symbol / side</Typography><Typography>{preview.symbol || form.symbol} / {preview.side || form.side}</Typography></Grid>
                  <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Quantity</Typography><Typography>{formatValue(preview.quantity ?? form.quantity)}</Typography></Grid>
                  <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Quoted price</Typography><Typography>{formatValue(preview.selectedQuote?.price)}</Typography></Grid>
                  <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Quote age</Typography><Typography>{formatValue(preview.selectedQuote?.quoteAgeMs, ' ms')}</Typography></Grid>
                </Grid>
                {Array.isArray(preview.alternatives) && preview.alternatives.length > 0 && (
                  <TableContainer sx={{ mt: 2 }}>
                    <Table size="small">
                      <TableHead><TableRow><TableCell>Alternative venue</TableCell><TableCell>Price</TableCell><TableCell>Fee</TableCell><TableCell>Reason</TableCell></TableRow></TableHead>
                      <TableBody>{preview.alternatives.map((quote, index) => <TableRow key={quote.venue || index}><TableCell>{quote.venue || '—'}</TableCell><TableCell>{formatValue(quote.price)}</TableCell><TableCell>{formatValue(quote.fee)}</TableCell><TableCell>{quote.reason || '—'}</TableCell></TableRow>)}</TableBody>
                    </Table>
                  </TableContainer>
                )}
              </Box>
            )}
          </CardContent>
        </Card>
      </Stack>
    </Page>
  );
}
