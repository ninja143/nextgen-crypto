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
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const initialFilters = { symbol: '', status: '', from: '', to: '' };
const initialScenario = {
  symbol: 'BTCUSDT',
  side: 'LONG',
  entryPrice: '50000',
  quantity: '0.1',
  leverage: '10',
  maintenanceMarginRate: '0.005'
};

const orderStatusColor = (status) => {
  if (status === 'FULLY_FILLED') return 'success';
  if (status === 'REJECTED') return 'error';
  return 'default';
};

const number = (value, digits = 4) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toLocaleString(undefined, { maximumFractionDigits: digits }) : '—';
};

export default function ExecutionTransparency() {
  const [filters, setFilters] = useState(initialFilters);
  const [page, setPage] = useState(1);
  const [executions, setExecutions] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [margin, setMargin] = useState(null);
  const [marginHistory, setMarginHistory] = useState([]);
  const [scenario, setScenario] = useState(initialScenario);
  const [scenarioResult, setScenarioResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const fetchExecutions = useCallback(
    async (requestedPage = 1) => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({
          page: String(requestedPage),
          limit: '25'
        });
        Object.entries(filters).forEach(([key, value]) => {
          if (value) params.set(key, value);
        });
        const res = await axios.get(`/api/v1/transparency/executions?${params.toString()}`);
        setExecutions(res.data.data.executions || []);
        setPagination(res.data.data.pagination || { page: requestedPage, totalPages: 1, total: 0 });
        setPage(requestedPage);
      } catch (err) {
        setError(err.message || 'Unable to load execution history');
      } finally {
        setLoading(false);
      }
    },
    [filters]
  );

  const fetchMargin = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/transparency/margin-health');
      setMargin(res.data.data);
    } catch {
      setMargin(null);
    }
  }, []);

  const fetchMarginHistory = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/transparency/margin-health/history');
      setMarginHistory(res.data.data.history || []);
    } catch {
      setMarginHistory([]);
    }
  }, []);

  // Initial load only; filter changes are applied explicitly from the form.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    fetchExecutions(1);
  }, [fetchExecutions]);

  useEffect(() => {
    fetchMargin();
    fetchMarginHistory();
  }, [fetchMargin, fetchMarginHistory]);

  const exportCsv = async () => {
    try {
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([key, value]) => {
        if (value) params.set(key, value);
      });
      const res = await axios.get(`/api/v1/transparency/executions/export?${params.toString()}`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'execution-history.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || 'Unable to export execution history');
    }
  };

  const saveMarginSnapshot = async () => {
    setLoading(true);
    setError('');
    try {
      await axios.post('/api/v1/transparency/margin-health/snapshots');
      await Promise.all([fetchMargin(), fetchMarginHistory()]);
    } catch (err) {
      setError(err.message || 'Unable to save margin snapshot');
    } finally {
      setLoading(false);
    }
  };

  const runScenario = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setScenarioResult(null);
    try {
      const res = await axios.post('/api/v1/transparency/liquidation-simulator', scenario);
      setScenarioResult(res.data.data);
    } catch (err) {
      setError(err.message || 'Unable to calculate liquidation scenario');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page
      title="Execution Transparency"
      subtitle="Inspect order history and model risk scenarios with explicit valuation limits"
    >
      <Container maxWidth="xl">
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Execution History"
            subheader="User-scoped orders, fills and available routing decision evidence"
            action={
              <Button variant="outlined" onClick={exportCsv}>
                Export CSV
              </Button>
            }
          />
          <CardContent>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 1.5, mb: 2 }}>
              <TextField
                size="small"
                label="Symbol"
                value={filters.symbol}
                onChange={(e) => setFilters((v) => ({ ...v, symbol: e.target.value }))}
              />
              <TextField
                size="small"
                select
                label="Status"
                value={filters.status}
                onChange={(e) => setFilters((v) => ({ ...v, status: e.target.value }))}
              >
                <MenuItem value="">All statuses</MenuItem>
                {['PENDING', 'NEW', 'PARTIALLY_FILLED', 'FULLY_FILLED', 'CANCELLED', 'REJECTED', 'EXPIRED'].map(
                  (value) => (
                    <MenuItem key={value} value={value}>
                      {value}
                    </MenuItem>
                  )
                )}
              </TextField>
              <TextField
                size="small"
                type="date"
                label="From"
                InputLabelProps={{ shrink: true }}
                value={filters.from}
                onChange={(e) => setFilters((v) => ({ ...v, from: e.target.value }))}
              />
              <TextField
                size="small"
                type="date"
                label="To"
                InputLabelProps={{ shrink: true }}
                value={filters.to}
                onChange={(e) => setFilters((v) => ({ ...v, to: e.target.value }))}
              />
              <Button variant="contained" onClick={() => fetchExecutions(1)} disabled={loading}>
                Apply filters
              </Button>
            </Box>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Order</TableCell>
                    <TableCell>Market</TableCell>
                    <TableCell>Side / Type</TableCell>
                    <TableCell>Quantity</TableCell>
                    <TableCell>Filled</TableCell>
                    <TableCell>Average Price</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Fills</TableCell>
                    <TableCell>Routing Evidence</TableCell>
                    <TableCell>Created</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {executions.map((order) => (
                    <TableRow key={order.id}>
                      <TableCell>#{order.id}</TableCell>
                      <TableCell>{order.symbol}</TableCell>
                      <TableCell>
                        {order.side} / {order.order_type}
                      </TableCell>
                      <TableCell>{number(order.original_quantity, 8)}</TableCell>
                      <TableCell>{number(order.filled_quantity, 8)}</TableCell>
                      <TableCell>{number(order.average_price, 8)}</TableCell>
                      <TableCell>
                        <Chip size="small" label={order.status} color={orderStatusColor(order.status)} />
                      </TableCell>
                      <TableCell>{(order.fills || []).length}</TableCell>
                      <TableCell>
                        {order.routing_decision
                          ? order.routing_decision.selected_venue ||
                            order.routing_decision.selectedVenue ||
                            'Decision recorded'
                          : 'Not recorded for this order'}
                      </TableCell>
                      <TableCell>{order.created_at ? new Date(order.created_at).toLocaleString() : '—'}</TableCell>
                    </TableRow>
                  ))}
                  {!executions.length && (
                    <TableRow>
                      <TableCell colSpan={10} align="center">
                        No execution records match these filters.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 2 }}>
              <Typography variant="caption" color="text.secondary">
                {pagination.total || 0} records
              </Typography>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button size="small" disabled={page <= 1 || loading} onClick={() => fetchExecutions(page - 1)}>
                  Previous
                </Button>
                <Typography variant="body2" sx={{ alignSelf: 'center' }}>
                  Page {page} of {pagination.totalPages || 1}
                </Typography>
                <Button
                  size="small"
                  disabled={page >= (pagination.totalPages || 1) || loading}
                  onClick={() => fetchExecutions(page + 1)}
                >
                  Next
                </Button>
              </Box>
            </Box>
          </CardContent>
        </Card>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 3 }}>
          <Card>
            <CardHeader title="Stored Margin Health" subheader="Historical application state; not marked-to-market" />
            <CardContent>
              {margin?.available ? (
                <>
                  <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
                    <Chip label="UNVALUED" color="warning" />
                    <Chip label={`Max leverage: ${margin.account.max_leverage}x`} />
                    <Chip label={`Positions: ${margin.positions?.length || 0}`} />
                  </Box>
                  <Typography variant="body2" color="text.secondary">
                    Stored margin level: {margin.account.margin_level}
                  </Typography>
                  <Typography variant="subtitle2" sx={{ mt: 2 }}>
                    Collateral balances
                  </Typography>
                  <Typography variant="body2" fontFamily="monospace" sx={{ whiteSpace: 'pre-wrap' }}>
                    {JSON.stringify(margin.account.collateral_balances || {}, null, 2)}
                  </Typography>
                  <Button sx={{ mt: 2 }} variant="contained" onClick={saveMarginSnapshot} disabled={loading}>
                    Save history snapshot
                  </Button>
                </>
              ) : (
                <Typography color="text.secondary">No margin account is configured for this user.</Typography>
              )}
              <Typography variant="subtitle2" sx={{ mt: 3, mb: 1 }}>
                Recent snapshots
              </Typography>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Date</TableCell>
                      <TableCell>Margin Level</TableCell>
                      <TableCell>Valuation</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {marginHistory.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>{new Date(item.created_at).toLocaleString()}</TableCell>
                        <TableCell>{item.margin_level ?? '—'}</TableCell>
                        <TableCell>
                          <Chip size="small" label={item.valuation_status} color="warning" />
                        </TableCell>
                      </TableRow>
                    ))}
                    {!marginHistory.length && (
                      <TableRow>
                        <TableCell colSpan={3}>No snapshots saved yet.</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              title="Liquidation Scenario Simulator"
              subheader="A simplified estimate; it does not access or change a live position"
            />
            <CardContent>
              <Box
                component="form"
                onSubmit={runScenario}
                sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1.5 }}
              >
                <TextField
                  size="small"
                  label="Symbol"
                  value={scenario.symbol}
                  onChange={(e) => setScenario((v) => ({ ...v, symbol: e.target.value }))}
                />
                <TextField
                  size="small"
                  select
                  label="Position"
                  value={scenario.side}
                  onChange={(e) => setScenario((v) => ({ ...v, side: e.target.value }))}
                >
                  <MenuItem value="LONG">LONG</MenuItem>
                  <MenuItem value="SHORT">SHORT</MenuItem>
                </TextField>
                <TextField
                  size="small"
                  label="Entry Price"
                  type="number"
                  value={scenario.entryPrice}
                  onChange={(e) => setScenario((v) => ({ ...v, entryPrice: e.target.value }))}
                />
                <TextField
                  size="small"
                  label="Quantity"
                  type="number"
                  value={scenario.quantity}
                  onChange={(e) => setScenario((v) => ({ ...v, quantity: e.target.value }))}
                />
                <TextField
                  size="small"
                  label="Leverage"
                  type="number"
                  value={scenario.leverage}
                  onChange={(e) => setScenario((v) => ({ ...v, leverage: e.target.value }))}
                />
                <TextField
                  size="small"
                  label="Maintenance Margin Rate"
                  type="number"
                  inputProps={{ step: '0.001', min: '0.001', max: '0.99' }}
                  value={scenario.maintenanceMarginRate}
                  onChange={(e) => setScenario((v) => ({ ...v, maintenanceMarginRate: e.target.value }))}
                />
                <Button type="submit" variant="contained" disabled={loading} sx={{ gridColumn: '1 / -1' }}>
                  Calculate scenario
                </Button>
              </Box>
              {scenarioResult && (
                <Box sx={{ mt: 2 }}>
                  <Alert severity="warning" sx={{ mb: 1 }}>
                    Scenario estimate only. Actual exchange liquidation rules may differ.
                  </Alert>
                  <Typography variant="body2">
                    Estimated liquidation price: <strong>{number(scenarioResult.estimatedLiquidationPrice, 8)}</strong>
                  </Typography>
                  <Typography variant="body2">
                    Distance from entry: {number(scenarioResult.distanceToLiquidationPercent, 4)}%
                  </Typography>
                  <Typography variant="body2">
                    Initial margin estimate: {number(scenarioResult.estimatedInitialMargin, 8)}
                  </Typography>
                  <Typography variant="body2">
                    Maintenance margin estimate: {number(scenarioResult.estimatedMaintenanceMargin, 8)}
                  </Typography>
                  <Typography variant="body2">
                    Loss at liquidation estimate: {number(scenarioResult.estimatedLossAtLiquidation, 8)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {scenarioResult.limitations?.join(' ')}
                  </Typography>
                </Box>
              )}
            </CardContent>
          </Card>
        </Box>
      </Container>
    </Page>
  );
}
