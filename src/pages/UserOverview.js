/* eslint-disable prettier/prettier */
import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { Link as RouterLink } from 'react-router-dom';
import {
  Box, Button, Card, CardContent, Chip, Grid, Link, Stack, Table, TableBody,
  TableCell, TableContainer, TableHead, TableRow, Typography
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import Page from '../components/Page';
import { PATH_DASHBOARD } from '../routes/paths';
import { SUPPORTED_COINS } from '../utils/staticData';

const currency = (value) => {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2
  }).format(value);
};

const quantity = (value) => new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 8
}).format(value);

export default function UserOverview() {
  const theme = useTheme();
  const { balance = {}, prices = {} } = useSelector((state) => state);

  const holdings = useMemo(() => Object.keys(balance)
    .filter((symbol) => Boolean(SUPPORTED_COINS[symbol]))
    .map((symbol) => {
      const amount = Number(balance[symbol]) || 0;
      const price = Number(prices[symbol]?.price);
      return {
        symbol,
        amount,
        price: Number.isFinite(price) ? price : null,
        value: Number.isFinite(price) ? amount * price : null,
        coin: SUPPORTED_COINS[symbol]
      };
    })
    .sort((a, b) => (b.value ?? -1) - (a.value ?? -1)), [balance, prices]);

  const totalValue = holdings.reduce((sum, item) => sum + (item.value ?? 0), 0);
  const valuedCount = holdings.filter((item) => item.value !== null).length;
  const topHolding = holdings.find((item) => item.value !== null);

  const metrics = [
    { label: 'Portfolio value', value: currency(totalValue), detail: 'Based on available wallet balances and market prices' },
    { label: 'Assets held', value: String(holdings.length), detail: 'Supported assets with wallet balances' },
    { label: 'Priced assets', value: String(valuedCount), detail: 'Holdings with a current price in the app store' },
    { label: 'Largest holding', value: topHolding ? topHolding.coin.label : '—', detail: topHolding ? currency(topHolding.value) : 'No priced holdings yet' }
  ];

  return (
    <Page title="Overview | NextGen Crypto">
      <Box sx={{ pb: 3 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} spacing={2} sx={{ mb: 3 }}>
          <Box>
            <Typography variant="h3" sx={{ fontSize: { xs: '1.65rem', md: '2rem' } }}>Your portfolio</Typography>
            <Typography color="text.secondary" variant="body2" sx={{ mt: 0.75 }}>
              A clear view of your wallet holdings and available trading actions.
            </Typography>
          </Box>
          <Stack direction="row" spacing={1} flexWrap="wrap">
            <Button component={RouterLink} to={PATH_DASHBOARD.general.deposit} variant="contained">Deposit</Button>
            <Button component={RouterLink} to={PATH_DASHBOARD.general.derivativesDesk} variant="outlined">Open trading desk</Button>
          </Stack>
        </Stack>

        <Grid container spacing={2}>
          {metrics.map((metric) => (
            <Grid item xs={12} sm={6} xl={3} key={metric.label}>
              <Card sx={{ height: '100%' }}>
                <CardContent>
                  <Typography color="text.secondary" variant="body2">{metric.label}</Typography>
                  <Typography variant="h4" sx={{ mt: 1, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{metric.value}</Typography>
                  <Typography color="text.secondary" variant="caption" sx={{ display: 'block', mt: 1 }}>{metric.detail}</Typography>
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>

        <Grid container spacing={2} sx={{ mt: 0.5 }}>
          <Grid item xs={12} lg={8}>
            <Card>
              <CardContent sx={{ pb: 1 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2}>
                  <Box>
                    <Typography variant="h6">Asset allocation</Typography>
                    <Typography variant="body2" color="text.secondary">Wallet balances valued using the latest prices available in the app.</Typography>
                  </Box>
                  <Chip size="small" label="Wallet data" variant="outlined" />
                </Stack>
              </CardContent>
              <TableContainer sx={{ width: '100%', overflowX: 'auto' }}>
                <Table size="small" sx={{ minWidth: 460 }} aria-label="Portfolio asset holdings">
                  <TableHead>
                    <TableRow>
                      <TableCell>Asset</TableCell>
                      <TableCell align="right">Balance</TableCell>
                      <TableCell align="right">Price</TableCell>
                      <TableCell align="right">Value</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {holdings.map((item) => (
                      <TableRow hover key={item.symbol}>
                        <TableCell>
                          <Stack direction="row" alignItems="center" spacing={1.25}>
                            <Box component="img" src={item.coin.icon} alt="" sx={{ width: 28, height: 28 }} />
                            <Box>
                              <Typography variant="subtitle2">{item.coin.label}</Typography>
                              <Typography variant="caption" color="text.secondary">{item.coin.name}</Typography>
                            </Box>
                          </Stack>
                        </TableCell>
                        <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{quantity(item.amount)} {item.coin.label}</TableCell>
                        <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{item.price === null ? '—' : currency(item.price)}</TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{item.value === null ? '—' : currency(item.value)}</TableCell>
                      </TableRow>
                    ))}
                    {!holdings.length && (
                      <TableRow>
                        <TableCell colSpan={4}>
                          <Box sx={{ py: 4, textAlign: 'center' }}>
                            <Typography variant="subtitle1">Your portfolio is ready when you are</Typography>
                            <Typography color="text.secondary" variant="body2" sx={{ mt: 0.5 }}>No supported wallet balances are available yet.</Typography>
                            <Button component={RouterLink} to={PATH_DASHBOARD.general.deposit} sx={{ mt: 1.5 }}>Make a deposit</Button>
                          </Box>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </Card>
          </Grid>

          <Grid item xs={12} lg={4}>
            <Card sx={{ height: '100%' }}>
              <CardContent>
                <Typography variant="h6">Quick actions</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 2 }}>Move between your core account workflows.</Typography>
                <Stack spacing={1.25}>
                  {[
                    { title: 'View wallet', description: 'See balances and market overview', path: PATH_DASHBOARD.general.wallet },
                    { title: 'Withdraw assets', description: 'Review withdrawal options', path: PATH_DASHBOARD.general.withdraw },
                    { title: 'Derivatives desk', description: 'Access the existing trading workspace', path: PATH_DASHBOARD.general.derivativesDesk },
                    { title: 'Friendly transfer', description: 'Transfer supported assets to another user', path: PATH_DASHBOARD.general.friendlyTransfer }
                  ].map((action) => (
                    <Link key={action.title} component={RouterLink} to={action.path} underline="none" color="inherit">
                      <Box sx={{ p: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: 1.5, transition: 'border-color 160ms ease, background-color 160ms ease', '&:hover': { borderColor: theme.palette.primary.main, bgcolor: theme.palette.action.hover }, '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }}>
                        <Typography variant="subtitle2">{action.title}</Typography>
                        <Typography variant="caption" color="text.secondary">{action.description}</Typography>
                      </Box>
                    </Link>
                  ))}
                </Stack>
              </CardContent>
            </Card>
          </Grid>
        </Grid>
      </Box>
    </Page>
  );
}
