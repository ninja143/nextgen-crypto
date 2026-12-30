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

const agentIntentStatusColor = (status) => {
  if (status === 'APPROVED') return 'success';
  if (status === 'KILLED') return 'error';
  return 'default';
};

const initialIntent = {
  symbol: 'BTC',
  side: 'BUY',
  quantity: '0.01',
  limitPrice: '95000',
  stopLossPrice: '93000'
};

export default function AgentExecution() {
  const [subaccounts, setSubaccounts] = useState([]);
  const [selectedSubaccount, setSelectedSubaccount] = useState('');
  const [intents, setIntents] = useState([]);
  const [killSwitch, setKillSwitch] = useState({ enabled: false });
  const [form, setForm] = useState(initialIntent);
  const [activeIntent, setActiveIntent] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const fetchData = useCallback(async () => {
    try {
      const [subaccountResponse, intentResponse, killResponse] = await Promise.all([
        axios.get('/api/v1/agent/subaccounts'),
        axios.get('/api/v1/agent/intents'),
        axios.get('/api/v1/agent/kill-switch')
      ]);
      const rows = subaccountResponse.data.data.subaccounts || [];
      setSubaccounts(rows);
      setSelectedSubaccount((current) => current || (rows[0] ? String(rows[0].id) : ''));
      setIntents(intentResponse.data.data.intents || []);
      setKillSwitch(killResponse.data.data || { enabled: false });
    } catch (err) {
      setError(err.message || 'Unable to load agent settings');
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const createDefaultSubaccount = async () => {
    setLoading(true);
    setError('');
    try {
      await axios.post('/api/v1/agent/subaccounts', {
        label: 'Personal Agent',
        allowedAssets: ['BTC', 'ETH'],
        maxOrderNotional: 1000,
        dailyNotionalLimit: 5000,
        maxActionsPerDay: 5,
        maxLossBudget: 100
      });
      setSuccess('Isolated agent policy container created. It has no funds assigned.');
      await fetchData();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to create agent subaccount');
    } finally {
      setLoading(false);
    }
  };

  const previewIntent = async (event) => {
    event.preventDefault();
    if (!selectedSubaccount) return;
    setLoading(true);
    setError('');
    setSuccess('');
    setActiveIntent(null);
    try {
      const requestId = `agent-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await axios.post(
        '/api/v1/agent/intents/preview',
        {
          subaccountId: Number(selectedSubaccount),
          ...form
        },
        {
          headers: { 'Idempotency-Key': requestId }
        }
      );
      setActiveIntent(res.data.data);
      setSuccess('Intent preview created. No order was submitted.');
      await fetchData();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to preview agent intent');
    } finally {
      setLoading(false);
    }
  };

  const approveIntent = async () => {
    if (!activeIntent?.id) return;
    setLoading(true);
    setError('');
    try {
      const res = await axios.post(`/api/v1/agent/intents/${activeIntent.id}/approve`, { confirm: true });
      setActiveIntent(res.data.data.intent);
      setSuccess('Proposal approved for a future execution adapter. No trade was executed.');
      await fetchData();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to approve agent proposal');
    } finally {
      setLoading(false);
    }
  };

  const rejectIntent = async () => {
    if (!activeIntent?.id) return;
    setLoading(true);
    setError('');
    try {
      await axios.post(`/api/v1/agent/intents/${activeIntent.id}/reject`);
      setActiveIntent(null);
      setSuccess('Agent proposal rejected.');
      await fetchData();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to reject agent proposal');
    } finally {
      setLoading(false);
    }
  };

  const toggleKillSwitch = async () => {
    const enabled = !killSwitch.enabled;
    setLoading(true);
    setError('');
    try {
      const res = await axios.post('/api/v1/agent/kill-switch', {
        enabled,
        confirm: true,
        reason: enabled ? 'User activated agent kill switch' : 'User explicitly re-enabled agent proposals'
      });
      setKillSwitch(res.data.data);
      setSuccess(
        enabled
          ? `Kill switch enabled. ${res.data.data.killed_intents || 0} pending proposals invalidated.`
          : 'Agent proposals re-enabled.'
      );
      setActiveIntent(null);
      await fetchData();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to change kill switch');
    } finally {
      setLoading(false);
    }
  };

  const selected = subaccounts.find((item) => String(item.id) === String(selectedSubaccount));

  return (
    <Page
      title="AI Execution Agent"
      subtitle="Preview-only agent proposals with isolated limits, explicit approval and a kill switch"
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
          The agent does not execute trades. Approval only records your authorization for a future adapter; no funds are
          moved and no exchange order is submitted.
        </Alert>

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Agent Safety Controls"
            subheader="Kill switch blocks new previews and invalidates pending proposals"
            action={
              <Button
                variant="contained"
                color={killSwitch.enabled ? 'success' : 'error'}
                onClick={toggleKillSwitch}
                disabled={loading}
              >
                {killSwitch.enabled ? 'Re-enable proposals' : 'Activate kill switch'}
              </Button>
            }
          />
          <CardContent>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <Chip
                label={killSwitch.enabled ? 'KILL SWITCH ON' : 'KILL SWITCH OFF'}
                color={killSwitch.enabled ? 'error' : 'success'}
              />
              <Chip label="Execution adapter: DISABLED" color="warning" />
              <Chip label="External AI provider: NOT CONNECTED" />
            </Box>
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Isolated Agent Subaccounts"
            subheader="Policy containers are separate from your main wallet; this phase does not fund them"
          />
          <CardContent>
            {subaccounts.length === 0 ? (
              <Box>
                <Typography color="text.secondary" sx={{ mb: 2 }}>
                  No agent subaccount exists yet.
                </Typography>
                <Button variant="contained" onClick={createDefaultSubaccount} disabled={loading}>
                  Create default agent subaccount
                </Button>
              </Box>
            ) : (
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
                <TextField
                  select
                  label="Agent Subaccount"
                  value={selectedSubaccount}
                  onChange={(e) => setSelectedSubaccount(e.target.value)}
                  size="small"
                >
                  {subaccounts.map((item) => (
                    <MenuItem key={item.id} value={String(item.id)}>
                      {item.label} · #{item.id}
                    </MenuItem>
                  ))}
                </TextField>
                {selected && (
                  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Chip label={selected.status} color={selected.status === 'ACTIVE' ? 'success' : 'default'} />
                    <Chip label={`Assets: ${(selected.allowed_assets || []).join(', ')}`} />
                    <Chip label={`Order cap: ${selected.max_order_notional}`} />
                    <Chip label={`Daily cap: ${selected.daily_notional_limit}`} />
                    <Chip label={`Max actions: ${selected.max_actions_per_day}`} />
                  </Box>
                )}
              </Box>
            )}
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Create Intent Preview"
            subheader="Every proposal requires a stop-loss and must pass server-side policy checks"
          />
          <CardContent>
            <Box
              component="form"
              onSubmit={previewIntent}
              sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, gap: 1.5 }}
            >
              <TextField
                size="small"
                select
                label="Asset"
                value={form.symbol}
                onChange={(e) => setForm((v) => ({ ...v, symbol: e.target.value }))}
              >
                {['BTC', 'ETH', 'BNB', 'SOL', 'USDT', 'USDC'].map((asset) => (
                  <MenuItem key={asset} value={asset}>
                    {asset}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                size="small"
                select
                label="Side"
                value={form.side}
                onChange={(e) => setForm((v) => ({ ...v, side: e.target.value }))}
              >
                <MenuItem value="BUY">BUY</MenuItem>
                <MenuItem value="SELL">SELL</MenuItem>
              </TextField>
              <TextField
                size="small"
                label="Quantity"
                type="number"
                value={form.quantity}
                onChange={(e) => setForm((v) => ({ ...v, quantity: e.target.value }))}
              />
              <TextField
                size="small"
                label="Limit Price"
                type="number"
                value={form.limitPrice}
                onChange={(e) => setForm((v) => ({ ...v, limitPrice: e.target.value }))}
              />
              <TextField
                size="small"
                label="Stop-loss Price"
                type="number"
                value={form.stopLossPrice}
                onChange={(e) => setForm((v) => ({ ...v, stopLossPrice: e.target.value }))}
              />
              <Button type="submit" variant="contained" disabled={loading || !selectedSubaccount || killSwitch.enabled}>
                Preview intent
              </Button>
            </Box>
          </CardContent>
        </Card>

        {activeIntent && (
          <Card sx={{ mb: 3 }}>
            <CardHeader
              title={`Intent Preview #${activeIntent.id}`}
              action={<Chip label={activeIntent.status} color="info" />}
            />
            <CardContent>
              <Typography variant="body2" fontFamily="monospace" sx={{ whiteSpace: 'pre-wrap', mb: 2 }}>
                {JSON.stringify(activeIntent.intent, null, 2)}
              </Typography>
              <Typography variant="subtitle2">Risk and policy preview</Typography>
              <Typography variant="body2">Estimated notional: {activeIntent.preview?.estimatedNotional}</Typography>
              <Typography variant="body2">Estimated fee: {activeIntent.preview?.estimatedFeeAt10Bps}</Typography>
              <Typography variant="body2">
                Estimated slippage: {activeIntent.preview?.estimatedSlippageAt20Bps}
              </Typography>
              <Typography variant="body2">
                Estimated stop-loss amount: {activeIntent.preview?.estimatedStopLossAmount}
              </Typography>
              <Typography variant="body2">
                Daily notional remaining: {activeIntent.preview?.dailyNotionalRemaining}
              </Typography>
              <Typography variant="body2">Actions remaining: {activeIntent.preview?.actionsRemaining}</Typography>
              <Typography variant="caption" color="text.secondary">
                {activeIntent.preview?.note}
              </Typography>
              {activeIntent.status === 'PREVIEWED' && (
                <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
                  <Button variant="contained" onClick={approveIntent} disabled={loading || killSwitch.enabled}>
                    Approve proposal
                  </Button>
                  <Button variant="outlined" color="error" onClick={rejectIntent} disabled={loading}>
                    Reject
                  </Button>
                </Box>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader title="Agent Intent Audit History" />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>ID</TableCell>
                    <TableCell>Intent</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Expires</TableCell>
                    <TableCell>Created</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {intents.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>#{item.id}</TableCell>
                      <TableCell>
                        {item.intent?.side} {item.intent?.quantity} {item.intent?.symbol}
                      </TableCell>
                      <TableCell>
                        <Chip size="small" label={item.status} color={agentIntentStatusColor(item.status)} />
                      </TableCell>
                      <TableCell>{new Date(item.expires_at).toLocaleString()}</TableCell>
                      <TableCell>{new Date(item.created_at).toLocaleString()}</TableCell>
                    </TableRow>
                  ))}
                  {!intents.length && (
                    <TableRow>
                      <TableCell colSpan={5}>No agent intents recorded.</TableCell>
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
