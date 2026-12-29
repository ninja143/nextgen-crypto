import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, FlatList, StyleSheet, ActivityIndicator } from 'react-native';
import http, { extractError } from '../api/client';
import { theme } from '../theme';

function parseBalances(balance) {
  if (!balance) return {};
  if (typeof balance.balances === 'object') return balance.balances;
  try {
    return JSON.parse(balance.balances || '{}');
  } catch {
    return {};
  }
}

export default function WalletScreen() {
  const [balance, setBalance] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchBalance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await http.get('/wallets/getBalance');
      setBalance(res.data.data?.balance);
    } catch (err) {
      setError(extractError(err, 'Failed to load balance'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBalance();
  }, [fetchBalance]);

  const coins = Object.entries(parseBalances(balance)).filter(([, v]) => Number(v) > 0);

  if (loading) {
    return (
      <View style={[styles.center]}>
        <ActivityIndicator size="large" color={theme.accent} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {error ? (
        <View style={[styles.card, { borderColor: theme.red }]}>
          <Text style={{ color: theme.red }}>{error}</Text>
        </View>
      ) : (
        <View style={styles.hero}>
          <Text style={styles.heroLabel}>WALLET BALANCE</Text>
          <Text style={styles.heroValue}>
            {coins.length
              ? coins.map(([c, v]) => `${Number(v).toLocaleString()} ${c}`).join('  ·  ')
              : 'No balances yet'}
          </Text>
        </View>
      )}

      {coins.length > 0 && (
        <FlatList
          style={{ marginTop: 16 }}
          contentContainerStyle={{ paddingHorizontal: 16 }}
          data={coins}
          keyExtractor={([c]) => c}
          renderItem={({ item: [coin, val] }) => (
            <View style={styles.card}>
              <Text style={styles.coin}>{coin}</Text>
              <Text style={styles.amount}>{Number(val).toLocaleString('en-US', { maximumFractionDigits: 8 })}</Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg, padding: 16 },
  center: { flex: 1, backgroundColor: theme.bg, alignItems: 'center', justifyContent: 'center' },
  hero: {
    backgroundColor: theme.card,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 14,
    padding: 20,
    marginBottom: 8,
  },
  heroLabel: { color: theme.sub, fontSize: 12, fontWeight: '600' },
  heroValue: { color: theme.text, fontSize: 18, fontWeight: '700', marginTop: 6 },
  card: {
    backgroundColor: theme.card,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  coin: { color: theme.text, fontWeight: '600', fontSize: 15 },
  amount: { color: theme.accent, fontWeight: '700', fontSize: 15 },
});
