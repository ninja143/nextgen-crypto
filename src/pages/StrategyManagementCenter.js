/* eslint-disable prettier/prettier */
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Grid,
  Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, TextField, Typography
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import Page from '../components/Page';
import axios from '../utils/axios';

const initialForm = {
  strategyId: '',
  allocationAmount: '1000',
  maxExposure: '1500',
  maxDrawdownPct: '10',
  maxCorrelation: '0.5'
};

const statusColor = (status) => {
  if (status === 'ACTIVE') return 'success';
  if (status === 'PAUSED') return 'warning';
  if (status === 'REVOKED') return 'error';
  return 'default';
};

const money = (value) => {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '—';
};

export default function StrategyManagementCenter() {
  const [allocations, setAllocations] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAllocations = useCallback(async (background = false) => {
    if (!background) setLoading(true);
    setError('');
    try {
      const response = await axios.get('/api/v1/institutional/allocations');
      setAllocations(response.data?.data?.allocations || []);
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Unable to load strategy allocation policies.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAllocations();
  }, [loadAllocations]);

  const createPolicy = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await axios.post('/api/v1/institutional/allocations', {
        strategyId: form.strategyId.trim(),
        allocationAmount: Number(form.allocationAmount),
        maxExposure: Number(form.maxExposure),
        maxDrawdownPct: Number(form.maxDrawdownPct),
        maxCorrelation: Number(form.maxCorrelation)
      });
      setForm(initialForm);
      setNotice('Allocation policy created and recorded.');
      await loadAllocations(true);
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Unable to create allocation policy.');
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (item, status) => {
    setUpdatingId(item.id);
    setError('');
    setNotice('');
    try {
      await axios.patch(`/api/v1/institutional/allocations/${item.id}/status`, { status });
      setNotice(`Policy ${item.strategy_id} updated to ${status.toLowerCase()}.`);
      await loadAllocations(true);
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Unable to update policy status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const activeCount = allocations.filter((item) => item.status === 'ACTIVE').length;
  const pausedCount = allocations.filter((item) => item.status === 'PAUSED').length;
  const revokedCount = allocations.filter((item) => item.status === 'REVOKED').length;
  const statusActionLabel = (item) => {
    if (updatingId === item.id) return 'Updating…';
    return item.status === 'ACTIVE' ? 'Pause' : 'Resume';
  };

  return (
    <Page title="Strategy Management Center" subtitle="Allocation policies, exposure limits and lifecycle controls">
      <Stack spacing={3} sx={{ mt: 3 }}>
        <Alert severity="warning">
          These endpoints create and manage allocation policy records only. The backend explicitly states that the limits are not yet enforced by a live strategy execution engine; this screen does not move funds or start strategy execution.
        </Alert>
        {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
        {notice && <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert>}

        <Grid container spacing={2}>
          {[
            { label: 'Total policies', value: allocations.length },
            { label: 'Active', value: activeCount },
            { label: 'Paused', value: pausedCount },
            { label: 'Revoked', value: revokedCount }
          ].map((metric) => (
            <Grid item xs={6} md={3} key={metric.label}>
              <Card sx={{ height: '100%' }}>
                <CardContent>
                  <Typography variant="body2" color="text.secondary">{metric.label}</Typography>
                  <Typography variant="h3" sx={{ mt: 1 }}>{loading ? '—' : metric.value}</Typography>
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>

        <Card>
          <CardContent>
            <Typography variant="h6" sx={{ mb: 0.5 }}>Create allocation policy</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Configure policy limits for an existing strategy identifier.
            </Typography>
            <Box component="form" onSubmit={createPolicy}>
              <Grid container spacing={2}>
                <Grid item xs={12} sm={6} md={4}>
                  <TextField fullWidth required size="small" label="Strategy ID" value={form.strategyId} onChange={(event) => setForm((current) => ({ ...current, strategyId: event.target.value }))} inputProps={{ maxLength: 100 }} />
                </Grid>
                <Grid item xs={12} sm={6} md={4}>
                  <TextField fullWidth required size="small" label="Allocation amount" type="number" value={form.allocationAmount} onChange={(event) => setForm((current) => ({ ...current, allocationAmount: event.target.value }))} inputProps={{ min: 0, step: 'any' }} />
                </Grid>
                <Grid item xs={12} sm={6} md={4}>
                  <TextField fullWidth required size="small" label="Maximum exposure" type="number" value={form.maxExposure} onChange={(event) => setForm((current) => ({ ...current, maxExposure: event.target.value }))} inputProps={{ min: 0, step: 'any' }} />
                </Grid>
                <Grid item xs={12} sm={6} md={4}>
                  <TextField fullWidth required size="small" label="Maximum drawdown (%)" type="number" value={form.maxDrawdownPct} onChange={(event) => setForm((current) => ({ ...current, maxDrawdownPct: event.target.value }))} inputProps={{ min: 0, max: 100, step: 'any' }} />
                </Grid>
                <Grid item xs={12} sm={6} md={4}>
                  <TextField fullWidth required size="small" label="Maximum correlation" type="number" value={form.maxCorrelation} onChange={(event) => setForm((current) => ({ ...current, maxCorrelation: event.target.value }))} inputProps={{ min: -1, max: 1, step: '0.1' }} />
                </Grid>
                <Grid item xs={12} sm={6} md={4}>
                  <Button fullWidth type="submit" variant="contained" disabled={saving || !form.strategyId.trim() || Number(form.allocationAmount) <= 0 || Number(form.maxExposure) <= 0 || Number(form.allocationAmount) > Number(form.maxExposure) || Number(form.maxDrawdownPct) < 0 || Number(form.maxDrawdownPct) > 100 || Number(form.maxCorrelation) < -1 || Number(form.maxCorrelation) > 1} sx={{ height: 40 }}>
                    {saving ? 'Saving…' : 'Create policy'}
                  </Button>
                </Grid>
              </Grid>
            </Box>
          </CardContent>
        </Card>

        <Card>
          <CardContent>
            <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} justifyContent="space-between" spacing={1} sx={{ mb: 2 }}>
              <Box>
                <Typography variant="h6">Allocation policies</Typography>
                <Typography variant="body2" color="text.secondary">Policies belonging to the authenticated account</Typography>
              </Box>
              <Button startIcon={<RefreshIcon />} onClick={() => loadAllocations(true)} disabled={loading || saving || updatingId !== null}>Refresh</Button>
            </Stack>
            {loading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 5 }}><CircularProgress size={28} /></Box>
            ) : (
              <TableContainer>
                <Table size="small" aria-label="Strategy allocation policies">
                  <TableHead>
                    <TableRow>
                      <TableCell>Strategy</TableCell>
                      <TableCell align="right">Allocation</TableCell>
                      <TableCell align="right">Exposure cap</TableCell>
                      <TableCell align="right">Drawdown cap</TableCell>
                      <TableCell align="right">Correlation cap</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {allocations.map((item) => (
                      <TableRow hover key={item.id}>
                        <TableCell sx={{ fontWeight: 600 }}>{item.strategy_id}</TableCell>
                        <TableCell align="right">{money(item.allocation_amount)}</TableCell>
                        <TableCell align="right">{money(item.max_exposure)}</TableCell>
                        <TableCell align="right">{item.max_drawdown_pct}%</TableCell>
                        <TableCell align="right">{item.max_correlation}</TableCell>
                        <TableCell><Chip size="small" color={statusColor(item.status)} label={item.status} /></TableCell>
                        <TableCell>
                          {item.status !== 'REVOKED' && (
                            <Stack direction="row" spacing={0.5}>
                              <Button size="small" disabled={updatingId !== null} onClick={() => changeStatus(item, item.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE')}>
                                {statusActionLabel(item)}
                              </Button>
                              <Button size="small" color="error" disabled={updatingId !== null} onClick={() => changeStatus(item, 'REVOKED')}>Revoke</Button>
                            </Stack>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                    {!allocations.length && <TableRow><TableCell colSpan={7} align="center">No allocation policies found.</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>
      </Stack>
    </Page>
  );
}
