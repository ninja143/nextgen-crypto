import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, ActivityIndicator, Alert, Switch } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import http, { extractError } from '../api/client';
import { theme } from '../theme';

const APP_VERSION = '1.0.0';

export default function SecurityScreen() {
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(null);
  const [devices, setDevices] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const refreshDevices = useCallback(async () => {
    try {
      const res = await http.get('/mobile/devices');
      setDevices(res.data.data?.devices || []);
    } catch (err) {
      Alert.alert('Error', extractError(err, 'Failed to load devices'));
    }
  }, []);

  const registerDevice = useCallback(async () => {
    setBusy(true);
    try {
      const channelId = await Notifications.getNotificationChannelAsync();
      let token = null;
      if (channelId) {
        const { data } = await Notifications.getDevicePushTokenAsync();
        token = data;
      }
      const deviceToken = token || `ngc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await http.post('/mobile/devices', {
        deviceToken,
        platform: Platform.OS,
        deviceModel: Device.modelUid ? `${Platform.OS}:${Device.modelUid}` : undefined,
        appVersion: APP_VERSION,
        biometricEnabled,
      });
      await refreshDevices();
      Alert.alert('Registered', `Device ${res.data.data?.device?.id ?? ''} registered`);
    } catch (err) {
      Alert.alert('Error', extractError(err, 'Registration failed'));
    } finally {
      setBusy(false);
    }
  }, [biometricEnabled, refreshDevices]);

  const refreshNotifications = useCallback(async () => {
    try {
      const res = await http.get('/mobile/notifications');
      setNotifications(res.data.data?.notifications || []);
    } catch (err) {
      Alert.alert('Error', extractError(err, 'Failed to load notifications'));
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const status = await LocalAuthentication.hasHardwareAsync();
        setBiometricAvailable(status);
        if (status) {
          const can = await LocalAuthentication.isEnrolledAsync();
          if (can) setBiometricEnabled(true);
        }
      } catch {
        setBiometricAvailable(false);
      }
      await Promise.all([refreshDevices(), refreshNotifications()]);
      setLoading(false);
    })();
  }, [refreshDevices, refreshNotifications]);

  const toggleBiometric = async (value) => {
    if (value) {
      try {
        await LocalAuthentication.authenticate({ promptMessage: 'Confirm with biometrics' });
      } catch {
        Alert.alert('Biometric unlock failed');
        return;
      }
    }
    setBiometricEnabled(value);
    try {
      await http.post('/mobile/devices', {
        deviceToken: `biometric-sync-${Date.now()}`,
        platform: Platform.OS,
        appVersion: APP_VERSION,
        biometricEnabled: value,
      });
    } catch {
      // best-effort sync; the local toggle still reflects intent
    }
  };

  const removeDevice = async (id) => {
    try {
      await http.delete(`/mobile/devices/${id}`);
      await refreshDevices();
    } catch (err) {
      Alert.alert('Error', extractError(err, 'Removal failed'));
    }
  };

  const markRead = async (id) => {
    try {
      await http.patch(`/mobile/notifications/${id}`);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch (err) {
      Alert.alert('Error', extractError(err, 'Could not mark as read'));
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Security</Text>

      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Biometric unlock</Text>
            <Text style={styles.cardSub}>
              {biometricAvailable === false
                ? 'No biometric hardware detected'
                : biometricEnabled
                ? 'Unlocked by fingerprint / face'
                : 'Unlock with password instead'}
            </Text>
          </View>
          <Switch
            value={biometricEnabled}
            onValueChange={toggleBiometric}
            disabled={biometricAvailable === false}
            trackColor={{ true: theme.accent, false: theme.border }}
            thumbColor={theme.text}
          />
        </View>
      </View>

      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={styles.cardTitle}>Push devices</Text>
          <TouchableOpacity style={[styles.smallBtn, busy && { opacity: 0.5 }]} onPress={registerDevice} disabled={busy}>
            <Text style={styles.smallBtnText}>{busy ? 'Saving…' : 'Register this device'}</Text>
          </TouchableOpacity>
        </View>
        {devices.length === 0 ? (
          <Text style={styles.empty}>No registered devices</Text>
        ) : (
          devices.map((d) => (
            <View key={d.id} style={styles.deviceRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.deviceMain}>
                  {d.platform === 'ios' ? 'iOS' : 'Android'} · {d.device_model || 'unknown model'}
                </Text>
                <Text style={styles.cardSub}>
                  v{d.app_version || '?'} · biometric {d.biometric_enabled ? 'on' : 'off'} · push {d.push_subscribed ? 'on' : 'off'}
                </Text>
              </View>
              <TouchableOpacity style={styles.removeBtn} onPress={() => removeDevice(d.id)}>
                <Text style={styles.removeText}>Remove</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Notifications</Text>
        {notifications.length === 0 ? (
          <Text style={styles.empty}>Nothing yet</Text>
        ) : (
          notifications.map((n) => (
            <TouchableOpacity key={n.id} style={styles.notifRow} onPress={() => !n.read && markRead(n.id)}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.notifTitle, !n.read && { fontWeight: '700' }]}>{n.title}</Text>
                <Text style={styles.cardSub} numberOfLines={2}>{n.body}</Text>
              </View>
              {!n.read && <View style={styles.dot} />}
            </TouchableOpacity>
          ))
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg, padding: 16 },
  center: { flex: 1, backgroundColor: theme.bg, alignItems: 'center', justifyContent: 'center' },
  title: { color: theme.text, fontSize: 24, fontWeight: '700', marginBottom: 16 },
  card: {
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
  },
  cardTitle: { color: theme.text, fontSize: 15, fontWeight: '700' },
  cardSub: { color: theme.sub, fontSize: 12, marginTop: 2 },
  smallBtn: {
    backgroundColor: theme.accent,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  smallBtnText: { color: theme.bg, fontSize: 12, fontWeight: '700' },
  empty: { color: theme.sub, fontSize: 13, marginTop: 10 },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.border,
  },
  deviceMain: { color: theme.text, fontSize: 13, fontWeight: '600' },
  removeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(244,91,105,0.15)',
  },
  removeText: { color: theme.red, fontSize: 12, fontWeight: '600' },
  notifRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.border,
  },
  notifTitle: { color: theme.text, fontSize: 13 },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.accent,
    marginLeft: 8,
  },
});
