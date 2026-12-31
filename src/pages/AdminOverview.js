import { useCallback, useEffect, useState } from 'react';
import { Link as RouterLink, Navigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Container,
  Grid,
  Stack,
  Typography
} from '@mui/material';
import { Icon } from '@iconify/react';
import axios from '../utils/axios';
import useAuth from '../hooks/useAuth';
import Page from '../components/Page';
import { PATH_DASHBOARD } from '../routes/paths';

const initialSnapshot = {
  submissions: [],
  policies: [],
  cases: [],
  travelMessages: []
};

function MetricCard({ title, value, caption, icon, tone = 'default' }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Stack direction="row" alignItems="flex-start" justifyContent="space-between" spacing={2}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" color="text.secondary">
              {title}
            </Typography>
            <Typography variant="h3" sx={{ mt: 1, fontWeight: 700 }}>
              {value}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {caption}
            </Typography>
          </Box>
          <Box
            sx={{
              width: 42,
              height: 42,
              flexShrink: 0,
              display: 'grid',
              placeItems: 'center',
              borderRadius: 2,
              color: tone === 'warning' ? 'warning.main' : 'primary.main',
              bgcolor: tone === 'warning' ? 'warning.lighter' : 'action.hover'
            }}
          >
            <Icon icon={icon} width={22} height={22} />
          </Box>
        </Stack>
      </CardContent>
    </Card>
  );
}

MetricCard.propTypes = {
  title: require('prop-types').string,
  value: require('prop-types').oneOfType([require('prop-types').string, require('prop-types').number]),
  caption: require('prop-types').string,
  icon: require('prop-types').string,
  tone: require('prop-types').string
};

function WorkspaceLink({ title, description, path, icon, label = 'Open workspace' }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Stack spacing={1.5} sx={{ height: '100%' }}>
          <Box sx={{ color: 'primary.main' }}>
            <Icon icon={icon} width={25} height={25} />
          </Box>
          <Typography variant="h6">{title}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
            {description}
          </Typography>
          <Button component={RouterLink} to={path} variant="outlined" size="small" sx={{ alignSelf: 'flex-start' }}>
            {label}
          </Button>
        </Stack>
      </CardContent>
    </Card>
  );
}

WorkspaceLink.propTypes = {
  title: require('prop-types').string,
  description: require('prop-types').string,
  path: require('prop-types').string,
  icon: require('prop-types').string,
  label: require('prop-types').string
};

