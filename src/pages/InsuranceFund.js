// Insurance Fund & Auto-Deleveraging (#24) — fund snapshot, ledger,
// recent ADL liquidations and admin treasury controls.

import { useEffect, useState, useCallback } from 'react';
import {
  Box,
  Card,
  CardContent,
  CardHeader,
  Button,
  TextField,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Alert,
  Chip,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions
} from '@mui/material';
import {
  Security as ShieldIcon,
  Refresh as RefreshIcon,
  LocalHospital as FundIcon,
  Paid as DepositIcon,
  Logout as WithdrawIcon,
  Gavel as GavelIcon
} from '@mui/icons-material';
import axios from '../utils/axios';
import Page from '../components/Page';

const entryColor = {
  SEED: 'default',
  FUND_COVERED: 'error',
  ADL_SHORTFALL_COVERED: 'error',
  ADMIN_DEPOSIT: 'success',
  ADMIN_WITHDRAWAL: 'warning'
};

const entryLabel = {
  SEED: 'Seed',
  FUND_COVERED: 'Shortfall covered',
  ADL_SHORTFALL_COVERED: 'ADL covered',
  ADMIN_DEPOSIT: 'Deposit',
  ADMIN_WITHDRAWAL: 'Withdrawal'
};

const getConfirmationCopy = (confirmation) => {
  if (confirmation?.action === 'adl') {
    return {
      title: 'Confirm liquidation and ADL',
      message: `This will settle and liquidate position ${confirmation.positionId}. The action cannot be undone. Confirm the position and mark price before proceeding.`
    };
  }
  if (confirmation?.action === 'deposit') {
    return {
      title: 'Confirm fund deposit',
      message: `This will record a treasury deposit of ${confirmation.amount} USDT in the insurance fund ledger.`
    };
  }
  return {
    title: 'Confirm fund withdrawal',
    message: `This will withdraw ${confirmation?.amount} USDT from the insurance fund. The backend will reject amounts above the available balance.`
  };
};

