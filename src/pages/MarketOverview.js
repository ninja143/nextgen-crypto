/* eslint-disable prettier/prettier */
import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Icon } from '@iconify/react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  InputAdornment,
  Skeleton,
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
import { useTheme } from '@mui/material/styles';
import Page from '../components/Page';
import { PATH_DASHBOARD } from '../routes/paths';
import { MARKET_COINS } from '../utils/staticData';

const TICKER_24HR = 'https://api.binance.com/api/v3/ticker/24hr';
const REFRESH_INTERVAL = 60000;

const currency = (value) => {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value < 1 ? 6 : 2
  }).format(value);
};

const compact = (value) => {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(undefined, {
    notation: 'compact',
    maximumFractionDigits: 2
  }).format(value);
};

export default function MarketOverview() {
  const theme = useTheme();
  const [tickers, setTickers] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const [query, setQuery] = useState('');

  const fetchMarket = useCallback(async (signal, background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    setError('');

    try {
      const response = await axios.get(TICKER_24HR, { signal });
      const symbols = new Set(MARKET_COINS.map((coin) => `${coin.symbol}USDT`));
      const next = {};
      response.data
        .filter((ticker) => symbols.has(ticker.symbol))
        .forEach((ticker) => {
          next[ticker.symbol] = {
            price: Number(ticker.lastPrice),
            change: Number(ticker.priceChangePercent),
            volume: Number(ticker.quoteVolume),
            high: Number(ticker.highPrice),
            low: Number(ticker.lowPrice)
          };
        });
      setTickers(next);
      setUpdatedAt(new Date());
    } catch (requestError) {
      if (!axios.isCancel(requestError) && requestError.code !== 'ERR_CANCELED') {
        setError('Market data could not be refreshed. Previously loaded prices are retained where available.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchMarket(controller.signal);
    const interval = window.setInterval(() => fetchMarket(undefined, true), REFRESH_INTERVAL);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [fetchMarket]);

  const rows = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return MARKET_COINS
      .filter((coin) => !normalized || coin.symbol.toLowerCase().includes(normalized) || coin.name.toLowerCase().includes(normalized))
      .map((coin) => ({ ...coin, ...(tickers[`${coin.symbol}USDT`] || {}) }))
      .sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1));
  }, [query, tickers]);

  const available = Object.keys(tickers).length;
  const movers = rows.filter((row) => Number.isFinite(row.change));
  const topMover = movers.reduce((best, row) => (!best || row.change > best.change ? row : best), null);
  let topMoverLabel = '—';
  if (loading) topMoverLabel = 'Loading…';
  else if (topMover) topMoverLabel = topMover.symbol;

  const renderPrice = (row) => {
    if (Number.isFinite(row.price)) return currency(row.price);
    if (loading) return <Skeleton width={72} sx={{ ml: 'auto' }} />;
    return '—';
  };

  const refresh = () => fetchMarket(undefined, true);

  return (
    <Page title="Markets | NextGen Crypto">
      <Container maxWidth="xl">
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          justifyContent="space-between"
          alignItems={{ sm: 'center' }}
          spacing={2}
          sx={{ mb: 3 }}
        >
          <Box>
            <Typography variant="h3" sx={{ fontSize: { xs: '1.65rem', md: '2rem' } }}>
              Market overview
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
              Live 24-hour market snapshots for supported USDT trading pairs.
            </Typography>
          </Box>
          <Button
            variant="outlined"
            onClick={refresh}
            disabled={refreshing}
            startIcon={<Icon icon="carbon:renew" />}
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </Button>
        </Stack>

        {error && <Alert severity="warning" sx={{ mb: 2 }}>{error}</Alert>}

        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' },
            gap: 2,
            mb: 3
          }}
        >
          <Card><CardContent>
            <Typography variant="body2" color="text.secondary">Markets available</Typography>
            <Typography variant="h4" sx={{ mt: 1, fontVariantNumeric: 'tabular-nums' }}>
              {loading ? <Skeleton width={56} /> : available}
            </Typography>
            <Typography variant="caption" color="text.secondary">Supported USDT pairs with returned data</Typography>
          </CardContent></Card>
          <Card><CardContent>
            <Typography variant="body2" color="text.secondary">Top 24h performer</Typography>
            <Typography variant="h4" sx={{ mt: 1, overflowWrap: 'anywhere' }}>
              {topMoverLabel}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {topMover ? `+${topMover.change.toFixed(2)}% / 24h` : 'No market snapshot available'}
            </Typography>
          </CardContent></Card>
          <Card><CardContent>
            <Typography variant="body2" color="text.secondary">Last updated</Typography>
            <Typography variant="h6" sx={{ mt: 1, fontVariantNumeric: 'tabular-nums' }}>
              {updatedAt ? updatedAt.toLocaleTimeString() : '—'}
            </Typography>
            <Typography variant="caption" color="text.secondary">Auto-refreshes every 60 seconds</Typography>
          </CardContent></Card>
        </Box>

        <Card>
          <CardContent sx={{ pb: 1 }}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              justifyContent="space-between"
              alignItems={{ sm: 'center' }}
              spacing={2}
            >
              <Box>
                <Typography variant="h6">Supported markets</Typography>
                <Typography variant="body2" color="text.secondary">
                  Prices, 24-hour change and quote volume supplied by Binance market data.
                </Typography>
              </Box>
              <TextField
                size="small"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search assets"
                label="Search assets"
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <Icon icon="carbon:search" />
                    </InputAdornment>
                  )
                }}
                sx={{ width: { xs: '100%', sm: 260 } }}
              />
            </Stack>
          </CardContent>
          <TableContainer sx={{ width: '100%', overflowX: 'auto' }}>
            <Table size="small" sx={{ minWidth: 680 }} aria-label="Supported cryptocurrency markets">
              <TableHead>
                <TableRow>
                  <TableCell>Asset</TableCell>
                  <TableCell align="right">Last price</TableCell>
                  <TableCell align="right">24h change</TableCell>
                  <TableCell align="right">24h high / low</TableCell>
                  <TableCell align="right">Quote volume</TableCell>
                  <TableCell align="right">Action</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((row) => (
                  <TableRow hover key={row.symbol}>
                    <TableCell>
                      <Stack direction="row" alignItems="center" spacing={1.25}>
                        <Box component="img" src={row.icon} alt="" sx={{ width: 30, height: 30 }} />
                        <Box>
                          <Typography variant="subtitle2">{row.symbol}</Typography>
                          <Typography variant="caption" color="text.secondary">{row.name}</Typography>
                        </Box>
                      </Stack>
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {renderPrice(row)}
                    </TableCell>
                    <TableCell align="right">
                      {Number.isFinite(row.change) ? (
                        <Chip
                          size="small"
                          label={`${row.change > 0 ? '+' : ''}${row.change.toFixed(2)}%`}
                          sx={{
                            fontVariantNumeric: 'tabular-nums',
                            color: row.change >= 0 ? theme.palette.success.dark : theme.palette.error.dark,
                            bgcolor: row.change >= 0 ? theme.palette.success.lighter : theme.palette.error.lighter
                          }}
                        />
                      ) : '—'}
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {Number.isFinite(row.high) ? currency(row.high) : '—'}
                      <Typography component="span" variant="caption" color="text.secondary"> / </Typography>
                      {Number.isFinite(row.low) ? currency(row.low) : '—'}
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {Number.isFinite(row.volume) ? `$${compact(row.volume)}` : '—'}
                    </TableCell>
                    <TableCell align="right">
                      <Button
                        size="small"
                        component={RouterLink}
                        to={PATH_DASHBOARD.general.derivativesDesk}
                        variant="text"
                      >
                        Trade
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {!rows.length && (
                  <TableRow><TableCell colSpan={6}>
                    <Box sx={{ py: 4, textAlign: 'center' }}>
                      <Typography variant="body2" color="text.secondary">No supported assets match this search.</Typography>
                    </Box>
                  </TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <Box sx={{ px: 2, py: 1.5 }}>
            <Typography variant="caption" color="text.secondary">
              Market data is informational and may be delayed or unavailable. Prices are not an execution quote.
            </Typography>
          </Box>
        </Card>
      </Container>
    </Page>
  );
}
