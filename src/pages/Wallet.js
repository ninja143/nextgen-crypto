import { useEffect, useReducer } from 'react';
import PropTypes from 'prop-types';
import axios from 'axios';
import { Icon } from '@iconify/react';
import _ from 'lodash';
import ReactECharts from 'echarts-for-react';
import { useTranslation } from 'react-i18next';
// material
import { useTheme } from '@mui/material/styles';
import {
  Container,
  Box,
  Card,
  Table,
  TableRow,
  TableBody,
  TableCell,
  TableHead,
  CardHeader,
  Typography,
  TableContainer,
  Skeleton
} from '@mui/material';
// hooks
import useSettings from '../hooks/useSettings';
// components
import Page from '../components/Page';
import Scrollbar from '../components/Scrollbar';
import InternalWallet from '../components/wallets';
// utils
import { fNumber, fNumberWithDecimal, fPercent } from '../utils/formatNumber';
import { MARKET_COINS } from '../utils/staticData';

// ----------------------------------------------------------------------
const QUOTE = 'USDT';

const BINANCE_BASE_API = 'https://api.binance.com/api';
const KLINE_ENDPOINT = `${BINANCE_BASE_API}/v3/klines`;
const TICKER_24HR = `${BINANCE_BASE_API}/v3/ticker/24hr`;

const KLINE_INTERVAL = '30m';
const KLINE_INTERVAL_WEEK = '1h';

const REFRESH_TIME = 30 * 1000;

const MONO = 'IBM Plex Mono, monospace';

const buildChartOption = (data, color) => ({
  color,
  backgroundColor: 'transparent',
  xAxis: {
    type: 'category',
    show: false
  },
  yAxis: {
    type: 'value',
    show: false,
    min: Math.min(...data),
    max: Math.max(...data)
  },
  series: [
    {
      data,
      type: 'line',
      smooth: true,
      showSymbol: false,
      lineStyle: { width: 1.5 }
    }
  ],
  grid: {
    show: false,
    top: '10%',
    bottom: '10%',
    left: '0',
    right: '0'
  }
});

