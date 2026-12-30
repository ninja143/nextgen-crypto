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

const tiers = ['basic', 'verified', 'institutional'];

const kycStatusColor = (status) => {
  if (status === 'VERIFIED') return 'success';
  if (status === 'REJECTED') return 'error';
  return 'warning';
};

export default function ComplianceAdmin() {
  const [submissions, setSubmissions] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [cases, setCases] = useState([]);
  const [travelMessages, setTravelMessages] = useState([]);
  const [tierBySubmission, setTierBySubmission] = useState({});
  const [policyForm, setPolicyForm] = useState({
    tier: 'basic',
    dailyWithdrawalLimits: '{}',
    maxAssetValues: '{}',
    maxLeverage: '0',
    isEnabled: false
  });
  const [travelForm, setTravelForm] = useState({
    transactionId: '',
    jurisdiction: '',
    originatorName: '',
    originatorAddress: '',
    beneficiaryName: '',
    beneficiaryAddress: ''
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const fetchAll = useCallback(async () => {
    try {
      const [submissionRes, policyRes, caseRes, travelRes] = await Promise.all([
        axios.get('/api/v1/admin/compliance/kyc-submissions'),
        axios.get('/api/v1/admin/compliance/tier-policies'),
        axios.get('/api/v1/admin/compliance/aml-cases'),
        axios.get('/api/v1/admin/compliance/travel-rule')
      ]);
      setSubmissions(submissionRes.data.data.submissions || []);
      setPolicies(policyRes.data.data.policies || []);
      setCases(caseRes.data.data.cases || []);
      setTravelMessages(travelRes.data.data.messages || []);
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to load compliance administration data');
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const reviewSubmission = async (id, decision) => {
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      await axios.post(`/api/v1/admin/compliance/kyc-submissions/${id}/review`, {
        decision,
        tier: tierBySubmission[id] || 'basic',
        note: decision === 'VERIFIED' ? 'Reviewed by compliance administrator' : ''
      });
      setSuccess(`KYC submission ${decision.toLowerCase()}.`);
      await fetchAll();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to review KYC submission');
    } finally {
      setLoading(false);
    }
  };

  const savePolicy = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');
    try {
      const dailyWithdrawalLimits = JSON.parse(policyForm.dailyWithdrawalLimits);
      const maxAssetValues = JSON.parse(policyForm.maxAssetValues);
      await axios.patch(`/api/v1/admin/compliance/tier-policies/${policyForm.tier}`, {
        dailyWithdrawalLimits,
        maxAssetValues,
        maxLeverage: Number(policyForm.maxLeverage),
        isEnabled: policyForm.isEnabled
      });
      setSuccess(`Policy for ${policyForm.tier} updated.`);
      await fetchAll();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Policy JSON or values are invalid');
    } finally {
      setLoading(false);
    }
  };

  const selectPolicy = (tier) => {
    const policy = policies.find((item) => item.tier === tier);
    setPolicyForm({
      tier,
      dailyWithdrawalLimits: JSON.stringify(policy?.daily_withdrawal_limits || {}, null, 2),
      maxAssetValues: JSON.stringify(policy?.max_asset_values || {}, null, 2),
      maxLeverage: String(policy?.max_leverage || 0),
      isEnabled: Boolean(policy?.is_enabled)
    });
  };

  const updateCase = async (id, status) => {
    setLoading(true);
    setError('');
    try {
      await axios.patch(`/api/v1/admin/compliance/aml-cases/${id}`, {
        status,
        resolutionNote: status === 'CLOSED' ? 'Reviewed and closed by compliance administrator' : ''
      });
      setSuccess(`AML case ${status.toLowerCase()}.`);
      await fetchAll();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to update AML case');
    } finally {
      setLoading(false);
    }
  };

  const prepareTravelRule = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await axios.post(`/api/v1/admin/compliance/travel-rule/${travelForm.transactionId}`, {
        jurisdiction: travelForm.jurisdiction,
        originator: { name: travelForm.originatorName, address: travelForm.originatorAddress },
        beneficiary: { name: travelForm.beneficiaryName, address: travelForm.beneficiaryAddress }
      });
      setSuccess('Travel Rule record prepared. No third-party transmission occurred.');
      await fetchAll();
    } catch (err) {
      setError(err.response?.data?.message?.error || err.message || 'Unable to prepare Travel Rule record');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page
      title="Compliance Administration"
      subtitle="Manual KYC review, configurable tier policies, internal AML case handling and Travel Rule records"
    >
      <Container maxWidth="xl">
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
          The mock KYC provider does not verify identity or screen sanctions lists. Internal AML rules create review
          cases only; they do not freeze accounts. Travel Rule records are prepared locally and are never transmitted.
        </Alert>

        <Card sx={{ mb: 3 }}>
          <CardHeader title="KYC Review Queue" />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Applicant</TableCell>
                    <TableCell>Requested Tier</TableCell>
                    <TableCell>Documents</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Submitted</TableCell>
                    <TableCell>Review</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {submissions.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        {item.user_name}
                        <br />
                        <Typography variant="caption" color="text.secondary">
                          {item.user_email}
                        </Typography>
                      </TableCell>
                      <TableCell>{item.requested_tier}</TableCell>
                      <TableCell>{(item.document_types || []).join(', ')}</TableCell>
                      <TableCell>
                        <Chip size="small" label={item.status} color={kycStatusColor(item.status)} />
                      </TableCell>
                      <TableCell>{new Date(item.submitted_at).toLocaleString()}</TableCell>
                      <TableCell>
                        {['PENDING_REVIEW', 'NEEDS_REVIEW'].includes(item.status) && (
                          <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
                            <TextField
                              size="small"
                              select
                              value={tierBySubmission[item.id] || item.requested_tier || 'basic'}
                              onChange={(e) => setTierBySubmission((v) => ({ ...v, [item.id]: e.target.value }))}
                            >
                              {tiers.map((tier) => (
                                <MenuItem key={tier} value={tier}>
                                  {tier}
                                </MenuItem>
                              ))}
                            </TextField>
                            <Button
                              size="small"
                              onClick={() => reviewSubmission(item.id, 'VERIFIED')}
                              disabled={loading}
                            >
                              Approve
                            </Button>
                            <Button
                              size="small"
                              color="error"
                              onClick={() => reviewSubmission(item.id, 'REJECTED')}
                              disabled={loading}
                            >
                              Reject
                            </Button>
                          </Box>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!submissions.length && (
                    <TableRow>
                      <TableCell colSpan={6}>No KYC submissions in the queue.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Compliance Tier Policies"
            subheader="All tiers start disabled; configure asset-specific limits before enabling a tier"
          />
          <CardContent>
            <Box
              component="form"
              onSubmit={savePolicy}
              sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}
            >
              <TextField
                size="small"
                select
                label="Tier"
                value={policyForm.tier}
                onChange={(e) => selectPolicy(e.target.value)}
              >
                {tiers.map((tier) => (
                  <MenuItem key={tier} value={tier}>
                    {tier}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                size="small"
                label="Maximum Leverage"
                type="number"
                value={policyForm.maxLeverage}
                onChange={(e) => setPolicyForm((v) => ({ ...v, maxLeverage: e.target.value }))}
              />
              <TextField
                size="small"
                label="Daily Withdrawal Limits (JSON by asset)"
                value={policyForm.dailyWithdrawalLimits}
                onChange={(e) => setPolicyForm((v) => ({ ...v, dailyWithdrawalLimits: e.target.value }))}
                multiline
                minRows={4}
              />
              <TextField
                size="small"
                label="Maximum Asset Values (JSON by asset)"
                value={policyForm.maxAssetValues}
                onChange={(e) => setPolicyForm((v) => ({ ...v, maxAssetValues: e.target.value }))}
                multiline
                minRows={4}
              />
              <TextField
                size="small"
                select
                label="Policy Enabled"
                value={policyForm.isEnabled ? 'true' : 'false'}
                onChange={(e) => setPolicyForm((v) => ({ ...v, isEnabled: e.target.value === 'true' }))}
              >
                <MenuItem value="false">Disabled</MenuItem>
                <MenuItem value="true">Enabled</MenuItem>
              </TextField>
              <Button type="submit" variant="contained" disabled={loading}>
                Save tier policy
              </Button>
            </Box>
            <Typography variant="caption" color="text.secondary">
              Example JSON: <code>{'{ "USDT": 10000, "BTC": 0.25 }'}</code>
            </Typography>
            <TableContainer sx={{ mt: 2 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Tier</TableCell>
                    <TableCell>Enabled</TableCell>
                    <TableCell>Max Leverage</TableCell>
                    <TableCell>Policy Version</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {policies.map((policy) => (
                    <TableRow key={policy.tier}>
                      <TableCell>{policy.tier}</TableCell>
                      <TableCell>{String(policy.is_enabled)}</TableCell>
                      <TableCell>{policy.max_leverage}</TableCell>
                      <TableCell>{policy.policy_version}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader title="Internal AML Cases" />
          <CardContent>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>User</TableCell>
                    <TableCell>Risk</TableCell>
                    <TableCell>Reasons</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Created</TableCell>
                    <TableCell>Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {cases.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        {item.user_name}
                        <br />
                        <Typography variant="caption" color="text.secondary">
                          {item.user_email}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          label={item.risk_level}
                          color={item.risk_level === 'HIGH' ? 'error' : 'warning'}
                        />
                      </TableCell>
                      <TableCell>{(item.reason_codes || []).join(', ')}</TableCell>
                      <TableCell>{item.status}</TableCell>
                      <TableCell>{new Date(item.created_at).toLocaleString()}</TableCell>
                      <TableCell>
                        {item.status !== 'CLOSED' && (
                          <Box sx={{ display: 'flex', gap: 0.5 }}>
                            <Button size="small" onClick={() => updateCase(item.id, 'UNDER_REVIEW')} disabled={loading}>
                              Review
                            </Button>
                            <Button
                              size="small"
                              color="success"
                              onClick={() => updateCase(item.id, 'CLOSED')}
                              disabled={loading}
                            >
                              Close
                            </Button>
                            <Button
                              size="small"
                              color="error"
                              onClick={() => updateCase(item.id, 'ESCALATED')}
                              disabled={loading}
                            >
                              Escalate
                            </Button>
                          </Box>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!cases.length && (
                    <TableRow>
                      <TableCell colSpan={6}>No AML cases.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Prepare Travel Rule Record"
            subheader="Stores the required information locally; does not send it to a provider"
          />
          <CardContent>
            <Box
              component="form"
              onSubmit={prepareTravelRule}
              sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' }, gap: 1.5 }}
            >
              <TextField
                size="small"
                label="Transaction ID"
                value={travelForm.transactionId}
                onChange={(e) => setTravelForm((v) => ({ ...v, transactionId: e.target.value }))}
                required
              />
              <TextField
                size="small"
                label="Jurisdiction"
                value={travelForm.jurisdiction}
                onChange={(e) => setTravelForm((v) => ({ ...v, jurisdiction: e.target.value }))}
              />
              <TextField
                size="small"
                label="Originator Name"
                value={travelForm.originatorName}
                onChange={(e) => setTravelForm((v) => ({ ...v, originatorName: e.target.value }))}
                required
              />
              <TextField
                size="small"
                label="Originator Address"
                value={travelForm.originatorAddress}
                onChange={(e) => setTravelForm((v) => ({ ...v, originatorAddress: e.target.value }))}
                required
              />
              <TextField
                size="small"
                label="Beneficiary Name"
                value={travelForm.beneficiaryName}
                onChange={(e) => setTravelForm((v) => ({ ...v, beneficiaryName: e.target.value }))}
                required
              />
              <TextField
                size="small"
                label="Beneficiary Address"
                value={travelForm.beneficiaryAddress}
                onChange={(e) => setTravelForm((v) => ({ ...v, beneficiaryAddress: e.target.value }))}
                required
              />
              <Button type="submit" variant="contained" disabled={loading} sx={{ justifySelf: 'start' }}>
                Prepare record
              </Button>
            </Box>
            <TableContainer sx={{ mt: 2 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Transaction</TableCell>
                    <TableCell>Jurisdiction</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Created</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {travelMessages.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>#{item.transaction_id}</TableCell>
                      <TableCell>{item.jurisdiction || '—'}</TableCell>
                      <TableCell>
                        <Chip size="small" label={item.status} color="warning" />
                      </TableCell>
                      <TableCell>{new Date(item.created_at).toLocaleString()}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </CardContent>
        </Card>
      </Container>
    </Page>
  );
}
