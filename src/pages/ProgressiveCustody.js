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
  Divider,
  TextField,
  Typography
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

export default function ProgressiveCustody() {
  const [profile, setProfile] = useState(null);
  const [events, setEvents] = useState([]);
  const [form, setForm] = useState({
    smartWalletAddress: '',
    recoveryContacts: '',
    recoveryThreshold: 0,
    withdrawalAllowlist: '',
    timelockSeconds: 3600
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const fetchData = useCallback(async () => {
    try {
      const [profileResponse, eventResponse] = await Promise.all([
        axios.get('/api/v1/custody/profile'),
        axios.get('/api/v1/custody/events')
      ]);
      const current = profileResponse.data.data;
      setProfile(current);
      setForm({
        smartWalletAddress: current.smart_wallet_address || '',
        recoveryContacts: (current.recovery_contacts || []).join(', '),
        recoveryThreshold: current.recovery_threshold ?? 0,
        withdrawalAllowlist: (current.withdrawal_allowlist || []).join('\n'),
        timelockSeconds: current.timelock_seconds ?? 3600
      });
      setEvents(eventResponse.data.data.events || []);
    } catch (err) {
      setError(err.message || 'Unable to load custody profile');
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const savePolicy = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      await axios.patch('/api/v1/custody/profile', {
        smartWalletAddress: form.smartWalletAddress,
        recoveryContacts: form.recoveryContacts
          .split(/[\n,]/)
          .map((item) => item.trim())
          .filter(Boolean),
        recoveryThreshold: Number(form.recoveryThreshold),
        withdrawalAllowlist: form.withdrawalAllowlist
          .split(/[\n,]/)
          .map((item) => item.trim())
          .filter(Boolean),
        timelockSeconds: Number(form.timelockSeconds)
      });
      setSuccess('Custody policy saved. Verification flags remain controlled by verified integrations.');
      await fetchData();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to save custody policy');
    } finally {
      setLoading(false);
    }
  };

  const requestStage = async (stage) => {
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      await axios.post('/api/v1/custody/stage', { stage, confirm: true });
      setSuccess(`Custody stage changed to ${stage}`);
      await fetchData();
    } catch (err) {
      const missing = err.response?.data?.message?.missing;
      setError(
        missing?.length
          ? `Stage requirements: ${missing.join('; ')}`
          : err.response?.data?.message?.error || err.message || 'Stage transition was blocked'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page
      title="Progressive Custody"
      subtitle="Configure recovery and withdrawal policies while verification gates remain enforced by the server"
    >
      <Container maxWidth="lg">
        {error && (
          <Alert severity="warning" sx={{ mb: 2 }}>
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
            title="Custody Readiness"
            subheader="A stage cannot advance until every required control is independently verified"
          />
          <CardContent>
            {profile && (
              <>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 2 }}>
                  <Chip label={profile.stage} color="primary" />
                  <Chip
                    label={profile.passkey_verified ? 'Passkey verified' : 'Passkey not verified'}
                    color={profile.passkey_verified ? 'success' : 'warning'}
                  />
                  <Chip
                    label={
                      profile.hardware_signer_registered
                        ? 'Hardware signer registered'
                        : 'Hardware signer not registered'
                    }
                    color={profile.hardware_signer_registered ? 'success' : 'warning'}
                  />
                  <Chip label={`Policy v${profile.policy_version}`} />
                </Box>
                <Alert severity="info">
                  {profile.note || 'Passkey and hardware signer verification are controlled by trusted integrations.'}
                </Alert>
                <Box sx={{ display: 'flex', gap: 1, mt: 2, flexWrap: 'wrap' }}>
                  <Button
                    variant="outlined"
                    disabled={loading || profile.stage !== 'PLATFORM_MANAGED'}
                    onClick={() => requestStage('SELF_CUSTODY_READY')}
                  >
                    Request self-custody stage
                  </Button>
                  <Button
                    variant="outlined"
                    disabled={loading || profile.stage !== 'SELF_CUSTODY_READY'}
                    onClick={() => requestStage('INSTITUTIONAL')}
                  >
                    Request institutional stage
                  </Button>
                </Box>
              </>
            )}
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Recovery and Withdrawal Policy"
            subheader="These settings do not create or store private keys"
          />
          <CardContent>
            <Box
              component="form"
              onSubmit={savePolicy}
              sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}
            >
              <TextField
                label="Smart Wallet Address"
                value={form.smartWalletAddress}
                onChange={(e) => setForm((v) => ({ ...v, smartWalletAddress: e.target.value }))}
                fullWidth
              />
              <TextField
                label="Recovery Threshold"
                type="number"
                value={form.recoveryThreshold}
                onChange={(e) => setForm((v) => ({ ...v, recoveryThreshold: e.target.value }))}
                inputProps={{ min: 0, max: 5 }}
                fullWidth
              />
              <TextField
                label="Recovery Contact Emails"
                value={form.recoveryContacts}
                onChange={(e) => setForm((v) => ({ ...v, recoveryContacts: e.target.value }))}
                helperText="Separate up to five contacts with commas"
                fullWidth
                multiline
                minRows={2}
              />
              <TextField
                label="Withdrawal Timelock (seconds)"
                type="number"
                value={form.timelockSeconds}
                onChange={(e) => setForm((v) => ({ ...v, timelockSeconds: e.target.value }))}
                inputProps={{ min: 0, max: 2592000 }}
                helperText="Maximum 30 days"
                fullWidth
              />
              <TextField
                label="Withdrawal Allowlist"
                value={form.withdrawalAllowlist}
                onChange={(e) => setForm((v) => ({ ...v, withdrawalAllowlist: e.target.value }))}
                helperText="One address per line. When configured, other destinations are blocked."
                fullWidth
                multiline
                minRows={3}
                sx={{ gridColumn: '1 / -1' }}
              />
              <Button
                type="submit"
                variant="contained"
                disabled={loading}
                sx={{ gridColumn: '1 / -1', justifySelf: 'start' }}
              >
                Save custody policy
              </Button>
            </Box>
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Custody Audit History" />
          <CardContent>
            {events.map((event) => (
              <Box key={event.id} sx={{ py: 1 }}>
                <Typography variant="body2" fontWeight={600}>
                  {event.event_type}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {new Date(event.created_at).toLocaleString()} · {event.from_stage || '—'} → {event.to_stage || '—'}
                </Typography>
                <Divider sx={{ mt: 1 }} />
              </Box>
            ))}
            {!events.length && <Typography color="text.secondary">No custody policy events recorded yet.</Typography>}
          </CardContent>
        </Card>
      </Container>
    </Page>
  );
}
