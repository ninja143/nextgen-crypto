import { useMemo } from 'react';
import { useSelector } from 'react-redux';
import _ from 'lodash';
// material
import { styled } from '@mui/material/styles';
import { Card, Typography, Stack, Skeleton } from '@mui/material';
// utils
import { fNumberWithDecimal, fCurrency } from '../../utils/formatNumber';
import { SUPPORTED_COINS } from '../../utils/staticData';

const MONO = 'IBM Plex Mono, monospace';

// ----------------------------------------------------------------------

const RowStyle = styled('div')(({ theme }) => ({
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: theme.spacing(1, 0),
  borderBottom: `1px solid ${theme.palette.divider}`,
  '&:last-child': {
    borderBottom: 'none'
  }
}));

const ImgStyle = styled('img')(() => ({
  width: 22,
  height: 22,
  marginRight: 10
}));

// ----------------------------------------------------------------------

export default function CurrentBalance() {
  const { prices, balance } = useSelector((state) => state);

  const myBalance = useMemo(() => {
    const data = Object.keys(balance)
      .filter((symbol) => !!SUPPORTED_COINS[symbol])
      .map((item) => ({
        asset: balance[item],
        usdValue: balance[item] * prices[item]?.price,
        symbol: item
      }));
    return _.orderBy(data, ['usdValue', 'symbol'], ['desc', 'asc']);
  }, [prices, balance]);

  const loading = _.isEmpty(balance) || _.isEmpty(prices);

  return (
    <Card sx={{ p: 3, minHeight: 688 }}>
      <Typography variant="overline" color="text.secondary">
        Holdings
      </Typography>

      <Stack spacing={0} sx={{ mt: 2 }}>
        {loading ? (
          <Stack spacing={1.5}>
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} variant="text" width="80%" />
            ))}
          </Stack>
        ) : (
          myBalance.map((item) => (
            <RowStyle key={item.symbol}>
              <Typography variant="body2" sx={{ display: 'flex', alignItems: 'center' }}>
                <ImgStyle alt={item.symbol} src={SUPPORTED_COINS[item.symbol]?.icon} />
                {SUPPORTED_COINS[item.symbol]?.name}
              </Typography>
              <Stack spacing={0.25} alignItems="flex-end">
                <Typography
                  component="span"
                  sx={{ fontSize: '0.9rem', fontFamily: MONO, fontVariantNumeric: 'tabular-nums' }}
                >
                  {fNumberWithDecimal(item.asset)} {SUPPORTED_COINS[item.symbol]?.label}
                </Typography>
                <Typography
                  component="span"
                  variant="body2"
                  color="text.secondary"
                  sx={{ fontFamily: MONO, fontVariantNumeric: 'tabular-nums' }}
                >
                  {fCurrency(item.usdValue)}
                </Typography>
              </Stack>
            </RowStyle>
          ))
        )}
      </Stack>
    </Card>
  );
}