export default function AdminOverview() {
  const { user } = useAuth();
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errors, setErrors] = useState([]);

  const loadSnapshot = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);

    const endpoints = [
      { key: 'submissions', url: '/api/v1/admin/compliance/kyc-submissions', field: 'submissions' },
      { key: 'policies', url: '/api/v1/admin/compliance/tier-policies', field: 'policies' },
      { key: 'cases', url: '/api/v1/admin/compliance/aml-cases', field: 'cases' },
      { key: 'travelMessages', url: '/api/v1/admin/compliance/travel-rule', field: 'messages' }
    ];

    const results = await Promise.allSettled(endpoints.map((endpoint) => axios.get(endpoint.url)));
    const nextSnapshot = { ...initialSnapshot };
    const nextErrors = [];

    results.forEach((result, index) => {
      const endpoint = endpoints[index];
      if (result.status === 'fulfilled') {
        nextSnapshot[endpoint.key] = result.value.data?.data?.[endpoint.field] || [];
      } else {
        nextErrors.push(endpoint.key);
      }
    });

    setSnapshot(nextSnapshot);
    setErrors(nextErrors);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  if (user?.role !== 'admin') {
    return <Navigate to={PATH_DASHBOARD.general.wallet} replace />;
  }

  const pendingKyc = snapshot.submissions.filter((item) =>
    ['PENDING_REVIEW', 'NEEDS_REVIEW'].includes(item.status)
  ).length;
  const openCases = snapshot.cases.filter((item) => item.status !== 'CLOSED').length;
  const enabledPolicies = snapshot.policies.filter((item) => item.is_enabled).length;

  return (
    <Page title="Admin Console" subtitle="Platform oversight and operational workspaces">
      <Container maxWidth="xl">
        <Stack spacing={3}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            alignItems={{ xs: 'stretch', sm: 'center' }}
            justifyContent="space-between"
            spacing={2}
          >
            <Box>
              <Typography variant="h4">Operations overview</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                Signed in as {user?.accountName || 'Administrator'}
              </Typography>
            </Box>
            <Button
              variant="outlined"
              onClick={() => loadSnapshot(true)}
              disabled={loading || refreshing}
              startIcon={refreshing ? <CircularProgress size={16} /> : <Icon icon="carbon:renew" />}
            >
              Refresh overview
            </Button>
          </Stack>

          {errors.length > 0 && (
            <Alert severity="warning">
              Some compliance data could not be loaded ({errors.join(', ')}). Values below may be incomplete. Retry
              using Refresh overview.
            </Alert>
          )}

          {loading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
              <CircularProgress />
            </Box>
          ) : (
            <>
              <Grid container spacing={2}>
                <Grid item xs={12} sm={6} lg={3}>
                  <MetricCard
                    title="KYC awaiting review"
                    value={pendingKyc}
                    caption="Pending and needs-review submissions"
                    icon="carbon:identification"
                    tone={pendingKyc ? 'warning' : 'default'}
                  />
                </Grid>
                <Grid item xs={12} sm={6} lg={3}>
                  <MetricCard
                    title="Open AML cases"
                    value={openCases}
                    caption="Cases not yet closed"
                    icon="carbon:warning-alt"
                    tone={openCases ? 'warning' : 'default'}
                  />
                </Grid>
                <Grid item xs={12} sm={6} lg={3}>
                  <MetricCard
                    title="Tier policies enabled"
                    value={enabledPolicies}
                    caption={`Of ${snapshot.policies.length} configured policies`}
                    icon="carbon:policy"
                  />
                </Grid>
                <Grid item xs={12} sm={6} lg={3}>
                  <MetricCard
                    title="Travel Rule records"
                    value={snapshot.travelMessages.length}
                    caption="Locally prepared records"
                    icon="carbon:document"
                  />
                </Grid>
              </Grid>

              <Box>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1.5 }}>
                  <Typography variant="h6">Administration workspaces</Typography>
                  <Chip size="small" label="Available" color="success" variant="outlined" />
                </Stack>
                <Grid container spacing={2}>
                  <Grid item xs={12} md={6} lg={4}>
                    <WorkspaceLink
                      title="Compliance operations"
                      description="Review KYC submissions, manage tier policies, handle internal AML cases and prepare Travel Rule records."
                      path={PATH_DASHBOARD.general.complianceAdmin}
                      icon="carbon:security"
                    />
                  </Grid>
                  <Grid item xs={12} md={6} lg={4}>
                    <WorkspaceLink
                      title="User communications"
                      description="Send operational SMS messages to users using the existing administrator workflow."
                      path={PATH_DASHBOARD.admin.sendMessage}
                      icon="carbon:chat"
                    />
                  </Grid>
                  <Grid item xs={12} md={6} lg={4}>
                    <WorkspaceLink
                      title="Email communications"
                      description="Access the existing email communication workflow for user notifications."
                      path={PATH_DASHBOARD.admin.sendEmail}
                      icon="carbon:email"
                    />
                  </Grid>
                </Grid>
              </Box>

              <Card>
                <CardContent>
                  <Stack spacing={1}>
                    <Typography variant="h6">Platform controls roadmap</Typography>
                    <Typography variant="body2" color="text.secondary">
                      User and account administration, market controls, treasury and reconciliation, role-based
                      approvals, security events and immutable audit views are not connected to verified backend
                      workflows yet. They are intentionally not represented as active controls in this console.
                    </Typography>
                    <Chip
                      size="small"
                      label="Not connected — no actions available"
                      variant="outlined"
                      sx={{ alignSelf: 'flex-start', mt: 0.5 }}
                    />
                  </Stack>
                </CardContent>
              </Card>
            </>
          )}
        </Stack>
      </Container>
    </Page>
  );
}