export default function InsuranceFund() {
  const [fund, setFund] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [liquidations, setLiquidations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // admin controls
  const [depositAmount, setDepositAmount] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [adlOpen, setAdlOpen] = useState(false);
  const [adlPositionId, setAdlPositionId] = useState('');
  const [adlMark, setAdlMark] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const invalidAdlMark = adlMark !== '' && (!Number.isFinite(Number(adlMark)) || Number(adlMark) <= 0);

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  const fetchFund = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/insurance-fund');
      setFund(res.data.data?.fund || null);
      setLedger(res.data.data?.ledger || []);
      setLiquidations(res.data.data?.recentLiquidations || []);
    } catch {
      setFund(null);
      setLedger([]);
      setLiquidations([]);
    }
  }, []);

  useEffect(() => {
    fetchFund();
  }, [fetchFund]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      await fetchFund();
    } finally {
      setLoading(false);
    }
  }, [fetchFund]);

  const runAdl = async () => {
    const pid = Number(adlPositionId);
    if (!Number.isInteger(pid) || pid <= 0) {
      setError('Enter a valid position ID to run ADL');
      return;
    }
    setLoading(true);
    try {
      const res = await axios.post('/api/v1/insurance-fund/adl', {
        positionId: pid,
        markPrice: adlMark ? Number(adlMark) : undefined
      });
      const d = res.data.data || {};
      flash(
        d.fundedByInsuranceFund > 0
          ? `ADL complete — insurance fund covered ${Number(d.fundedByInsuranceFund).toFixed(2)} USDT of the shortfall`
          : 'ADL complete — position settled, no fund assistance needed'
      );
      setAdlOpen(false);
      setAdlPositionId('');
      setAdlMark('');
      await fetchFund();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'ADL run failed');
    } finally {
      setLoading(false);
    }
  };

  const deposit = async () => {
    const amount = Number(depositAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a positive deposit amount');
      return;
    }
    setLoading(true);
    try {
      const res = await axios.post('/api/v1/insurance-fund/deposit', { amountUsdt: amount });
      flash(`Deposited ${amount} USDT — new balance ${Number(res.data.data?.newBalance).toFixed(2)} USDT`);
      setDepositAmount('');
      await fetchFund();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Deposit failed');
    } finally {
      setLoading(false);
    }
  };

  const withdraw = async () => {
    const amount = Number(withdrawAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a positive withdrawal amount');
      return;
    }
    setLoading(true);
    try {
      const res = await axios.post('/api/v1/insurance-fund/withdraw', { amountUsdt: amount });
      flash(`Withdrew ${amount} USDT — new balance ${Number(res.data.data?.newBalance).toFixed(2)} USDT`);
      setWithdrawAmount('');
      await fetchFund();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Withdrawal failed');
    } finally {
      setLoading(false);
    }
  };

  const fmt = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const signed = (n) => {
    const v = Number(n || 0);
    return `${v > 0 ? '+' : ''}${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  };

  const stats = [
    { label: 'Fund Balance', value: fund ? fmt(fund.balanceUsdt) : '—', suffix: ' USDT' },
    { label: 'Shortfalls Covered', value: fund ? fmt(fund.totalFundShortfallsUsdt) : '—', suffix: ' USDT' },
    { label: 'Liquidations Backstopped', value: fund ? String(fund.totalLiquidations) : '—' },
    { label: 'Total Deposits', value: fund ? fmt(fund.totalDepositsUsdt) : '—', suffix: ' USDT' }
  ];

  return (
    <Page title="Insurance Fund" subtitle="Liquidation shortfalls, auto-deleveraging and treasury controls">
      <Box sx={{ display: 'grid', gap: 3 }}>
        {error && (
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {success && (
          <Alert severity="success" onClose={() => setSuccess(null)}>
            {success}
          </Alert>
        )}

        {/* Stats */}
        <Card>
          <CardHeader
            title="Fund Health"
            subtitle="Live insurance fund position"
            action={
              <Button size="small" startIcon={<RefreshIcon />} onClick={refresh} disabled={loading}>
                Refresh
              </Button>
            }
          />
          <CardContent>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 2 }}>
              {stats.map((s) => (
                <Box key={s.label} sx={{ p: 2, border: 1, borderColor: 'divider', borderRadius: 2 }}>
                  <Typography variant="caption" color="text.secondary">
                    {s.label}
                  </Typography>
                  <Typography variant="h5" fontWeight={700} sx={{ mt: 0.5 }}>
                    {s.value}
                    {s.suffix && (
                      <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 0.5 }}>
                        {s.suffix}
                      </Typography>
                    )}
                  </Typography>
                </Box>
              ))}
            </Box>
          </CardContent>
        </Card>

        {/* Admin treasury controls */}
        <Card>
          <CardHeader
            title="Treasury Controls"
            subtitle="Admin: backstop shortfalls (ADL), fund the treasury and sweep excess"
            avatar={<ShieldIcon />}
          />
          <CardContent>
            <Box sx={{ display: 'grid', gap: 2.5 }}>
              <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                  <TextField
                    label="Deposit (USDT)"
                    type="number"
                    size="small"
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    sx={{ width: 140 }}
                  />
                  <Button
                    variant="outlined"
                    startIcon={<DepositIcon />}
                    onClick={() => setConfirmation({ action: 'deposit', amount: depositAmount })}
                    disabled={loading || !Number.isFinite(Number(depositAmount)) || Number(depositAmount) <= 0}
                  >
                    Deposit to Fund
                  </Button>
                </Box>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                  <TextField
                    label="Withdraw (USDT)"
                    type="number"
                    size="small"
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    sx={{ width: 140 }}
                  />
                  <Button
                    variant="outlined"
                    startIcon={<WithdrawIcon />}
                    onClick={() => setConfirmation({ action: 'withdraw', amount: withdrawAmount })}
                    disabled={loading || !Number.isFinite(Number(withdrawAmount)) || Number(withdrawAmount) <= 0}
                  >
                    Sweep to Treasury
                  </Button>
                </Box>
                <Button
                  variant="contained"
                  startIcon={<GavelIcon />}
                  onClick={() => setAdlOpen(true)}
                  disabled={loading}
                >
                  Run ADL on Position
                </Button>
              </Box>
            </Box>
          </CardContent>
        </Card>

        {/* Ledger */}
        <Card>
          <CardHeader
            title="Fund Ledger"
            subtitle="Recent deposits, withdrawals and shortfall coverage"
            avatar={<FundIcon />}
          />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>When</TableCell>
                    <TableCell>Entry</TableCell>
                    <TableCell align="right">Amount (USDT)</TableCell>
                    <TableCell>Position</TableCell>
                    <TableCell>Note</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {ledger.map((l) => (
                    <TableRow key={l.id} hover>
                      <TableCell>{new Date(l.createdAt).toLocaleString()}</TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          color={entryColor[l.entryType] || 'default'}
                          label={entryLabel[l.entryType] || l.entryType}
                        />
                      </TableCell>
                      <TableCell align="right" color={Number(l.amountUsdt) < 0 ? 'error' : 'success'}>
                        {signed(l.amountUsdt)}
                      </TableCell>
                      <TableCell>{l.positionId || '—'}</TableCell>
                      <TableCell>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', maxWidth: 320 }}>
                          {l.note || '—'}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  ))}
                  {ledger.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={5} align="center">
                        No ledger entries yet
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>

        {/* Recent liquidations */}
        <Card>
          <CardHeader title="Recent Liquidations" subtitle="ADL / auto-deleveraging outcomes" avatar={<GavelIcon />} />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Position</TableCell>
                    <TableCell>Symbol</TableCell>
                    <TableCell>Trader</TableCell>
                    <TableCell align="right">Entry</TableCell>
                    <TableCell align="right">Qty</TableCell>
                    <TableCell align="right">Realized PnL</TableCell>
                    <TableCell>When</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {liquidations.map((p) => (
                    <TableRow key={p.positionId} hover>
                      <TableCell>#{p.positionId}</TableCell>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>
                          {p.symbol}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {p.side}
                        </Typography>
                      </TableCell>
                      <TableCell>{p.userName || '—'}</TableCell>
                      <TableCell align="right">{fmt(p.entryPrice)}</TableCell>
                      <TableCell align="right">{fmt(p.quantity)}</TableCell>
                      <TableCell align="right" color={Number(p.realizedPnl) < 0 ? 'error' : 'success'}>
                        {fmt(p.realizedPnl)}
                      </TableCell>
                      <TableCell>{p.closedAt ? new Date(p.closedAt).toLocaleString() : '—'}</TableCell>
                    </TableRow>
                  ))}
                  {liquidations.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} align="center">
                        No liquidations recorded yet
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      </Box>

      {/* ADL dialog */}
      <Dialog open={adlOpen} onClose={() => setAdlOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Run ADL</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'grid', gap: 2, mt: 1 }}>
            <TextField
              label="Position ID"
              type="number"
              size="small"
              fullWidth
              value={adlPositionId}
              onChange={(e) => setAdlPositionId(e.target.value)}
            />
            <TextField
              label="Mark price (optional)"
              type="number"
              size="small"
              fullWidth
              value={adlMark}
              onChange={(e) => setAdlMark(e.target.value)}
              error={invalidAdlMark}
              helperText={
                invalidAdlMark
                  ? 'Enter a positive mark price.'
                  : 'If omitted, the backend may use a configured symbol mark or entry price.'
              }
            />
            <Typography variant="body2" color="text.secondary">
              Settlement shortfall beyond the trader's collateral is covered by the insurance fund. Surplus is returned
              to the trader. If no mark price is supplied, the backend uses its configured symbol mark or falls back to
              the position entry price; this is not guaranteed to be a live market price.
            </Typography>
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2.5, gap: 1 }}>
          <Button onClick={() => setAdlOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => setConfirmation({ action: 'adl', positionId: adlPositionId, markPrice: adlMark })}
            disabled={
              loading || !Number.isInteger(Number(adlPositionId)) || Number(adlPositionId) <= 0 || invalidAdlMark
            }
          >
            Review ADL
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(confirmation)} onClose={() => setConfirmation(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{getConfirmationCopy(confirmation).title}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            {getConfirmationCopy(confirmation).message}
          </Typography>
          <Alert severity="warning" sx={{ mt: 2 }}>
            These operations require administrator permissions and change fund or position state.
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmation(null)} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color={confirmation?.action === 'adl' || confirmation?.action === 'withdraw' ? 'error' : 'primary'}
            disabled={loading}
            onClick={async () => {
              const action = confirmation?.action;
              setConfirmation(null);
              if (action === 'adl') await runAdl();
              if (action === 'deposit') await deposit();
              if (action === 'withdraw') await withdraw();
            }}
          >
            Confirm {confirmation?.action === 'adl' ? 'ADL' : confirmation?.action}
          </Button>
        </DialogActions>
      </Dialog>
    </Page>
  );
}
