// Referral & Affiliate Commission Engine — multi-tier affiliate tracking,
// real-time commission ledger, and automated payout pipeline.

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
  Typography,
  LinearProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const TIER_COLOR = { BRONZE: 'default', SILVER: 'info', GOLD: 'warning', PLATINUM: 'success' };
const COMMISSION_STATUS = { PENDING: 'warning', PAID: 'success', CANCELLED: 'error' };
const PAYOUT_STATUS = { COMPLETED: 'success', FAILED: 'error' };

const usdt = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ReferralAffiliate() {
  const [profile, setProfile] = useState(null);
  const [commissions, setCommissions] = useState([]);
  const [payouts, setPayouts] = useState([]);
  const [referees, setReferees] = useState([]);
  const [tiers, setTiers] = useState([]);
  const [referralCode, setReferralCode] = useState('');
  const [payoutConfirmOpen, setPayoutConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [payingOut, setPayingOut] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [res, referralRes] = await Promise.all([
        axios.get('/api/v1/affiliate/dashboard'),
        axios.get('/api/v1/referrals')
      ]);
      const d = res.data.data || {};
      setReferralCode(referralRes.data?.data?.referral_code || '');
      setProfile(d.profile);
      setCommissions(d.commissions || []);
      setPayouts(d.payouts || []);
      setReferees(d.referees || []);
      setTiers(d.profile?.tiers || []);
    } catch {
      setError('Failed to load affiliate dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const requestPayout = async () => {
    setPayoutConfirmOpen(false);
    setPayingOut(true);
    flash(null);
    try {
      const res = await axios.post('/api/v1/affiliate/payouts');
      const d = res.data.data || {};
      if (d.reason && d.paidUsdt === 0) {
        setError(d.reason);
      } else {
        flash(
          `Payout of ${usdt(d.paidUsdt)} USDT ${
            d.creditedToWallet ? 'credited to your USDT wallet' : 'recorded in ledger'
          }.`
        );
        fetchDashboard();
      }
    } catch {
      setError('Payout request failed');
    } finally {
      setPayingOut(false);
    }
  };

  const nextTier = profile?.next_tier;
  const progressPct = nextTier
    ? Math.min(100, Math.round((Number(profile.total_referral_volume_usdt || 0) / nextTier.minVolumeUsdt) * 100))
    : 100;

  return (
    <Page title="Referral & Affiliate">
      <Box sx={{ p: { xs: 2, md: 3 } }}>
        <Box sx={{ mb: 3 }}>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            Referral & Affiliate Desk
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Multi-tier affiliate tracking, real-time commission calculation and an automated payout pipeline.
          </Typography>
        </Box>

        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => flash(null)}>
            {error}
          </Alert>
        )}
        {success && (
          <Alert severity="success" sx={{ mb: 2 }} onClose={() => flash(null)}>
            {success}
          </Alert>
        )}

        {profile && (
          <>
            <Card sx={{ mb: 3 }}>
              <CardContent
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 2
                }}
              >
                <Box>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                    Your referral code
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Share this code with people you invite to NextGen Crypto.
                  </Typography>
                  <Typography variant="h6" sx={{ mt: 1, letterSpacing: 1 }}>
                    {referralCode || 'Not available'}
                  </Typography>
                </Box>
                <Button
                  variant="outlined"
                  disabled={!referralCode}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(referralCode);
                      flash('Referral code copied.');
                    } catch {
                      setError('Clipboard access is unavailable in this browser.');
                    }
                  }}
                >
                  Copy code
                </Button>
              </CardContent>
            </Card>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 1, sm: 2, md: 4 }, gap: 2, mb: 3 }}>
              <Card>
                <CardContent>
                  <Typography variant="body2" color="text.secondary">
                    Affiliate Tier
                  </Typography>
                  <Box sx={{ mt: 0.5 }}>
                    <Chip
                      label={profile.tier}
                      color={TIER_COLOR[profile.tier] || 'default'}
                      variant="outlined"
                      sx={{ fontWeight: 700, fontSize: '1.1rem' }}
                    />
                  </Box>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <Typography variant="body2" color="text.secondary">
                    Total Referral Volume
                  </Typography>
                  <Typography variant="h5" sx={{ fontWeight: 700 }}>
                    {usdt(profile.total_referral_volume_usdt)} USDT
                  </Typography>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <Typography variant="body2" color="text.secondary">
                    Pending Earnings
                  </Typography>
                  <Typography variant="h5" sx={{ fontWeight: 700 }}>
                    {usdt(profile.pending_earnings_usdt)} USDT
                  </Typography>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <Typography variant="body2" color="text.secondary">
                    Lifetime Earnings
                  </Typography>
                  <Typography variant="h5" sx={{ fontWeight: 700, color: 'success.main' }}>
                    {usdt(profile.lifetime_earnings_usdt)} USDT
                  </Typography>
                </CardContent>
              </Card>
            </Box>

            <Card sx={{ mb: 3 }}>
              <CardHeader
                title="Tier Progress"
                subheader={
                  nextTier
                    ? `Reach ${nextTier.tier} at ${usdt(nextTier.minVolumeUsdt)} USDT volume — ${usdt(
                        nextTier.volumeToGoUsdt
                      )} to go`
                    : 'Top tier reached'
                }
              />
              <CardContent>
                <LinearProgress
                  variant="determinate"
                  value={progressPct}
                  color={TIER_COLOR[profile.tier] === 'default' ? 'secondary' : TIER_COLOR[profile.tier]}
                  sx={{ mb: 1, borderRadius: 2 }}
                />
                <Typography variant="body2" color="text.secondary">
                  Direct referrals: {profile.direct_referrals}
                </Typography>
                <Box sx={{ mt: 2, display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                  {tiers.map((t) => (
                    <Chip
                      key={t.tier}
                      label={`${t.tier} · ${usdt(t.minVolumeUsdt)} USDT`}
                      color={t.tier === profile.tier ? 'primary' : 'default'}
                      variant={t.tier === profile.tier ? 'filled' : 'outlined'}
                    />
                  ))}
                </Box>
              </CardContent>
            </Card>
          </>
        )}

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Payout Pipeline"
            subheader="Sweep pending earnings into your USDT wallet. Minimum payout threshold applies."
            action={
              <Button
                variant="contained"
                color="primary"
                disabled={payingOut || !profile || Number(profile.pending_earnings_usdt || 0) <= 0}
                onClick={() => setPayoutConfirmOpen(true)}
              >
                {payingOut ? 'Processing…' : 'Request Payout'}
              </Button>
            }
          />
          <CardContent>
            {payouts.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                No payouts processed yet.
              </Typography>
            ) : (
              <TableContainer sx={{ overflowX: 'auto' }}>
                <Table size="small" sx={{ minWidth: 560 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Date</TableCell>
                      <TableCell>Amount (USDT)</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Note</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {payouts.map((p) => (
                      <TableRow key={p.id} hover>
                        <TableCell>{new Date(p.created_at).toLocaleString()}</TableCell>
                        <TableCell>{usdt(p.amount_usdt)}</TableCell>
                        <TableCell>
                          <Chip label={p.status} size="small" color={PAYOUT_STATUS[p.status] || 'default'} />
                        </TableCell>
                        <TableCell>{p.note || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader title="Commission Ledger" subheader="Latest affiliate commissions across the referral chain" />
          <CardContent>
            {commissions.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                No commissions recorded yet. Share your referral link to start earning.
              </Typography>
            ) : (
              <TableContainer sx={{ overflowX: 'auto' }}>
                <Table size="small" sx={{ minWidth: 760 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Trader</TableCell>
                      <TableCell>Pair</TableCell>
                      <TableCell>Tier Level</TableCell>
                      <TableCell>Volume (USDT)</TableCell>
                      <TableCell>Pct</TableCell>
                      <TableCell>Commission (USDT)</TableCell>
                      <TableCell>Status</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {commissions.map((c) => (
                      <TableRow key={c.id} hover>
                        <TableCell>{c.trader_name || c.trader_email || c.trader_id}</TableCell>
                        <TableCell>{c.symbol}</TableCell>
                        <TableCell>{c.tier_level}</TableCell>
                        <TableCell>{usdt(c.trade_volume_usdt)}</TableCell>
                        <TableCell>{c.commission_pct}</TableCell>
                        <TableCell>{usdt(c.commission_usdt)}</TableCell>
                        <TableCell>
                          <Chip label={c.status} size="small" color={COMMISSION_STATUS[c.status] || 'default'} />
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
          <CardHeader title="Direct Referrals" subheader={`${referees.length} traders joined through you`} />
          <CardContent>
            {referees.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                No direct referrals yet.
              </Typography>
            ) : (
              <TableContainer sx={{ overflowX: 'auto' }}>
                <Table size="small" sx={{ minWidth: 480 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Name</TableCell>
                      <TableCell>Email</TableCell>
                      <TableCell>Joined</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {referees.map((r) => (
                      <TableRow key={r.id} hover>
                        <TableCell>{r.name}</TableCell>
                        <TableCell>{r.email}</TableCell>
                        <TableCell>{new Date(r.created_at).toLocaleDateString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        {loading && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            Loading affiliate dashboard…
          </Typography>
        )}
        <Dialog open={payoutConfirmOpen} onClose={() => setPayoutConfirmOpen(false)}>
          <DialogTitle>Confirm affiliate payout</DialogTitle>
          <DialogContent>
            <DialogContentText>
              This will transfer your available pending affiliate earnings to your USDT wallet. Continue?
            </DialogContentText>
            <Typography variant="subtitle1" sx={{ mt: 2, fontWeight: 700 }}>
              {usdt(profile?.pending_earnings_usdt)} USDT
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setPayoutConfirmOpen(false)}>Cancel</Button>
            <Button variant="contained" onClick={requestPayout} disabled={payingOut}>
              Confirm payout
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Page>
  );
}
