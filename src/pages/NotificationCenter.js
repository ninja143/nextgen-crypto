import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Divider,
  IconButton,
  Stack,
  Tooltip,
  Typography
} from '@mui/material';
import { Icon } from '@iconify/react';
import axios from '../utils/axios';
import Page from '../components/Page';

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

const notificationTone = (type) => {
  const value = String(type || '').toLowerCase();
  if (value.includes('security') || value.includes('risk')) return 'warning';
  if (value.includes('success') || value.includes('complete')) return 'success';
  if (value.includes('error') || value.includes('failed')) return 'error';
  return 'info';
};

export default function NotificationCenter() {
  const [notifications, setNotifications] = useState([]);
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [errors, setErrors] = useState([]);

  const refresh = useCallback(async (background = false) => {
    if (background) setRefreshing(true);
    else setLoading(true);

    const results = await Promise.allSettled([
      axios.get('/api/v1/mobile/notifications'),
      axios.get('/api/v1/mobile/devices')
    ]);
    const nextErrors = [];

    if (results[0].status === 'fulfilled') {
      setNotifications(results[0].value?.data?.data?.notifications || []);
    } else {
      nextErrors.push('Notifications');
    }

    if (results[1].status === 'fulfilled') {
      setDevices(results[1].value?.data?.data?.devices || []);
    } else {
      nextErrors.push('Registered devices');
    }

    setErrors(nextErrors);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const markAsRead = async (notification) => {
    if (notification.read) return;
    setBusyId(`notification-${notification.id}`);
    try {
      await axios.patch(`/api/v1/mobile/notifications/${notification.id}`);
      setNotifications((current) =>
        current.map((item) => (item.id === notification.id ? { ...item, read: true } : item))
      );
    } catch {
      setErrors((current) =>
        current.includes('Could not update notification')
          ? current
          : [...current, 'Could not update notification']
      );
    } finally {
      setBusyId(null);
    }
  };

  const removeDevice = async (device) => {
    const label = device.device_model || device.platform || 'this device';
    if (!window.confirm(`Remove ${label} from your registered devices?`)) return;
    setBusyId(`device-${device.id}`);
    try {
      await axios.delete(`/api/v1/mobile/devices/${device.id}`);
      setDevices((current) => current.filter((item) => item.id !== device.id));
    } catch {
      setErrors((current) =>
        current.includes('Could not remove device')
          ? current
          : [...current, 'Could not remove device']
      );
    } finally {
      setBusyId(null);
    }
  };

  const unreadCount = notifications.filter((item) => !item.read).length;

  return (
    <Page title="Notifications & Devices | NextGen Crypto">
      <Container maxWidth="lg">
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          justifyContent="space-between"
          alignItems={{ sm: 'center' }}
          spacing={2}
          sx={{ mb: 3 }}
        >
          <Box>
            <Typography variant="h3" component="h1" sx={{ fontSize: { xs: '1.65rem', md: '2rem' } }}>
              Notifications & devices
            </Typography>
            <Typography color="text.secondary" sx={{ mt: 0.75 }}>
              Review account notifications and manage registered mobile devices.
            </Typography>
          </Box>
          <Button
            variant="outlined"
            onClick={() => refresh(true)}
            disabled={refreshing}
            startIcon={<Icon icon="carbon:renew" />}
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </Button>
        </Stack>

        {errors.length > 0 && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            Some information could not be loaded or updated: {errors.join(', ')}.
          </Alert>
        )}

        <Stack spacing={3}>
          <Card>
            <CardContent>
              <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
                <Box>
                  <Typography variant="h6">Notification inbox</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Account and mobile notifications delivered to your inbox.
                  </Typography>
                </Box>
                <Chip color={unreadCount ? 'primary' : 'default'} label={`${unreadCount} unread`} />
              </Stack>
              {loading && (
                <Typography color="text.secondary" sx={{ py: 3 }}>
                  Loading notifications…
                </Typography>
              )}
              {!loading && notifications.length === 0 && (
                <Box sx={{ py: 4, textAlign: 'center' }}>
                  <Icon icon="carbon:notification" width="32" />
                  <Typography sx={{ mt: 1 }}>No notifications yet</Typography>
                  <Typography variant="body2" color="text.secondary">
                    New account notifications will appear here.
                  </Typography>
                </Box>
              )}
              {!loading && notifications.length > 0 && (
                <Stack divider={<Divider flexItem />} spacing={0}>
                  {notifications.map((item) => (
                    <Stack
                      key={item.id}
                      direction={{ xs: 'column', sm: 'row' }}
                      alignItems={{ sm: 'center' }}
                      justifyContent="space-between"
                      spacing={1.5}
                      sx={{ py: 2 }}
                    >
                      <Stack direction="row" spacing={1.5} alignItems="flex-start" sx={{ minWidth: 0 }}>
                        <Icon
                          icon={item.read ? 'carbon:notification' : 'carbon:notification-new'}
                          width="22"
                          style={{ marginTop: 3, flexShrink: 0 }}
                        />
                        <Box sx={{ minWidth: 0 }}>
                          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                            <Typography variant="subtitle2">{item.title}</Typography>
                            <Chip
                              size="small"
                              variant="outlined"
                              color={notificationTone(item.ntype)}
                              label={item.ntype || 'Info'}
                            />
                            {!item.read && <Chip size="small" color="primary" label="Unread" />}
                          </Stack>
                          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>
                            {item.body || 'No additional details.'}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {formatDate(item.created_at)}
                          </Typography>
                        </Box>
                      </Stack>
                      {!item.read && (
                        <Tooltip title="Mark as read">
                          <span>
                            <IconButton
                              aria-label={`Mark notification ${item.id} as read`}
                              onClick={() => markAsRead(item)}
                              disabled={busyId === `notification-${item.id}`}
                              color="primary"
                            >
                              <Icon icon="carbon:checkmark" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      )}
                    </Stack>
                  ))}
                </Stack>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent>
              <Typography variant="h6">Registered devices</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Devices currently associated with your account. Removing a device revokes its registration.
              </Typography>
              {loading && (
                <Typography color="text.secondary" sx={{ py: 3 }}>
                  Loading registered devices…
                </Typography>
              )}
              {!loading && devices.length === 0 && (
                <Box sx={{ py: 4, textAlign: 'center' }}>
                  <Icon icon="carbon:devices" width="32" />
                  <Typography sx={{ mt: 1 }}>No registered devices</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Devices will appear here after they are registered with your account.
                  </Typography>
                </Box>
              )}
              {!loading && devices.length > 0 && (
                <Stack divider={<Divider flexItem />} spacing={0}>
                  {devices.map((device) => (
                    <Stack
                      key={device.id}
                      direction={{ xs: 'column', sm: 'row' }}
                      justifyContent="space-between"
                      alignItems={{ sm: 'center' }}
                      spacing={1.5}
                      sx={{ py: 2 }}
                    >
                      <Stack direction="row" spacing={1.5} alignItems="center">
                        <Icon icon="carbon:mobile" width="26" />
                        <Box>
                          <Typography variant="subtitle2">
                            {device.device_model || `${String(device.platform || 'Mobile').toUpperCase()} device`}
                          </Typography>
                          <Typography variant="body2" color="text.secondary">
                            {String(device.platform || 'Unknown platform').toUpperCase()}
                            {device.app_version ? ` · App ${device.app_version}` : ''}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            Last seen: {formatDate(device.last_seen_at)}
                          </Typography>
                        </Box>
                      </Stack>
                      <Stack direction="row" spacing={1} alignItems="center">
                        <Chip
                          size="small"
                          color={device.push_subscribed ? 'success' : 'default'}
                          label={device.push_subscribed ? 'Push enabled' : 'Push disabled'}
                        />
                        <Chip
                          size="small"
                          variant="outlined"
                          label={device.biometric_enabled ? 'Biometric enabled' : 'Biometric unavailable'}
                        />
                        <Tooltip title="Remove registered device">
                          <span>
                            <IconButton
                              aria-label={`Remove device ${device.id}`}
                              color="error"
                              onClick={() => removeDevice(device)}
                              disabled={busyId === `device-${device.id}`}
                            >
                              <Icon icon="carbon:trash-can" />
                            </IconButton>
                          </span>
                        </Tooltip>
                      </Stack>
                    </Stack>
                  ))}
                </Stack>
              )}
            </CardContent>
          </Card>
        </Stack>
      </Container>
    </Page>
  );
}
