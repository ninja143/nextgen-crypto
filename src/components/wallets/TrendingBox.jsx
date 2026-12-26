import { useSelector } from 'react-redux';
// material
import { styled } from '@mui/material/styles';
import { Card, Typography } from '@mui/material';
// ----
import { SUPPORTED_COINS } from '../../utils/staticData';
import { fCurrency } from '../../utils/formatNumber';

const MONO = 'IBM Plex Mono, monospace';

// ----------------------------------------------------------------------

const CellStyle = styled('div')(({ theme }) => ({
  flex: 1,
  padding: theme.spacing(1.5, 2),
  borderLeft: `1px solid ${theme.palette.divider}`,
  '&:first-of-type': {
    borderLeft: 'none'
  }
}));

// ----------------------------------------------------------------------

export default function TrendingBox() {
  const { prices } = useSelector((state) => state);

  const trendingCoins = ['btc', 'eth', 'sol', 'algo'];

  return (
    <Card sx={{ overflow: 'hidden' }}>
      <div style={{ display: 'flex', overflowX: 'auto' }}>
        {trendingCoins.map((item) => (
          <CellStyle key={item}>
            <Typography variant="body2" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <img
                src={SUPPORTED_COINS[item]?.icon}
                alt={SUPPORTED_COINS[item]?.label}
                style={{ width: 16, height: 16 }}
              />
              {SUPPORTED_COINS[item]?.label}
            </Typography>
            <Typography
              component="span"
              sx={{
                fontSize: '1.1rem',
                fontFamily: MONO,
                fontWeight: 500,
                fontVariantNumeric: 'tabular-nums',
                mt: 0.5,
                display: 'block'
              }}
            >
              {fCurrency(prices[item]?.price)}
            </Typography>
          </CellStyle>
        ))}
      </div>
    </Card>
  );
}
