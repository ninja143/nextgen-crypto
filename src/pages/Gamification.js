// Gamified Trading Competitions & Badges (#21) — volume tournaments, live
// leaderboards, achievement badges and reward point incentives.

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
  Tooltip,
  Typography
} from '@mui/material';
import { Star as StarIcon, EmojiEvents as TrophyIcon, Refresh as RefreshIcon } from '@mui/icons-material';
import axios from '../utils/axios';
import Page from '../components/Page';

const statusColor = { OPEN: 'info', SETTLED: 'default' };

export default function Gamification() {
  const [competitions, setCompetitions] = useState([]);
  const [badges, setBadges] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [boardComp, setBoardComp] = useState(null);
  const [board, setBoard] = useState([]);

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  const fetchCompetitions = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/gamification/competitions');
      setCompetitions(res.data.data?.competitions || []);
    } catch {
      setCompetitions([]);
    }
  }, []);

  const fetchBadges = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/gamification/badges');
      setBadges(res.data.data?.badges || []);
    } catch {
      setBadges([]);
    }
  }, []);

  useEffect(() => {
    fetchCompetitions();
    fetchBadges();
  }, [fetchCompetitions, fetchBadges]);

  const refresh = useCallback(async () => {
    await Promise.all([fetchCompetitions(), fetchBadges()]);
  }, [fetchCompetitions, fetchBadges]);

  const joinCompetition = async (id) => {
    setLoading(true);
    try {
      await axios.post(`/api/v1/gamification/competitions/${id}/join`);
      flash('Entered the competition');
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to join competition');
    } finally {
      setLoading(false);
    }
  };

  const openLeaderboard = async (comp) => {
    setLoading(true);
    setBoardComp(comp);
    try {
      const res = await axios.get(`/api/v1/gamification/competitions/${comp.id}/leaderboard`);
      setBoard(res.data.data?.leaderboard || []);
    } catch {
      setBoard([]);
    } finally {
      setLoading(false);
    }
  };

  const evaluateBadges = async () => {
    setLoading(true);
    try {
      const res = await axios.post('/api/v1/gamification/badges/evaluate');
      const newly = res.data.data?.newlyEarned || [];
      flash(newly.length ? `Badges earned: ${newly.join(', ')}` : 'No new badges unlocked yet');
      await fetchBadges();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to evaluate badges');
    } finally {
      setLoading(false);
    }
  };

  const fmt = (n) => Number(n || 0).toLocaleString('en-US');

  return (
    <Page title="Gamification" subtitle="Volume tournaments, achievement badges and reward points">
      <Box sx={{ display: 'grid', gap: 3 }}>
        {error && <Alert severity="error">{error}</Alert>}
        {success && <Alert severity="success">{success}</Alert>}

        {/* Competitions */}
        <Card>
          <CardHeader
            title="Volume Tournaments"
            subtitle="Enter competitions and climb the live leaderboard"
            action={
              <Button
                size="small"
                startIcon={<RefreshIcon />}
                onClick={() => {
                  fetchCompetitions();
                  fetchBadges();
                }}
              >
                Refresh
              </Button>
            }
          />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Tournament</TableCell>
                    <TableCell>Target (USDT)</TableCell>
                    <TableCell>Prize Pool</TableCell>
                    <TableCell>Ends</TableCell>
                    <TableCell>My Volume</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {competitions.map((c) => (
                    <TableRow key={c.id} hover>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>
                          {c.name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {c.joined ? `Joined — ${c.entryPoints} pts` : 'Not entered'}
                        </Typography>
                      </TableCell>
                      <TableCell>{fmt(c.volumeTargetUsdt)}</TableCell>
                      <TableCell>{fmt(c.prizePoolUsdt)} USDT</TableCell>
                      <TableCell>{new Date(c.endAt).toLocaleDateString()}</TableCell>
                      <TableCell>{fmt(c.myVolumeUsdt)}</TableCell>
                      <TableCell>
                        <Chip size="small" color={statusColor[c.status] || 'default'} label={c.status} />
                      </TableCell>
                      <TableCell align="right">
                        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                          {c.status === 'OPEN' && !c.joined && (
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => joinCompetition(c.id)}
                              disabled={loading}
                            >
                              Join
                            </Button>
                          )}
                          <Button
                            size="small"
                            startIcon={<TrophyIcon />}
                            onClick={() => openLeaderboard(c)}
                            disabled={loading}
                          >
                            Leaderboard
                          </Button>
                        </Box>
                      </TableCell>
                    </TableRow>
                  ))}
                  {competitions.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} align="center">
                        No competitions available
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>

        {/* Badges */}
        <Card>
          <CardHeader
            title="Achievement Badges"
            subtitle="Earned through trading activity, volume milestones and tournament wins"
            action={
              <Button size="small" startIcon={<StarIcon />} onClick={evaluateBadges} disabled={loading}>
                Evaluate Badges
              </Button>
            }
          />
          <CardContent>
            {badges.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                No badges yet — keep trading to unlock achievements.
              </Typography>
            ) : (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
                {badges.map((b) => (
                  <Tooltip key={b.key} title={`${b.description} · ${new Date(b.earnedAt).toLocaleDateString()}`}>
                    <Chip
                      icon={<StarIcon fontSize="small" />}
                      label={b.label}
                      color="warning"
                      variant="outlined"
                      sx={{ minHeight: 44, px: 1.5 }}
                    />
                  </Tooltip>
                ))}
              </Box>
            )}
          </CardContent>
        </Card>

        {/* Leaderboard dialog-ish section */}
        {boardComp && (
          <Card>
            <CardHeader
              title={`Leaderboard — ${boardComp.name}`}
              subtitle={`${fmt(boardComp.prizePoolUsdt)} USDT prize pool · ends ${new Date(
                boardComp.endAt
              ).toLocaleDateString()}`}
            />
            <CardContent>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell width={60}>#</TableCell>
                      <TableCell>Trader</TableCell>
                      <TableCell>Volume (USDT)</TableCell>
                      <TableCell>Fills</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {board.map((r) => (
                      <TableRow key={r.userId} hover>
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                            {r.rank <= 3 && (
                              <TrophyIcon fontSize="small" color={r.rank === 1 ? 'warning' : 'primary'} />
                            )}
                            {r.rank}
                          </Box>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" fontWeight={600}>
                            {r.name || 'Anonymous'}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {r.email}
                          </Typography>
                        </TableCell>
                        <TableCell>{fmt(r.volumeUsdt)}</TableCell>
                        <TableCell>{r.fills}</TableCell>
                      </TableRow>
                    ))}
                    {board.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} align="center">
                          No qualifying fills in this window yet
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>
        )}
      </Box>
    </Page>
  );
}
