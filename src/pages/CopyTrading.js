// Copy Trading 2.0 — follow top-performing traders, allocate capital with
// risk limits, and mirror their trades proportionally.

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
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  MenuItem,
  Typography
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const RISK_COLOR = { aggressive: 'error', moderate: 'warning', conservative: 'success' };
const FOLLOW_STATUS_COLOR = { active: 'success', paused: 'warning', stopped: 'default' };

export default function CopyTrading() {
  const [leaderboard, setLeaderboard] = useState([]);
  const [sortBy, setSortBy] = useState('avgReturnPct');
  const [profile, setProfile] = useState(null);
  const [follows, setFollows] = useState([]);
  const [copiedTrades, setCopiedTrades] = useState([]);
  const [replicated, setReplicated] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  // follow dialog
  const [followOpen, setFollowOpen] = useState(false);
  const [followLeader, setFollowLeader] = useState(null);
  const [alloc, setAlloc] = useState('100');
  const [ddLimit, setDdLimit] = useState('25');
  const [stopTarget, setStopTarget] = useState(null);
  const [replicateConfirmOpen, setReplicateConfirmOpen] = useState(false);

  const isDrawdownInvalid =
    ddLimit !== '' &&
    (!Number.isFinite(Number(ddLimit)) || Number(ddLimit) < 5 || Number(ddLimit) > 80);

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  const fetchLeaderboard = useCallback(async () => {
    try {
      const res = await axios.get(`/api/v1/copy-trading/leaderboard?sortBy=${sortBy}`);
      setLeaderboard(res.data.data?.leaderboard || []);
    } catch {
      setLeaderboard([]);
    }
  }, [sortBy]);

  const fetchFollows = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/copy-trading/follows');
      setFollows(res.data.data?.follows || []);
    } catch {
      setFollows([]);
    }
  }, []);

  const fetchTrades = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/copy-trading/copied-trades');
      setCopiedTrades(res.data.data?.trades || []);
    } catch {
      setCopiedTrades([]);
    }
  }, []);

  const openLeaderProfile = async (id) => {
    try {
      const res = await axios.get(`/api/v1/copy-trading/leaders/${id}`);
      setProfile(res.data.data?.leader || null);
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to load leader profile');
    }
  };

  const openFollowDialog = (leaderId, name) => {
    setFollowLeader({ id: leaderId, name });
    setFollowOpen(true);
  };

  const submitFollow = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await axios.post('/api/v1/copy-trading/follow', {
        leader_id: followLeader.id,
        allocation_usdt: Number(alloc),
        max_drawdown_limit_pct: Number(ddLimit)
      });
      flash(`Now following ${followLeader.name}`);
      setFollowOpen(false);
      fetchFollows();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to follow leader');
    } finally {
      setLoading(false);
    }
  };

  const toggleFollow = async (follow, action) => {
    setLoading(true);
    setError(null);
    try {
      await axios.post(`/api/v1/copy-trading/follows/${follow.id}/${action}`);
      flash(`${action === 'pause' ? 'Paused' : 'Resumed'} ${follow.leader_name}`);
      fetchFollows();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to update follow');
    } finally {
      setLoading(false);
    }
  };

  const stopFollow = async (follow) => {
    setStopTarget(null);
    setLoading(true);
    setError(null);
    try {
      await axios.delete(`/api/v1/copy-trading/follows/${follow.id}`);
      flash(`Stopped following ${follow.leader_name}`);
      fetchFollows();
      fetchTrades();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to stop follow');
    } finally {
      setLoading(false);
    }
  };

  const runReplicate = async () => {
    setReplicateConfirmOpen(false);
    setLoading(true);
    setReplicated(null);
    setError(null);
    try {
      const res = await axios.post('/api/v1/copy-trading/replicate', {});
      setReplicated(res.data.data);
      flash(`Replicated ${res.data.data?.total || 0} trade${(res.data.data?.total || 0) === 1 ? '' : 's'}`);
      fetchFollows();
      fetchTrades();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to replicate trades');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaderboard();
    fetchFollows();
    fetchTrades();
  }, [fetchLeaderboard, fetchFollows, fetchTrades]);

  return (
    <Page title="Copy Trading 2.0" subtitle="Follow top traders and mirror their trades automatically">
      <Box sx={{ mt: 4, mx: 'auto' }}>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        {success && (
          <Alert severity="success" sx={{ mb: 2 }}>
            {success}
          </Alert>
        )}

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Traders Leaderboard"
            subheader="Top performers — click a trader for the full profile"
            action={
              <TextField
                select
                size="small"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                sx={{ width: 160 }}
              >
                <MenuItem value="avgReturnPct">Avg Return</MenuItem>
                <MenuItem value="winRatePct">Win Rate</MenuItem>
                <MenuItem value="sharpeRatio">Sharpe Ratio</MenuItem>
                <MenuItem value="totalPnlUsdt">Total PnL</MenuItem>
                <MenuItem value="followers">Followers</MenuItem>
              </TextField>
            }
          />
          <CardContent>
            {leaderboard.length === 0 ? (
              <Typography color="text.secondary">No traders available.</Typography>
            ) : (
              <TableContainer sx={{ overflowX: 'auto' }}>
                <Table sx={{ minWidth: 920 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>#</TableCell>
                      <TableCell>Trader</TableCell>
                      <TableCell>Strategy</TableCell>
                      <TableCell>Risk</TableCell>
                      <TableCell>Avg Return</TableCell>
                      <TableCell>Max DD</TableCell>
                      <TableCell>Win Rate</TableCell>
                      <TableCell>Sharpe</TableCell>
                      <TableCell>Followers</TableCell>
                      <TableCell>Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {leaderboard.map((l, i) => (
                      <TableRow key={l.id} hover sx={{ cursor: 'pointer' }} onClick={() => openLeaderProfile(l.id)}>
                        <TableCell>{i + 1}</TableCell>
                        <TableCell>
                          <Typography variant="body2" fontWeight={700}>
                            {l.name}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {l.handle}
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ maxWidth: 260 }}>
                          <Typography variant="body2">{l.strategy}</Typography>
                        </TableCell>
                        <TableCell>
                          <Chip size="small" label={l.riskLevel} color={RISK_COLOR[l.riskLevel] || 'default'} />
                        </TableCell>
                        <TableCell>{l.avgReturnPct}%</TableCell>
                        <TableCell>{l.maxDrawdownPct}%</TableCell>
                        <TableCell>{l.winRatePct}%</TableCell>
                        <TableCell>{l.sharpeRatio}</TableCell>
                        <TableCell>{l.followers.toLocaleString()}</TableCell>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Button size="small" variant="contained" onClick={() => openFollowDialog(l.id, l.name)}>
                            Follow
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        {profile && (
          <Card sx={{ mb: 3 }}>
            <CardHeader
              title={`${profile.name} (${profile.handle})`}
              subheader={profile.strategy}
              action={
                <Box sx={{ display: 'flex', gap: 1 }}>
                  <Button size="small" variant="contained" onClick={() => openFollowDialog(profile.id, profile.name)}>
                    Follow
                  </Button>
                  <Button size="small" variant="text" onClick={() => setProfile(null)}>
                    Close
                  </Button>
                </Box>
              }
            />
            <CardContent>
              <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', mb: 2 }}>
                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Total PnL
                  </Typography>
                  <Typography variant="subtitle1">{profile.totalPnlUsdt.toLocaleString()} USDT</Typography>
                </Box>
                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Risk
                  </Typography>
                  <Chip size="small" label={profile.riskLevel} color={RISK_COLOR[profile.riskLevel] || 'default'} />
                </Box>
                <Box>
                  <Typography variant="body2" color="text.secondary">
                    Followers
                  </Typography>
                  <Typography variant="subtitle1">{profile.followers.toLocaleString()}</Typography>
                </Box>
              </Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                Recent Trades
              </Typography>
              <TableContainer sx={{ mb: 2, overflowX: 'auto' }}>
                <Table size="small" sx={{ minWidth: 560 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Ref</TableCell>
                      <TableCell>Symbol</TableCell>
                      <TableCell>Side</TableCell>
                      <TableCell>Price</TableCell>
                      <TableCell>Quantity</TableCell>
                      <TableCell>PnL</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {profile.recentTrades.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell>{t.id}</TableCell>
                        <TableCell>{t.symbol}</TableCell>
                        <TableCell>
                          <Chip size="small" label={t.side} color={t.side === 'BUY' ? 'success' : 'error'} />
                        </TableCell>
                        <TableCell>{t.price.toLocaleString()}</TableCell>
                        <TableCell>{t.quantity}</TableCell>
                        <TableCell>{t.pnlPct}%</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                Monthly Returns
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                {profile.monthlyReturns.map((r, i) => (
                  <Chip
                    key={i}
                    size="small"
                    label={`${r > 0 ? '+' : ''}${r}%`}
                    color={r >= 0 ? 'success' : 'error'}
                    variant="outlined"
                  />
                ))}
              </Box>
            </CardContent>
          </Card>
        )}

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="My Follows"
            subheader="Your active copy allocations and risk limits"
            action={
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button
                  size="small"
                  variant="contained"
                  onClick={() => setReplicateConfirmOpen(true)}
                  disabled={loading || !follows.some((f) => f.status === 'active')}
                >
                  Replicate Now
                </Button>
                <Button size="small" variant="text" onClick={fetchFollows}>
                  Refresh
                </Button>
              </Box>
            }
          />
          <CardContent>
            {follows.length === 0 ? (
              <Typography color="text.secondary">
                Not following anyone yet. Pick a trader from the leaderboard above.
              </Typography>
            ) : (
              <TableContainer sx={{ overflowX: 'auto' }}>
                <Table sx={{ minWidth: 720 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Leader</TableCell>
                      <TableCell>Allocation</TableCell>
                      <TableCell>Max DD Limit</TableCell>
                      <TableCell>Realized PnL</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {follows.map((f) => (
                      <TableRow key={f.id}>
                        <TableCell>
                          <Typography variant="body2" fontWeight={700}>
                            {f.leader_name}
                          </Typography>
                          {f.leader?.handle && (
                            <Typography variant="caption" color="text.secondary">
                              {f.leader.handle}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>{Number(f.allocation_usdt).toLocaleString()} USDT</TableCell>
                        <TableCell>{Number(f.max_drawdown_limit_pct)}%</TableCell>
                        <TableCell>{Number(f.realized_pnl_usdt).toLocaleString()} USDT</TableCell>
                        <TableCell>
                          <Chip size="small" label={f.status} color={FOLLOW_STATUS_COLOR[f.status] || 'default'} />
                        </TableCell>
                        <TableCell>
                          <Box sx={{ display: 'flex', gap: 0.5 }}>
                            {f.status === 'active' && (
                              <Button size="small" variant="outlined" onClick={() => toggleFollow(f, 'pause')}>
                                Pause
                              </Button>
                            )}
                            {f.status === 'paused' && (
                              <Button size="small" variant="outlined" onClick={() => toggleFollow(f, 'resume')}>
                                Resume
                              </Button>
                            )}
                            {(f.status === 'active' || f.status === 'paused') && (
                              <Button size="small" color="error" onClick={() => setStopTarget(f)}>
                                Stop
                              </Button>
                            )}
                          </Box>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        {replicated && replicated.replicated?.length > 0 && (
          <Card sx={{ mb: 3 }}>
            <CardHeader title="Last Replication Run" subheader={`${replicated.total} copied trades`} />
            <CardContent>
              <TableContainer sx={{ overflowX: 'auto' }}>
                <Table size="small" sx={{ minWidth: 620 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Leader</TableCell>
                      <TableCell>Signal</TableCell>
                      <TableCell>Copied Qty</TableCell>
                      <TableCell>Ratio</TableCell>
                      <TableCell>Auto-Paused</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {replicated.replicated.map((r) => (
                      <TableRow key={r.followId}>
                        <TableCell>{r.leaderName}</TableCell>
                        <TableCell>
                          {r.leaderTrade.side} {r.leaderTrade.quantity} {r.leaderTrade.symbol} @ {r.leaderTrade.price}
                        </TableCell>
                        <TableCell>{Number(r.copiedTrade.copied_quantity)}</TableCell>
                        <TableCell>{Number(r.allocationRatio)}</TableCell>
                        <TableCell>{r.autoPaused ? <Chip size="small" label="yes" color="warning" /> : 'no'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader title="Copied Trades" subheader="Your replicated trades across all follows" />
          <CardContent>
            {copiedTrades.length === 0 ? (
              <Typography color="text.secondary">
                No copied trades yet. Use Replicate Now on a follow to mirror its signals.
              </Typography>
            ) : (
              <TableContainer sx={{ overflowX: 'auto' }}>
                <Table size="small" sx={{ minWidth: 980 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>Time</TableCell>
                      <TableCell>Leader</TableCell>
                      <TableCell>Symbol</TableCell>
                      <TableCell>Side</TableCell>
                      <TableCell>Leader Price</TableCell>
                      <TableCell>Copied Price</TableCell>
                      <TableCell>Leader Qty</TableCell>
                      <TableCell>Copied Qty</TableCell>
                      <TableCell>PnL</TableCell>
                      <TableCell>Status</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {copiedTrades.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell>{new Date(t.created_at).toLocaleString()}</TableCell>
                        <TableCell>{t.leader_name}</TableCell>
                        <TableCell>{t.symbol}</TableCell>
                        <TableCell>
                          <Chip size="small" label={t.side} color={t.side === 'BUY' ? 'success' : 'error'} />
                        </TableCell>
                        <TableCell>{Number(t.leader_price).toLocaleString()}</TableCell>
                        <TableCell>{Number(t.copied_price).toLocaleString()}</TableCell>
                        <TableCell>{t.leader_quantity}</TableCell>
                        <TableCell>{t.copied_quantity}</TableCell>
                        <TableCell>{Number(t.pnl_usdt).toLocaleString()} USDT</TableCell>
                        <TableCell>
                          <Chip size="small" label={t.status} color={t.status === 'open' ? 'primary' : 'default'} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        <Dialog open={followOpen} onClose={() => setFollowOpen(false)}>
          <DialogTitle>Follow {followLeader?.name}</DialogTitle>
          <DialogContent>
            <Box
              component="form"
              id="follow-form"
              onSubmit={submitFollow}
              sx={{ mt: 1, minWidth: 320, display: 'flex', flexDirection: 'column', gap: 2 }}
            >
              <TextField
                label="Allocation (USDT)"
                type="number"
                value={alloc}
                onChange={(e) => setAlloc(e.target.value)}
                inputProps={{ min: 10, step: 'any' }}
                error={alloc !== '' && (!Number.isFinite(Number(alloc)) || Number(alloc) < 10)}
                helperText="Minimum 10 USDT"
              />
              <TextField
                label="Max Drawdown Limit (%)"
                type="number"
                value={ddLimit}
                onChange={(e) => setDdLimit(e.target.value)}
                inputProps={{ min: 5, max: 80, step: 'any' }}
                error={isDrawdownInvalid}
                helperText="5–80%. Auto-pauses when realized losses hit this limit."
              />
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setFollowOpen(false)}>Cancel</Button>
            <Button
              type="submit"
              form="follow-form"
              variant="contained"
              disabled={
                loading ||
                Number(alloc) < 10 ||
                !Number.isFinite(Number(alloc)) ||
                Number(ddLimit) < 5 ||
                Number(ddLimit) > 80 ||
                !Number.isFinite(Number(ddLimit))
              }
            >
              Start Following
            </Button>
          </DialogActions>
        </Dialog>
        <Dialog open={Boolean(stopTarget)} onClose={() => setStopTarget(null)}>
          <DialogTitle>Stop copy trading?</DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary">
              Stopping {stopTarget?.leader_name} closes your currently open copied trades and changes this follow to
              stopped. This action cannot be resumed.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setStopTarget(null)}>Keep following</Button>
            <Button color="error" variant="contained" onClick={() => stopFollow(stopTarget)} disabled={loading}>
              Stop following
            </Button>
          </DialogActions>
        </Dialog>
        <Dialog open={replicateConfirmOpen} onClose={() => setReplicateConfirmOpen(false)}>
          <DialogTitle>Run copy-trade replication?</DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary">
              This requests the backend to generate and record copied trades for all your active follows. It will update
              realized PnL and may automatically pause a follow if its configured drawdown threshold is reached.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setReplicateConfirmOpen(false)}>Cancel</Button>
            <Button variant="contained" onClick={runReplicate} disabled={loading}>
              Confirm replication
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Page>
  );
}
