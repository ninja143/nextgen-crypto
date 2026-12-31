/* eslint-disable prettier/prettier */
import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Icon } from '@iconify/react';
import ReactECharts from 'echarts-for-react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import api from '../utils/axios';
import Page from '../components/Page';
import { SUPPORTEDCOINS } from '../utils/staticData';

const TICKER_24HR = 'https://api.binance.com/api/v3/ticker/24hr';

const formatUsd = (value) =>
  Number.isFinite(value)
    ? new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(value)
    : '—';

const formatQuantity = (value) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 }).format(value);

const getBalanceEntries = (balances) => {
  const normalized = Object.entries(balances || {}).map(([symbol, amount]) => ({
    symbol: symbol.toUpperCase(),
    amount: Number(amount)
  }));
  return normalized.filter((item) => Number.isFinite(item.amount) && item.amount > 0);
};

export default function PortfolioAnalytics() {
  const theme = useTheme();
  const [holdings, setHoldings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [walletError, setWalletError] = useState('');
  const [marketError, setMarketError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);

  const refresh = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);
    setWalletError('');
    setMarketError('');

    const [walletResult, marketResult] = await Promise.allSettled([
      api.get('/api/v1/wallets/getBalance'),
      axios.get(TICKER_24HR)
    ]);

    if (walletResult.status === 'fulfilled') {
      const balances = walletResult.value.data?.data?.balance?.balances || {};
      const entries = getBalanceEntries(balances);
      const tickerMap = {};
      if (marketResult.status === 'fulfilled' && Array.isArray(marketResult.value.data)) {
        marketResult.value.data.forEach((ticker) => {
          tickerMap[ticker.symbol] = ticker;
        });
      }

      const nextHoldings = entries.map((entry) => {
        const coin = SUPPORTEDCOINS.find((item) => item.label === entry.symbol);
        const ticker = entry.symbol === 'USDT' ? null : tickerMap[`${entry.symbol}USDT`];
        const price = entry.symbol === 'USDT' ? 1 : Number(ticker?.lastPrice);
        const change = entry.symbol === 'USDT' ? 0 : Number(ticker?.priceChangePercent);
        const priced = Number.isFinite(price) && price > 0;
        return {
          ...entry,
          name: coin?.name || entry.symbol,
          icon: coin?.icon,
          price: priced ? price : null,
          change: Number.isFinite(change) ? change : null,
          value: priced ? entry.amount * price : null
        };
      });
      setHoldings(nextHoldings);
      setUpdatedAt(new Date());
    } else {
      setWalletError('Wallet balances could not be loaded. Please retry.');
    }

    if (marketResult.status === 'rejected') {
      setMarketError('Live market prices are unavailable. Balances remain visible, but USD valuations may be incomplete.');
    }

    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const pricedHoldings = useMemo(() => holdings.filter((item) => item.value !== null), [holdings]);
  const totalValue = useMemo(() => pricedHoldings.reduce((sum, item) => sum + item.value, 0), [pricedHoldings]);
  const unpricedCount = holdings.length - pricedHoldings.length;
  const marketMove = useMemo(
    () => pricedHoldings.reduce((sum, item) => sum + (item.change > -100 ? (item.value * (item.change || 0)) / (100 + item.change) : 0), 0),
    [pricedHoldings]
  );

  const chartOption = useMemo(
    () => ({
      tooltip: { trigger: 'item', formatter: '{b}: {d}%' },
      legend: { bottom: 0, type: 'scroll', textStyle: { color: theme.palette.text.secondary } },
      series: [
        {
          name: 'Asset allocation',
          type: 'pie',
          radius: ['42%', '68%'],
          center: ['50%', '44%'],
          avoidLabelOverlap: true,
          itemStyle: { borderColor: theme.palette.background.paper, borderWidth: 3 },
          label: { show: false },
          emphasis: { label: { show: true, fontSize: 14, fontWeight: 600, formatter: '{b}\n{d}%' } },
          data: pricedHoldings.map((item) => ({ name: item.symbol, value: item.value }))
        }
      ]
    }),
    [pricedHoldings, theme]
  );

  return (
    <Page title="Portfolio Analytics | NextGen Crypto">
      <Container maxWidth="xl">
        <Stack spacing={3}>
          <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={2}>
            <Box>
              <Typography variant="h3" component="h1" sx={{ fontSize: { xs: '1.65rem', md: '2rem' } }}>
                Portfolio analytics
              </Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>
                Wallet holdings, indicative USD valuation and current market allocation.
              </Typography>
            </Box>
            <Button variant="outlined" onClick={() => refresh(true)} disabled={refreshing} startIcon={<Icon icon="carbon:renew" />}>
              {refreshing ? 'Refreshing…' : 'Refresh data'}
            </Button>
          </Stack>

          {walletError && <Alert severity="error">{walletError}</Alert>}
          {marketError && <Alert severity="warning">{marketError}</Alert>}

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 2 }}>
            <Card><CardContent>
              <Typography color="text.secondary" variant="body2">Indicative portfolio value</Typography>
              <Typography variant="h4" sx={{ mt: 1, fontVariantNumeric: 'tabular-nums' }}>
                {loading ? <Skeleton width={150} /> : formatUsd(totalValue)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {unpricedCount ? `${unpricedCount} asset(s) excluded due to unavailable prices` : 'All displayed holdings have a market price'}
              </Typography>
            </CardContent></Card>
            <Card><CardContent>
              <Typography color="text.secondary" variant="body2">Assets held</Typography>
              <Typography variant="h4" sx={{ mt: 1, fontVariantNumeric: 'tabular-nums' }}>
                {loading ? <Skeleton width={60} /> : holdings.length}
              </Typography>
              <Typography variant="caption" color="text.secondary">Positive balances returned by the wallet API</Typography>
            </CardContent></Card>
            <Card><CardContent>
              <Typography color="text.secondary" variant="body2">Indicative 24h market movement</Typography>
              <Typography variant="h4" sx={{ mt: 1, color: marketMove >= 0 ? 'success.main' : 'error.main', fontVariantNumeric: 'tabular-nums' }}>
                {loading ? <Skeleton width={130} /> : formatUsd(marketMove)}
              </Typography>
              <Typography variant="caption" color="text.secondary">Estimated using current units and ticker 24h change; not portfolio PnL</Typography>
            </CardContent></Card>
          </Box>

          <Alert severity="info">
            Valuations use public Binance USDT ticker prices where available. This is an indicative spot-wallet view, not an execution quote.
            Historical portfolio returns, realized/unrealized PnL and cost-basis attribution are not available from the current audited APIs.
          </Alert>

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.15fr) minmax(320px, 0.85fr)' }, gap: 2 }}>
            <Card>
              <CardContent>
                <Typography variant="h6">Holdings breakdown</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Wallet balances paired with the latest available public market prices.
                </Typography>
                <TableContainer sx={{ width: '100%', overflowX: 'auto' }}>
                  <Table size="small" sx={{ minWidth: 540 }} aria-label="Portfolio holdings">
                    <TableHead><TableRow>
                      <TableCell>Asset</TableCell>
                      <TableCell align="right">Balance</TableCell>
                      <TableCell align="right">Price</TableCell>
                      <TableCell align="right">Value</TableCell>
                      <TableCell align="right">24h</TableCell>
                    </TableRow></TableHead>
                    <TableBody>
                      {loading && !holdings.length ? (
                        Array.from({ length: 4 }).map((_, index) => <TableRow key={index}><TableCell colSpan={5}><Skeleton /></TableCell></TableRow>)
                      ) : holdings.map((item) => (
                        <TableRow key={item.symbol} hover>
                          <TableCell>
                            <Stack direction="row" alignItems="center" spacing={1}>
                              {item.icon && <Box component="img" src={item.icon} alt="" sx={{ width: 28, height: 28 }} />}
                              <Box><Typography variant="subtitle2">{item.symbol}</Typography><Typography variant="caption" color="text.secondary">{item.name}</Typography></Box>
                            </Stack>
                          </TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatQuantity(item.amount)}</TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{item.price === null ? 'Unavailable' : formatUsd(item.price)}</TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{item.value === null ? '—' : formatUsd(item.value)}</TableCell>
                          <TableCell align="right">
                            {item.change === null ? '—' : <Chip size="small" color={item.change >= 0 ? 'success' : 'error'} variant="outlined" label={`${item.change > 0 ? '+' : ''}${item.change.toFixed(2)}%`} />}
                          </TableCell>
                        </TableRow>
                      ))}
                      {!loading && !holdings.length && <TableRow><TableCell colSpan={5}><Typography color="text.secondary" align="center" sx={{ py: 4 }}>No positive wallet balances were returned.</Typography></TableCell></TableRow>}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>

            <Card>
              <CardContent>
                <Typography variant="h6">Asset allocation</Typography>
                <Typography variant="body2" color="text.secondary">Share of holdings with an available USD price.</Typography>
                {pricedHoldings.length ? (
                  <ReactECharts option={chartOption} style={{ height: 320, width: '100%' }} notMerge />
                ) : (
                  <Box sx={{ minHeight: 260, display: 'grid', placeItems: 'center' }}>
                    <Typography color="text.secondary">Allocation appears when priced balances are available.</Typography>
                  </Box>
                )}
                {updatedAt && <Typography variant="caption" color="text.secondary">Last refreshed {updatedAt.toLocaleTimeString()}</Typography>}
              </CardContent>
            </Card>
          </Box>
        </Stack>
      </Container>
    </Page>
  );
}
