import { useCallback, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Navigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Container,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControl,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Typography
} from '@mui/material';
import { Icon } from '@iconify/react';
import axios from '../utils/axios';
import useAuth from '../hooks/useAuth';
import Page from '../components/Page';
import { PATH_DASHBOARD } from '../routes/paths';

const PAGE_SIZE = 20;

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

const formatValue = (value) => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
};

function DetailItem({ label, value }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" sx={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
        {formatValue(value)}
      </Typography>
    </Box>
  );
}

DetailItem.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.number, PropTypes.bool, PropTypes.object])
};

export default function AdminUserDirectory() {
  const { user } = useAuth();
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [role, setRole] = useState('');
  const [kycLevel, setKycLevel] = useState('');
  const [active, setActive] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const loadUsers = useCallback(
    async (background = false) => {
      if (background) setRefreshing(true);
      else setLoading(true);
      setError('');

      try {
        const params = { page: page + 1, limit: PAGE_SIZE };
        if (role) params.role = role;
        if (kycLevel) params.kyc_level = kycLevel;
        if (active !== '') params.is_active = active;

        const response = await axios.get('/api/v1/admin/users', { params });
        const data = response.data?.data || {};
        setUsers(Array.isArray(data.users) ? data.users : []);
        setTotal(Number(data.total) || 0);
      } catch (err) {
        setError(err.response?.data?.message?.error || err.message || 'Unable to load the user directory.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [active, kycLevel, page, role]
  );

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const openDetail = async (userId) => {
    setSelectedUser(userId);
    setDetail(null);
    setDetailError('');
    setDetailLoading(true);

    try {
      const response = await axios.get(`/api/v1/admin/users/${userId}`);
      setDetail(response.data?.data || null);
    } catch (err) {
      setDetailError(err.response?.data?.message?.error || err.message || 'Unable to load user details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    setSelectedUser(null);
    setDetail(null);
    setDetailError('');
  };

  if (user?.role !== 'admin') {
    return <Navigate to={PATH_DASHBOARD.general.wallet} replace />;
  }

  const rangeLabel = total
    ? `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, total)} of ${total}`
    : 'No users';

  return (
    <Page title="User Directory | NextGen Crypto" subtitle="Read-only account lookup and profile overview">
      <Container maxWidth="xl">
        <Stack spacing={2.5}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            justifyContent="space-between"
            alignItems={{ sm: 'center' }}
            spacing={2}
          >
            <Box>
              <Typography variant="h4">User directory</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                Search account attributes and inspect profile, wallet and staking details.
              </Typography>
            </Box>
            <Button
              variant="outlined"
              onClick={() => loadUsers(true)}
              disabled={loading || refreshing}
              startIcon={<Icon icon="carbon:renew" />}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </Button>
          </Stack>

          <Card>
            <CardContent>
              <Grid container spacing={2}>
                <Grid item xs={12} sm={4}>
                  <FormControl fullWidth size="small">
                    <InputLabel id="admin-user-role-label">Role</InputLabel>
                    <Select
                      labelId="admin-user-role-label"
                      label="Role"
                      value={role}
                      onChange={(event) => {
                        setPage(0);
                        setRole(event.target.value);
                      }}
                    >
                      <MenuItem value="">All roles</MenuItem>
                      <MenuItem value="user">User</MenuItem>
                      <MenuItem value="admin">Admin</MenuItem>
                    </Select>
                  </FormControl>
                </Grid>
                <Grid item xs={12} sm={4}>
                  <FormControl fullWidth size="small">
                    <InputLabel id="admin-user-kyc-label">KYC level</InputLabel>
                    <Select
                      labelId="admin-user-kyc-label"
                      label="KYC level"
                      value={kycLevel}
                      onChange={(event) => {
                        setPage(0);
                        setKycLevel(event.target.value);
                      }}
                    >
                      <MenuItem value="">All KYC levels</MenuItem>
                      <MenuItem value="pending">Pending</MenuItem>
                      <MenuItem value="verified">Verified</MenuItem>
                      <MenuItem value="rejected">Rejected</MenuItem>
                    </Select>
                  </FormControl>
                </Grid>
                <Grid item xs={12} sm={4}>
                  <FormControl fullWidth size="small">
                    <InputLabel id="admin-user-active-label">Account status</InputLabel>
                    <Select
                      labelId="admin-user-active-label"
                      label="Account status"
                      value={active}
                      onChange={(event) => {
                        setPage(0);
                        setActive(event.target.value);
                      }}
                    >
                      <MenuItem value="">All accounts</MenuItem>
                      <MenuItem value="true">Active</MenuItem>
                      <MenuItem value="false">Inactive</MenuItem>
                    </Select>
                  </FormControl>
                </Grid>
              </Grid>
            </CardContent>
          </Card>

          {error && <Alert severity="error">{error}</Alert>}
          <Card>
            <CardContent sx={{ p: 0 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ px: 2, py: 1.5 }}>
                <Typography variant="h6">Accounts</Typography>
                <Chip size="small" label={rangeLabel} />
              </Stack>
              <TableContainer sx={{ width: '100%', overflowX: 'auto' }}>
                <Table size="small" sx={{ minWidth: 760 }} aria-label="Admin user directory">
                  <TableHead>
                    <TableRow>
                      <TableCell>User</TableCell>
                      <TableCell>Role</TableCell>
                      <TableCell>KYC</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Joined</TableCell>
                      <TableCell align="right">Details</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {loading && (
                      <TableRow>
                        <TableCell colSpan={6}>
                          <Stack direction="row" justifyContent="center" py={4}>
                            <CircularProgress size={24} />
                          </Stack>
                        </TableCell>
                      </TableRow>
                    )}
                    {!loading &&
                      users.map((item) => (
                        <TableRow hover key={item.id}>
                          <TableCell>
                            <Typography variant="body2" fontWeight={600}>
                              {item.name || 'Unnamed user'}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {item.email || '—'} · ID {item.id}
                            </Typography>
                          </TableCell>
                          <TableCell>{item.role || '—'}</TableCell>
                          <TableCell>{item.kyc_level || '—'}</TableCell>
                          <TableCell>
                            <Chip
                              size="small"
                              color={item.is_active ? 'success' : 'default'}
                              label={item.is_active ? 'Active' : 'Inactive'}
                            />
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDate(item.created_at)}</TableCell>
                          <TableCell align="right">
                            <Button
                              size="small"
                              onClick={() => openDetail(item.id)}
                              startIcon={<Icon icon="carbon:view" />}
                            >
                              View
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    {!loading && users.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={6}>
                          <Typography color="text.secondary" align="center" sx={{ py: 4 }}>
                            No accounts match the selected filters.
                          </Typography>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
              <TablePagination
                component="div"
                count={total}
                page={page}
                onPageChange={(_event, nextPage) => setPage(nextPage)}
                rowsPerPage={PAGE_SIZE}
                rowsPerPageOptions={[PAGE_SIZE]}
              />
            </CardContent>
          </Card>
        </Stack>
      </Container>

      <Dialog
        open={selectedUser !== null}
        onClose={closeDetail}
        fullWidth
        maxWidth="md"
        aria-labelledby="admin-user-detail-title"
      >
        <DialogTitle id="admin-user-detail-title">
          <Stack direction="row" alignItems="center" justifyContent="space-between">
            User details
            <IconButton onClick={closeDetail} aria-label="Close user details">
              <Icon icon="carbon:close" />
            </IconButton>
          </Stack>
        </DialogTitle>
        <DialogContent dividers>
          {detailLoading && (
            <Stack alignItems="center" py={5}>
              <CircularProgress />
            </Stack>
          )}
          {detailError && <Alert severity="error">{detailError}</Alert>}
          {detail && (
            <Stack spacing={2.5}>
              <Box>
                <Typography variant="h6">{detail.user?.name || 'Unnamed user'}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {detail.user?.email || '—'} · ID {detail.user?.id}
                </Typography>
              </Box>
              <Grid container spacing={2}>
                <Grid item xs={12} sm={6}>
                  <DetailItem label="Role" value={detail.user?.role} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailItem label="Account status" value={detail.user?.is_active ? 'Active' : 'Inactive'} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailItem label="KYC level" value={detail.user?.kyc_level} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailItem label="KYC status" value={detail.user?.kyc_status} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailItem label="Referral code" value={detail.user?.referral_code} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailItem label="Referred by user ID" value={detail.user?.referred_by} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailItem label="Created" value={formatDate(detail.user?.created_at)} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <DetailItem label="Updated" value={formatDate(detail.user?.updated_at)} />
                </Grid>
              </Grid>
              <Typography variant="subtitle1" fontWeight={600}>
                Wallet snapshot
              </Typography>
              {detail.wallet ? (
                <Grid container spacing={2}>
                  <Grid item xs={12} sm={6}>
                    <DetailItem label="Balances" value={detail.wallet.balances} />
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    <DetailItem label="Total deposited" value={detail.wallet.total_deposited} />
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    <DetailItem label="Total withdrawn" value={detail.wallet.total_withdrawn} />
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    <DetailItem label="Last updated" value={formatDate(detail.wallet.updated_at)} />
                  </Grid>
                </Grid>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  No wallet record returned.
                </Typography>
              )}
              <Typography variant="subtitle1" fontWeight={600}>
                Staking records ({Array.isArray(detail.stakes) ? detail.stakes.length : 0})
              </Typography>
              {Array.isArray(detail.stakes) && detail.stakes.length > 0 ? (
                detail.stakes.map((stake) => (
                  <Box key={stake.id} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                    <Grid container spacing={1.5}>
                      <Grid item xs={6} sm={3}>
                        <DetailItem label="Asset" value={stake.coin} />
                      </Grid>
                      <Grid item xs={6} sm={3}>
                        <DetailItem label="Type" value={stake.type} />
                      </Grid>
                      <Grid item xs={6} sm={3}>
                        <DetailItem label="Amount" value={stake.amount} />
                      </Grid>
                      <Grid item xs={6} sm={3}>
                        <DetailItem label="Status" value={stake.status} />
                      </Grid>
                      <Grid item xs={6} sm={3}>
                        <DetailItem label="APY" value={stake.apy} />
                      </Grid>
                      <Grid item xs={6} sm={3}>
                        <DetailItem label="Reward" value={stake.accumulated_reward} />
                      </Grid>
                      <Grid item xs={12} sm={6}>
                        <DetailItem label="Locked until" value={formatDate(stake.locked_until)} />
                      </Grid>
                    </Grid>
                  </Box>
                ))
              ) : (
                <Typography variant="body2" color="text.secondary">
                  No staking records returned.
                </Typography>
              )}
              <Alert severity="info">
                Read-only account view. This workspace does not change account status, balances, KYC decisions or
                staking positions.
              </Alert>
            </Stack>
          )}
        </DialogContent>
      </Dialog>
    </Page>
  );
}
