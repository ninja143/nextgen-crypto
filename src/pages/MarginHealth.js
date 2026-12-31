import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const formatDate = (value) => (value ? new Date(value).toLocaleString() : '—');

const formatAmount = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toLocaleString(undefined, { maximumFractionDigits: 8 }) : '—';
};

export default function MarginHealth() {
  const [margin, setMargin] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [currentResult, historyResult] = await Promise.all([
        axios.get('/api/v1/transparency/margin-health'),
        axios.get('/api/v1/transparency/margin-health/history')
      ]);
      setMargin(currentResult.data.data || null);
      setHistory(historyResult.data.data?.history || []);
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to load margin health records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const saveSnapshot = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await axios.post('/api/v1/transparency/margin-health/snapshots');
      setNotice('Margin state snapshot saved.');
      const historyResult = await axios.get('/api/v1/transparency/margin-health/history');
      setHistory(historyResult.data.data?.history || []);
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to save margin snapshot.');
    } finally {
      setSaving(false);
    }
  };

  const collateral = margin?.account?.collateral_balances || {};
  const positions = margin?.positions || [];

  return (
    <Page
      title="Margin Health History"
      subtitle="Review stored collateral and position snapshots with clear valuation status"
    >
      <Box sx={{ display: 'grid', gap: 3 }}>
        {error && <Alert severity="error">{error}</Alert>}
        {notice && <Alert severity="success">{notice}</Alert>}

        <Alert severity="warning">
          Stored margin records are not marked to market. This page does not calculate live equity, liquidation
          distance, or a current risk score. Do not use these records as a live liquidation signal.
        </Alert>

        <Card>
          <CardHeader
            title="Current Stored Margin State"
            subheader="Authenticated account data returned by the transparency API"
            action={
              <Button variant="outlined" onClick={refresh} disabled={loading || saving}>
                Refresh
              </Button>
            }
          />
          <CardContent>
            {loading && <Typography color="text.secondary">Loading margin records…</Typography>}
            {!loading && !margin?.available && (
              <Typography color="text.secondary">No margin account is currently available for this account.</Typography>
            )}
            {!loading && margin?.available && (
              <>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 2 }}>
                  <Chip label={margin.valuation_status || 'UNKNOWN'} color="warning" />
                  <Chip label={margin.account.is_active ? 'Account active' : 'Account inactive'} />
                  <Chip label={`Max leverage: ${formatAmount(margin.account.max_leverage)}x`} />
                  <Chip label={`${positions.length} stored positions`} />
                </Box>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  {margin.note || 'Stored account state; valuation is not available.'}
                </Typography>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>
                  Collateral balances
                </Typography>
                {Object.keys(collateral).length ? (
                  <TableContainer sx={{ overflowX: 'auto', mb: 3 }}>
                    <Table size="small" sx={{ minWidth: 360 }}>
                      <TableHead>
                        <TableRow>
                          <TableCell>Asset</TableCell>
                          <TableCell align="right">Stored balance</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {Object.entries(collateral).map(([asset, balance]) => (
                          <TableRow key={asset}>
                            <TableCell>{asset}</TableCell>
                            <TableCell align="right">{formatAmount(balance)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                ) : (
                  <Typography color="text.secondary" sx={{ mb: 3 }}>
                    No collateral balances are recorded.
                  </Typography>
                )}
                <Typography variant="subtitle2" sx={{ mb: 1 }}>
                  Stored positions
                </Typography>
                <TableContainer sx={{ overflowX: 'auto' }}>
                  <Table size="small" sx={{ minWidth: 680 }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>Symbol</TableCell>
                        <TableCell>Side</TableCell>
                        <TableCell align="right">Entry price</TableCell>
                        <TableCell align="right">Quantity</TableCell>
                        <TableCell align="right">Maintenance requirement</TableCell>
                        <TableCell>Updated</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {positions.map((position) => (
                        <TableRow key={position.id}>
                          <TableCell>{position.symbol}</TableCell>
                          <TableCell>{position.side}</TableCell>
                          <TableCell align="right">{formatAmount(position.entry_price)}</TableCell>
                          <TableCell align="right">{formatAmount(position.quantity)}</TableCell>
                          <TableCell align="right">{formatAmount(position.maintenance_margin_req)}</TableCell>
                          <TableCell>{formatDate(position.updated_at || position.created_at)}</TableCell>
                        </TableRow>
                      ))}
                      {!positions.length && (
                        <TableRow>
                          <TableCell colSpan={6} align="center">
                            No stored positions.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>
                <Button sx={{ mt: 2 }} variant="contained" onClick={saveSnapshot} disabled={saving || loading}>
                  {saving ? 'Saving snapshot…' : 'Save history snapshot'}
                </Button>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Snapshot History" subheader="Up to 50 most recent stored snapshots" />
          <CardContent>
            <TableContainer sx={{ overflowX: 'auto' }}>
              <Table size="small" sx={{ minWidth: 520 }}>
                <TableHead>
                  <TableRow>
                    <TableCell>Recorded</TableCell>
                    <TableCell>Margin level (stored)</TableCell>
                    <TableCell>Valuation status</TableCell>
                    <TableCell>Positions captured</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {history.map((snapshot) => (
                    <TableRow key={snapshot.id}>
                      <TableCell>{formatDate(snapshot.created_at)}</TableCell>
                      <TableCell>{snapshot.margin_level ?? '—'}</TableCell>
                      <TableCell>
                        <Chip size="small" label={snapshot.valuation_status || 'UNKNOWN'} color="warning" />
                      </TableCell>
                      <TableCell>{Array.isArray(snapshot.positions) ? snapshot.positions.length : '—'}</TableCell>
                    </TableRow>
                  ))}
                  {!history.length && (
                    <TableRow>
                      <TableCell colSpan={4} align="center">
                        No margin snapshots have been saved yet.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      </Box>
    </Page>
  );
}
