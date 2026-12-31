// Institutional Sub-Accounts (#25) — segregated child accounts with RBAC roles,
// parent wallet funding, inter-account transfers and a movement ledger.

import { useEffect, useState, useCallback } from 'react';
import {
  Box,
  Card,
  CardContent,
  CardHeader,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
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
  FormControl,
  InputLabel,
  Select,
  MenuItem
} from '@mui/material';
import {
  AccountTree as DeskIcon,
  Add as AddIcon,
  SwapHoriz as TransferIcon,
  Refresh as RefreshIcon,
  Lock as FreezeIcon,
  LockOpen as UnfreezeIcon
} from '@mui/icons-material';
import axios from '../utils/axios';
import Page from '../components/Page';

const ROLE_COLORS = { ADMIN: 'error', TREASURY: 'warning', TRADER: 'info', VIEWER: 'default' };
const SUB_STATUS_COLORS = { ACTIVE: 'success', FROZEN: 'default' };
const ACTION_COLORS = { DEPOSIT: 'success', WITHDRAWAL: 'warning', BETWEEN: 'info' };
const ROLES = ['ADMIN', 'TREASURY', 'TRADER', 'VIEWER'];
const ACTIONS = ['DEPOSIT', 'WITHDRAWAL', 'BETWEEN'];

const getPendingActionTitle = (pendingAction) => {
  if (pendingAction?.type === 'transfer') return 'Confirm institutional fund transfer';
  if (pendingAction?.nextStatus === 'FROZEN') return 'Freeze sub-account?';
  return 'Unfreeze sub-account?';
};

const getPendingActionLabel = (pendingAction) => {
  if (pendingAction?.type === 'transfer') return 'Confirm transfer';
  if (pendingAction?.nextStatus === 'FROZEN') return 'Freeze account';
  return 'Unfreeze account';
};

