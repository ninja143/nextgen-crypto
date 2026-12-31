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
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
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

const SCOPES = ['account:read', 'orders:read', 'orders:preview', 'fix:read'];

export default function InstitutionalApiKeys() {
  const [keys, setKeys] = useState([]);
  const [form, setForm] = useState({
    name: '',
    ipWhitelist: '',
    permissions: ['account:read', 'orders:read'],
    rateLimit: 60,
    expiresAt: ''
  });
  const [oneTimeSecret, setOneTimeSecret] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pendingAction, setPendingAction] = useState(null);

  const fetchKeys = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/api-keys');
      setKeys(res.data.data.api_keys || []);
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to load API keys');
    }
  }, []);

  useEffect(() => {
    fetchKeys();
  }, [fetchKeys]);

  const createKey = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');
    setOneTimeSecret('');
    try {
      const res = await axios.post('/api/v1/api-keys', {
        name: form.name,
        ip_whitelist: form.ipWhitelist
          .split(/[\n,]/)
          .map((item) => item.trim())
          .filter(Boolean),
        permissions: form.permissions,
        rate_limit_per_minute: Number(form.rateLimit),
        expires_at: form.expiresAt || undefined
      });
      setOneTimeSecret(res.data.data.secret_key);
      setSuccess('API key created. Copy the secret now; it cannot be retrieved again.');
      setForm((v) => ({ ...v, name: '', ipWhitelist: '' }));
      await fetchKeys();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to create API key');
    } finally {
      setLoading(false);
    }
  };

  const rotateKey = async (id) => {
    setLoading(true);
    setError('');
    setOneTimeSecret('');
    try {
      const res = await axios.post(`/api/v1/api-keys/${id}/rotate`);
      setOneTimeSecret(res.data.data.secret_key);
      setSuccess('API key rotated. The previous secret is now invalid.');
      await fetchKeys();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to rotate API key');
    } finally {
      setLoading(false);
    }
  };

  const revokeKey = async (id) => {
    setLoading(true);
    setError('');
    try {
      await axios.delete(`/api/v1/api-keys/${id}`);
      setSuccess('API key revoked.');
      await fetchKeys();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to revoke API key');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page
      title="Institutional API Keys"
      subtitle="Manage scoped API credentials with one-time secrets, IP restrictions and rate limits"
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
        {oneTimeSecret && (
          <Alert severity="warning" sx={{ mb: 3 }}>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              Copy your API secret now. It will not be shown again.
            </Typography>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
              <TextField size="small" fullWidth value={oneTimeSecret} InputProps={{ readOnly: true }} />
              <Button variant="outlined" onClick={() => navigator.clipboard.writeText(oneTimeSecret)}>
                Copy secret
              </Button>
            </Box>
          </Alert>
        )}

        <Card sx={{ mb: 3 }}>
          <CardHeader title="Create API Key" subheader="Use the least permissions needed for each integration" />
          <CardContent>
            <Box
              component="form"
              onSubmit={createKey}
              sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' }, gap: 1.5 }}
            >
              <TextField
                size="small"
                label="Key Name"
                value={form.name}
                onChange={(e) => setForm((v) => ({ ...v, name: e.target.value }))}
                required
              />
              <TextField
                size="small"
                label="Rate Limit / minute"
                type="number"
                value={form.rateLimit}
                onChange={(e) => setForm((v) => ({ ...v, rateLimit: e.target.value }))}
                inputProps={{ min: 1, max: 10000 }}
              />
              <TextField
                size="small"
                select
                SelectProps={{ multiple: true }}
                label="Permissions"
                value={form.permissions}
                onChange={(e) => setForm((v) => ({ ...v, permissions: e.target.value }))}
                sx={{ gridColumn: '1 / -1' }}
              >
                {SCOPES.map((scope) => (
                  <MenuItem key={scope} value={scope}>
                    {scope}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                size="small"
                label="IP Allowlist"
                value={form.ipWhitelist}
                onChange={(e) => setForm((v) => ({ ...v, ipWhitelist: e.target.value }))}
                helperText="Optional. Separate IPv4/IPv6 addresses with commas or new lines."
                multiline
                minRows={2}
              />
              <TextField
                size="small"
                label="Expiry Date"
                type="date"
                InputLabelProps={{ shrink: true }}
                value={form.expiresAt}
                onChange={(e) => setForm((v) => ({ ...v, expiresAt: e.target.value }))}
              />
              <Button type="submit" variant="contained" disabled={loading} sx={{ justifySelf: 'start' }}>
                Create key
              </Button>
            </Box>
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="API Key Inventory" />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Name</TableCell>
                    <TableCell>Key ID</TableCell>
                    <TableCell>Scopes</TableCell>
                    <TableCell>Rate</TableCell>
                    <TableCell>Last Used</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {keys.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>{item.name}</TableCell>
                      <TableCell>
                        <Typography variant="body2" fontFamily="monospace">
                          {item.key_id}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {item.secret_prefix || 'Legacy secret'}
                        </Typography>
                      </TableCell>
                      <TableCell>{(item.permissions || []).join(', ')}</TableCell>
                      <TableCell>{item.rate_limit_per_minute}/min</TableCell>
                      <TableCell>{item.last_used ? new Date(item.last_used).toLocaleString() : 'Never'}</TableCell>
                      <TableCell>
                        {item.requires_rotation ? (
                          <Chip size="small" color="warning" label="Rotate legacy key" />
                        ) : (
                          <Chip
                            size="small"
                            color={item.is_active ? 'success' : 'default'}
                            label={item.is_active ? 'Active' : 'Revoked'}
                          />
                        )}
                      </TableCell>
                      <TableCell>
                        <Box sx={{ display: 'flex', gap: 0.5 }}>
                          <Button
                            size="small"
                            onClick={() => setPendingAction({ type: 'rotate', id: item.id, name: item.name })}
                            disabled={loading || (!item.is_active && !item.requires_rotation)}
                          >
                            Rotate
                          </Button>
                          <Button
                            size="small"
                            color="error"
                            onClick={() => setPendingAction({ type: 'revoke', id: item.id, name: item.name })}
                            disabled={loading || !item.is_active}
                          >
                            Revoke
                          </Button>
                        </Box>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!keys.length && (
                    <TableRow>
                      <TableCell colSpan={7}>No API keys created.</TableCell>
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
          <DialogTitle>{pendingAction?.type === 'revoke' ? 'Revoke API key?' : 'Rotate API key?'}</DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary">
              {pendingAction?.type === 'revoke'
                ? `This immediately disables “${
                    pendingAction?.name || 'this key'
                  }”. Existing integrations using it will stop authenticating. The audit record is retained.`
                : `Rotating “${
                    pendingAction?.name || 'this key'
                  }” immediately invalidates its current secret and creates a new one-time secret. Update the integration before continuing.`}
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setPendingAction(null)} disabled={loading}>
              Cancel
            </Button>
            <Button
              color={pendingAction?.type === 'revoke' ? 'error' : 'primary'}
              variant="contained"
              disabled={loading}
              onClick={async () => {
                const action = pendingAction;
                setPendingAction(null);
                if (action?.type === 'revoke') await revokeKey(action.id);
                if (action?.type === 'rotate') await rotateKey(action.id);
              }}
            >
              {pendingAction?.type === 'revoke' ? 'Revoke key' : 'Rotate key'}
            </Button>
          </DialogActions>
        </Dialog>
      </Container>
    </Page>
  );
}
