import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Chip,
  Container,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const allocationStatusColor = (status) => {
  if (status === 'ACTIVE') return 'success';
  if (status === 'REVOKED') return 'error';
  return 'default';
};

const initialForm = {
  strategyId: '',
  allocationAmount: '1000',
  maxExposure: '1500',
  maxDrawdownPct: '10',
  maxCorrelation: '0.5'
};

export default function StrategyAllocations() {
  const [allocations, setAllocations] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const fetchAllocations = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/institutional/allocations');
      setAllocations(res.data.data.allocations || []);
    } catch (err) {
      setError(err.message || 'Unable to load strategy allocations');
    }
  }, []);

  useEffect(() => {
    fetchAllocations();
  }, [fetchAllocations]);

  const createAllocation = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      await axios.post('/api/v1/institutional/allocations', {
        strategyId: form.strategyId,
        allocationAmount: Number(form.allocationAmount),
        maxExposure: Number(form.maxExposure),
        maxDrawdownPct: Number(form.maxDrawdownPct),
        maxCorrelation: Number(form.maxCorrelation)
      });
      setSuccess('Strategy allocation created with server-enforced exposure and risk caps.');
      setForm(initialForm);
      await fetchAllocations();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to create strategy allocation');
    } finally {
      setLoading(false);
    }
  };

  const updateStatus = async (id, status) => {
    setLoading(true);
    setError('');
    try {
      await axios.patch(`/api/v1/institutional/allocations/${id}/status`, { status });
      setSuccess(`Allocation ${status.toLowerCase()}.`);
      await fetchAllocations();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to update allocation');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page
      title="Institutional Strategy Allocations"
      subtitle="Set exposure caps, drawdown limits and revocation controls for strategy allocations"
    >
      <Container maxWidth="lg">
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
        <Alert severity="warning" sx={{ mb: 3 }}>
          Allocation controls are validated and recorded for a future allocator. They are not yet enforced by a live
          strategy execution engine. Verified strategy performance is not linked to legacy fill records, and no funds
          are automatically allocated by this screen.
        </Alert>

        <Card sx={{ mb: 3 }}>
          <CardHeader title="Create Allocation Policy" />
          <CardContent>
            <Box
              component="form"
              onSubmit={createAllocation}
              sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, gap: 1.5 }}
            >
              <TextField
                size="small"
                label="Strategy ID"
                value={form.strategyId}
                onChange={(e) => setForm((v) => ({ ...v, strategyId: e.target.value }))}
              />
              <TextField
                size="small"
                label="Allocation Amount"
                type="number"
                value={form.allocationAmount}
                onChange={(e) => setForm((v) => ({ ...v, allocationAmount: e.target.value }))}
              />
              <TextField
                size="small"
                label="Maximum Exposure"
                type="number"
                value={form.maxExposure}
                onChange={(e) => setForm((v) => ({ ...v, maxExposure: e.target.value }))}
              />
              <TextField
                size="small"
                label="Maximum Drawdown (%)"
                type="number"
                value={form.maxDrawdownPct}
                onChange={(e) => setForm((v) => ({ ...v, maxDrawdownPct: e.target.value }))}
              />
              <TextField
                size="small"
                label="Maximum Correlation (-1 to 1)"
                type="number"
                value={form.maxCorrelation}
                onChange={(e) => setForm((v) => ({ ...v, maxCorrelation: e.target.value }))}
              />
              <Button type="submit" variant="contained" disabled={loading}>
                Create policy
              </Button>
            </Box>
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Your Strategy Allocation Policies" />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Strategy</TableCell>
                    <TableCell>Allocation</TableCell>
                    <TableCell>Exposure Cap</TableCell>
                    <TableCell>Drawdown Cap</TableCell>
                    <TableCell>Correlation Cap</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Controls</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {allocations.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>{item.strategy_id}</TableCell>
                      <TableCell>{item.allocation_amount}</TableCell>
                      <TableCell>{item.max_exposure}</TableCell>
                      <TableCell>{item.max_drawdown_pct}%</TableCell>
                      <TableCell>{item.max_correlation}</TableCell>
                      <TableCell>
                        <Chip size="small" label={item.status} color={allocationStatusColor(item.status)} />
                      </TableCell>
                      <TableCell>
                        {item.status !== 'REVOKED' && (
                          <Box sx={{ display: 'flex', gap: 0.5 }}>
                            <Button
                              size="small"
                              onClick={() => updateStatus(item.id, item.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE')}
                              disabled={loading}
                            >
                              {item.status === 'ACTIVE' ? 'Pause' : 'Resume'}
                            </Button>
                            <Button
                              size="small"
                              color="error"
                              onClick={() => updateStatus(item.id, 'REVOKED')}
                              disabled={loading}
                            >
                              Revoke
                            </Button>
                          </Box>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!allocations.length && (
                    <TableRow>
                      <TableCell colSpan={7}>No allocation policies configured.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      </Container>
    </Page>
  );
}