export default function Institutional() {
  const [desk, setDesk] = useState(null);
  const [subs, setSubs] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [parentBalances, setParentBalances] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [pendingAction, setPendingAction] = useState(null);

  // create sub-account
  const [subLabel, setSubLabel] = useState('');
  const [subRole, setSubRole] = useState('TRADER');

  // transfer form
  const [action, setAction] = useState('DEPOSIT');
  const [coin, setCoin] = useState('USDT');
  const [amount, setAmount] = useState('');
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [note, setNote] = useState('');

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  const fetchDesk = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/institutional');
      const d = res.data.data || {};
      setDesk(d.desk || null);
      setSubs(d.subAccounts || []);
      setTransfers(d.transfers || []);
      setParentBalances(d.parentBalances || {});
    } catch {
      setDesk(null);
      setSubs([]);
      setTransfers([]);
      setParentBalances({});
    }
  }, []);

  useEffect(() => {
    fetchDesk();
  }, [fetchDesk]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      await fetchDesk();
    } finally {
      setLoading(false);
    }
  }, [fetchDesk]);

  const createSubAccount = async () => {
    setLoading(true);
    try {
      const res = await axios.post('/api/v1/institutional/sub-accounts', { label: subLabel, role: subRole });
      const created = res.data.data?.subAccount;
      flash(`Sub-account ${created?.code} created`);
      setSubLabel('');
      setSubRole('TRADER');
      await fetchDesk();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to create sub-account');
    } finally {
      setLoading(false);
    }
  };

  const toggleFreeze = async (sub) => {
    const nextStatus = sub.status === 'FROZEN' ? 'ACTIVE' : 'FROZEN';
    setLoading(true);
    try {
      await axios.post(`/api/v1/institutional/sub-accounts/${sub.id}/status`, { status: nextStatus });
      flash(nextStatus === 'FROZEN' ? `Froze ${sub.code}` : `Unfroze ${sub.code}`);
      await fetchDesk();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to update sub-account status');
    } finally {
      setLoading(false);
    }
  };

  const sendTransfer = async () => {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a positive amount');
      return;
    }
    if (!coin.trim()) {
      setError('Enter a coin');
      return;
    }
    if (action === 'DEPOSIT' && !toId) {
      setError('Select a target sub-account for the deposit');
      return;
    }
    if (action === 'WITHDRAWAL' && !fromId) {
      setError('Select a source sub-account for the withdrawal');
      return;
    }
    if (action === 'BETWEEN' && (!fromId || !toId || Number(fromId) === Number(toId))) {
      setError('Select two different sub-accounts for a between transfer');
      return;
    }
    setLoading(true);
    try {
      const res = await axios.post('/api/v1/institutional/transfer', {
        action,
        coin: coin.trim(),
        amount: amt,
        fromId: fromId || undefined,
        toId: toId || undefined,
        note: note.trim() || undefined
      });
      const d = res.data.data || {};
      flash(`${action} of ${amt} ${d.coin} complete (${d.fromCode} → ${d.toCode})`);
      setAmount('');
      setNote('');
      await fetchDesk();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Transfer failed');
    } finally {
      setLoading(false);
    }
  };

  const fmt = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 8 });

  return (
    <Page title="Institutional" subtitle="Sub-accounts, segregated funds and role-based access control">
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

        {/* Desk + parent balances */}
        <Card>
          <CardHeader
            title={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <DeskIcon color="primary" />
                <Typography variant="h6">{desk?.name || 'Institutional Desk'}</Typography>
                {desk?.status === 'SUSPENDED' && <Chip size="small" color="error" label="SUSPENDED" />}
              </Box>
            }
            subtitle={
              desk
                ? `Sub-accounts: ${desk.totalSubAccounts} · Desk created ${new Date(
                    desk.createdAt
                  ).toLocaleDateString()}`
                : 'Loading desk'
            }
            action={
              <Button size="small" startIcon={<RefreshIcon />} onClick={refresh} disabled={loading}>
                Refresh
              </Button>
            }
          />
          <CardContent>
            <Typography variant="overline" color="text.secondary">
              Parent wallet balances
            </Typography>
            {Object.keys(parentBalances).length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                No parent wallet balances yet — deposit funds to the main wallet to start allocating.
              </Typography>
            ) : (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
                {Object.entries(parentBalances)
                  .filter(([, v]) => Number(v) > 0)
                  .map(([c, v]) => (
                    <Chip key={c} label={`${fmt(v)} ${c}`} sx={{ minHeight: 36 }} />
                  ))}
              </Box>
            )}
          </CardContent>
        </Card>

        <Grid container spacing={3}>
          {/* Create sub-account */}
          <Grid item xs={12} md={4}>
            <Card sx={{ height: '100%' }}>
              <CardHeader title="New Sub-Account" subtitle="Create a segregated child account" />
              <CardContent>
                <Box sx={{ display: 'grid', gap: 2 }}>
                  <TextField
                    label="Label"
                    placeholder="e.g. Fund A, Trading Desk 2"
                    value={subLabel}
                    onChange={(e) => setSubLabel(e.target.value)}
                    size="small"
                  />
                  <FormControl size="small">
                    <InputLabel>Role</InputLabel>
                    <Select value={subRole} onChange={(e) => setSubRole(e.target.value)} label="Role">
                      {ROLES.map((r) => (
                        <MenuItem key={r} value={r}>
                          {r}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <Typography variant="caption" color="text.secondary">
                    Only ADMIN and TREASURY sub-accounts can move funds between sub-accounts.
                  </Typography>
                  <Button variant="contained" startIcon={<AddIcon />} onClick={createSubAccount} disabled={loading}>
                    Create Sub-Account
                  </Button>
                </Box>
              </CardContent>
            </Card>
          </Grid>

          {/* Fund transfer */}
          <Grid item xs={12} md={8}>
            <Card sx={{ height: '100%' }}>
              <CardHeader
                title={
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <TransferIcon color="primary" />
                    <Typography variant="h6">Fund Transfer</Typography>
                  </Box>
                }
                subtitle="Deposit from parent wallet, withdraw back, or move between sub-accounts"
              />
              <CardContent>
                <Grid container spacing={2}>
                  <Grid item xs={12} sm={3}>
                    <FormControl fullWidth size="small">
                      <InputLabel>Action</InputLabel>
                      <Select
                        value={action}
                        onChange={(e) => {
                          setAction(e.target.value);
                          setFromId('');
                          setToId('');
                        }}
                        label="Action"
                      >
                        {ACTIONS.map((a) => (
                          <MenuItem key={a} value={a}>
                            {a}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Grid>
                  <Grid item xs={6} sm={3}>
                    <TextField
                      label="Coin"
                      value={coin}
                      onChange={(e) => setCoin(e.target.value)}
                      size="small"
                      fullWidth
                    />
                  </Grid>
                  <Grid item xs={6} sm={3}>
                    <TextField
                      label="Amount"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      size="small"
                      fullWidth
                      type="number"
                      inputProps={{ min: 0 }}
                    />
                  </Grid>
                  <Grid item xs={12} sm={3}>
                    <Button
                      variant="contained"
                      onClick={() => setPendingAction({ type: 'transfer' })}
                      disabled={loading}
                      fullWidth
                      size="small"
                      sx={{ mt: 1 }}
                    >
                      Transfer
                    </Button>
                  </Grid>
                  {action !== 'WITHDRAWAL' && (
                    <Grid item xs={12} sm={6}>
                      <FormControl fullWidth size="small">
                        <InputLabel>{action === 'DEPOSIT' ? 'Target sub-account' : 'Source sub-account'}</InputLabel>
                        <Select
                          value={action === 'BETWEEN' ? fromId : toId}
                          onChange={(e) => (action === 'BETWEEN' ? setFromId(e.target.value) : setToId(e.target.value))}
                          label={action === 'DEPOSIT' ? 'Target sub-account' : 'Source sub-account'}
                        >
                          {subs.map((s) => (
                            <MenuItem key={s.id} value={s.id} disabled={s.status === 'FROZEN'}>
                              {s.label} ({s.code}) {s.status === 'FROZEN' ? '— frozen' : ''}
                            </MenuItem>
                          ))}
                        </Select>
                      </FormControl>
                    </Grid>
                  )}
                  {action !== 'DEPOSIT' && (
                    <Grid item xs={12} sm={6}>
                      <FormControl fullWidth size="small">
                        <InputLabel>{action === 'WITHDRAWAL' ? 'Source sub-account' : 'Target sub-account'}</InputLabel>
                        <Select
                          value={action === 'BETWEEN' ? toId : fromId}
                          onChange={(e) => (action === 'BETWEEN' ? setToId(e.target.value) : setFromId(e.target.value))}
                          label={action === 'WITHDRAWAL' ? 'Source sub-account' : 'Target sub-account'}
                        >
                          {subs.map((s) => (
                            <MenuItem key={s.id} value={s.id} disabled={s.status === 'FROZEN'}>
                              {s.label} ({s.code}) {s.status === 'FROZEN' ? '— frozen' : ''}
                            </MenuItem>
                          ))}
                        </Select>
                      </FormControl>
                    </Grid>
                  )}
                  <Grid item xs={12}>
                    <TextField
                      label="Note (optional)"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      size="small"
                      fullWidth
                    />
                  </Grid>
                </Grid>
              </CardContent>
            </Card>
          </Grid>
        </Grid>

        {/* Sub-accounts */}
        <Card>
          <CardHeader title="Sub-Accounts" subtitle="Segregated balances with role-based access" />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Code</TableCell>
                    <TableCell>Label</TableCell>
                    <TableCell>Role</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Deposited</TableCell>
                    <TableCell>Withdrawn</TableCell>
                    <TableCell>Transfers</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {subs.map((s) => (
                    <TableRow key={s.id} hover>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>
                          {s.code}
                        </Typography>
                      </TableCell>
                      <TableCell>{s.label}</TableCell>
                      <TableCell>
                        <Chip size="small" color={ROLE_COLORS[s.role] || 'default'} label={s.role} />
                      </TableCell>
                      <TableCell>
                        <Chip size="small" color={SUB_STATUS_COLORS[s.status] || 'default'} label={s.status} />
                      </TableCell>
                      <TableCell>{fmt(s.totalDeposited)}</TableCell>
                      <TableCell>{fmt(s.totalWithdrawn)}</TableCell>
                      <TableCell>{s.transferCount}</TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={s.status === 'FROZEN' ? <UnfreezeIcon /> : <FreezeIcon />}
                          onClick={() =>
                            setPendingAction({
                              type: 'status',
                              sub: s,
                              nextStatus: s.status === 'FROZEN' ? 'ACTIVE' : 'FROZEN'
                            })
                          }
                          disabled={loading}
                        >
                          {s.status === 'FROZEN' ? 'Unfreeze' : 'Freeze'}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {subs.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8} align="center">
                        No sub-accounts yet — create one to start segregating funds.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>

        {/* Transfer ledger */}
        <Card>
          <CardHeader title="Transfer Ledger" subtitle="Last 50 fund movements across the desk" />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Action</TableCell>
                    <TableCell>From</TableCell>
                    <TableCell>To</TableCell>
                    <TableCell>Coin</TableCell>
                    <TableCell>Amount</TableCell>
                    <TableCell>Note</TableCell>
                    <TableCell>When</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {transfers.map((t) => (
                    <TableRow key={t.id} hover>
                      <TableCell>
                        <Chip size="small" color={ACTION_COLORS[t.action] || 'default'} label={t.action} />
                      </TableCell>
                      <TableCell>
                        {t.fromCode}
                        {t.actingAs ? (
                          <Typography variant="caption" color="text.secondary" display="block">
                            acting as {t.actingAs}
                          </Typography>
                        ) : null}
                      </TableCell>
                      <TableCell>{t.toCode}</TableCell>
                      <TableCell>{t.coin}</TableCell>
                      <TableCell>{fmt(t.amount)}</TableCell>
                      <TableCell>{t.note || '—'}</TableCell>
                      <TableCell>
                        <Typography variant="caption" color="text.secondary">
                          {new Date(t.createdAt).toLocaleString()}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  ))}
                  {transfers.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} align="center">
                        No transfers yet
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
        <Dialog
          open={Boolean(pendingAction)}
          onClose={() => !loading && setPendingAction(null)}
          maxWidth="xs"
          fullWidth
        >
          <DialogTitle>{getPendingActionTitle(pendingAction)}</DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary">
              {pendingAction?.type === 'transfer' ? (
                <>
                  You are about to submit a {action.toLowerCase()} of {amount || '0'} {coin}.
                  {action === 'DEPOSIT' && (
                    <> Target: {subs.find((item) => Number(item.id) === Number(toId))?.code || 'not selected'}.</>
                  )}
                  {action === 'WITHDRAWAL' && (
                    <> Source: {subs.find((item) => Number(item.id) === Number(fromId))?.code || 'not selected'}.</>
                  )}
                  {action === 'BETWEEN' && (
                    <>
                      From: {subs.find((item) => Number(item.id) === Number(fromId))?.code || 'not selected'}; to:{' '}
                      {subs.find((item) => Number(item.id) === Number(toId))?.code || 'not selected'}.
                    </>
                  )}{' '}
                  This moves funds between the selected institutional accounts.
                </>
              ) : (
                <>
                  {pendingAction?.nextStatus === 'FROZEN' ? 'Freezing' : 'Unfreezing'}{' '}
                  {pendingAction?.sub?.code || 'this sub-account'} will change its ability to participate in
                  institutional fund movements. Please verify the account before proceeding.
                </>
              )}
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setPendingAction(null)} disabled={loading}>
              Cancel
            </Button>
            <Button
              variant="contained"
              color={pendingAction?.type === 'status' && pendingAction?.nextStatus === 'FROZEN' ? 'warning' : 'primary'}
              disabled={loading}
              onClick={async () => {
                const actionToConfirm = pendingAction;
                setPendingAction(null);
                if (actionToConfirm?.type === 'transfer') await sendTransfer();
                if (actionToConfirm?.type === 'status') {
                  await toggleFreeze({
                    ...actionToConfirm.sub,
                    status: actionToConfirm.nextStatus === 'ACTIVE' ? 'FROZEN' : 'ACTIVE'
                  });
                }
              }}
            >
              {getPendingActionLabel(pendingAction)}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Page>
  );
}
