import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import { Link as RouterLink } from 'react-router-dom';
import _ from 'lodash';
// material
import { Button, Card, Typography, Stack, Link, Skeleton } from '@mui/material';
// utils
import { fCurrency, fNumberWithDecimal } from '../../utils/formatNumber';
//--------
import { PATH_DASHBOARD } from '../../routes/paths';

const MONO = 'IBM Plex Mono, monospace';

// ----------------------------------------------------------------------

export default function TotalBalance() {
  const { prices, balance } = useSelector((state) => state);

  const totalBalance = useMemo(() => {
    const data = Object.keys(balance)
      .filter((symbol) => !!prices[symbol])
      .map((item) => ({
        usdValue: balance[item] * prices[item]?.price,
        symbol: item
      }));
    return _.sumBy(data, 'usdValue');
  }, [prices, balance]);

  const loading = _.isEmpty(balance) || _.isEmpty(prices);

  return (
    <Card sx={{ p: 3, mb: 2 }}>
      <Typography variant="overline" color="text.secondary">
        Total balance
      </Typography>

      <Stack spacing={2} sx={{ mt: 1 }}>
        {loading ? (
          <Stack spacing={1}>
            <Skeleton variant="text" width={240} />
            <Skeleton variant="text" width={160} />
          </Stack>
        ) : (
          <>
            <Stack direction="row" alignItems="baseline" spacing={1}>
              <Typography component="span" sx={{ fontSize: 40, lineHeight: 1, fontFamily: MONO, fontWeight: 500 }}>
                {fCurrency(totalBalance)}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                USD
              </Typography>
            </Stack>
            <Typography variant="body2" color="text.secondary">
              ≈ {fNumberWithDecimal(totalBalance / prices.btc?.price)} BTC
            </Typography>

            <Stack direction="row" spacing={1.5}>
              <Link underline="none" component={RouterLink} to={PATH_DASHBOARD.general.deposit} sx={{ width: '50%' }}>
                <Button fullWidth variant="contained">
                  Deposit
                </Button>
              </Link>
              <Link underline="none" component={RouterLink} to={PATH_DASHBOARD.general.withdraw} sx={{ width: '50%' }}>
                <Button fullWidth variant="outlined">
                  Withdraw
                </Button>
              </Link>
            </Stack>
          </>
        )}
      </Stack>
    </Card>
  );
}