const CryptoRow = ({ crypto }) => {
  const theme = useTheme();

  const [state, setState] = useReducer((old, action) => ({ ...old, ...action }), {
    chart: [],
    chart7d: [],
    percent: '',
    price: '',
    quoteVolume: '',
    volume: ''
  });

  const { chart, chart7d, percent, price, volume, quoteVolume } = state;

  const isUp = Number(percent) >= 0;
  const weekUp = !_.isEmpty(chart7d) && chart7d[chart7d.length - 1] >= chart7d[0];

  const fetchTickerFromBinance24hr = async (tokenSymbol) => {
    const res = await axios.get(TICKER_24HR, { params: { symbol: tokenSymbol + QUOTE } });
    const price = Number(res.data.lastPrice);
    const percent = Number(res.data.priceChangePercent);
    const volume = Number(res.data.volume);
    const quoteVolume = Number(res.data.quoteVolume);
    return { price, percent, volume, quoteVolume };
  };

  useEffect(() => {
    const getChartData = async () => {
      if (!crypto.symbol) return;
      const res = await axios.get(KLINE_ENDPOINT, {
        params: {
          symbol: crypto.symbol + QUOTE,
          interval: KLINE_INTERVAL,
          startTime: new Date().getTime() - 24 * 3600 * 1000
        }
      });
      const chartData = res.data.map((c) => c[4]);

      setState({
        chart: chartData
      });
    };

    const getChartData7d = async () => {
      if (!crypto.symbol) return;
      const res = await axios.get(KLINE_ENDPOINT, {
        params: {
          symbol: crypto.symbol + QUOTE,
          interval: KLINE_INTERVAL_WEEK,
          startTime: new Date().getTime() - 7 * 24 * 3600 * 1000
        }
      });
      const chartData = res.data.map((c) => c[4]);

      setState({
        chart7d: chartData
      });
    };

    const getTicker24hr = async () => {
      if (!crypto.symbol) return;
      const fetchData = await fetchTickerFromBinance24hr(crypto.symbol);

      const { price, percent, volume, quoteVolume } = fetchData;
      setState({
        price,
        percent,
        volume,
        quoteVolume
      });
    };

    getTicker24hr();
    getChartData();
    getChartData7d();

    const intervalCrypto = setInterval(() => {
      getTicker24hr();
      getChartData();
      getChartData7d();
    }, REFRESH_TIME);

    return () => clearInterval(intervalCrypto);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cellSx = { borderBottom: `1px solid ${theme.palette.divider}` };
  const numSx = { fontFamily: MONO, fontVariantNumeric: 'tabular-nums' };

  return (
    <TableRow sx={{ '&:hover': { backgroundColor: theme.palette.action.hover } }}>
      <TableCell sx={cellSx}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Box component="img" src={crypto.icon} alt={crypto.symbol} sx={{ width: 36, height: 36, borderRadius: 8 }} />
          <Box>
            <Typography variant="subtitle2">{crypto.symbol}</Typography>
            <Typography variant="body2" color="text.secondary">
              {crypto.name}
            </Typography>
          </Box>
        </Box>
      </TableCell>
      <TableCell align="right" sx={{ ...cellSx, ...numSx }}>
        ${price ? fNumberWithDecimal(Math.round(price * 1e8) / 1e8) : '—'}
      </TableCell>
      <TableCell
        align="right"
        sx={{
          ...cellSx,
          ...numSx,
          color: isUp ? theme.palette.success.main : theme.palette.error.main
        }}
      >
        {isUp ? <Icon icon="ant-design:caret-up-filled" /> : <Icon icon="ant-design:caret-down-filled" />}{' '}
        {fPercent(percent)}
      </TableCell>
      <TableCell align="right" sx={cellSx}>
        <Box>
          <Typography variant="subtitle2" sx={numSx}>
            ${fNumber(quoteVolume)}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={numSx}>
            {fNumber(volume)} {crypto.symbol}
          </Typography>
        </Box>
      </TableCell>
      <TableCell align="right" sx={cellSx}>
        {_.isEmpty(chart) ? (
          <Skeleton variant="rounded" width={170} height={40} />
        ) : (
          <ReactECharts
            option={buildChartOption(chart, isUp ? theme.palette.success.main : theme.palette.error.main)}
            style={{ height: 48, width: 170 }}
          />
        )}
      </TableCell>
      <TableCell align="right" sx={{ ...cellSx, paddingRight: 0 }}>
        {_.isEmpty(chart7d) ? (
          <Skeleton variant="rounded" width={170} height={40} />
        ) : (
          <ReactECharts
            option={buildChartOption(chart7d, weekUp ? theme.palette.success.main : theme.palette.error.main)}
            style={{ height: 48, width: 170 }}
          />
        )}
      </TableCell>
    </TableRow>
  );
};

CryptoRow.propTypes = {
  crypto: PropTypes.object
};

export default function PageOne() {
  const { themeStretch } = useSettings();
  const { t } = useTranslation();

  return (
    <Page title={`${t('wallet.title')} | ${t('appName')}`}>
      <Container maxWidth={themeStretch ? false : 'lg'}>
        <Typography variant="h3">{t('wallet.title')}</Typography>
        <InternalWallet />
        <Card sx={{ pb: 3, mt: 3 }}>
          <CardHeader title={t('wallet.market')} subheader={t('wallet.subtitle')} />
          <Scrollbar>
            <TableContainer sx={{ minWidth: 960 }}>
              <Table sx={{ '& .MuiTableCell-head': { py: 1.5 } }}>
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ border: 'none' }}>Name</TableCell>
                    <TableCell align="right" sx={{ border: 'none' }}>
                      Price
                    </TableCell>
                    <TableCell align="right" sx={{ border: 'none' }}>
                      24h %
                    </TableCell>
                    <TableCell align="right" sx={{ border: 'none' }}>
                      Volume (24h)
                    </TableCell>
                    <TableCell align="right" sx={{ border: 'none' }}>
                      24h
                    </TableCell>
                    <TableCell align="right" sx={{ border: 'none', pr: 0 }}>
                      7d
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {MARKET_COINS.map((row) => (
                    <CryptoRow crypto={row} key={row.name} />
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Scrollbar>
        </Card>
      </Container>
    </Page>
  );
}
