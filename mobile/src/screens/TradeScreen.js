import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, TextInput, FlatList, StyleSheet, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import http, { extractError } from '../api/client';
import { theme, pairs, orderTypes } from '../theme';

export default function TradeScreen({ navigation, route }) {
  const [pair, setPair] = useState(route.params?.pair || pairs[0]);
  const [side, setSide] = useState('buy');
  const [type, setType] = useState('market');
  const [price, setPrice] = useState('');
  const [amount, setAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [orders, setOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(true);

  const loadOrders = useCallback(async () => {
    try {
      const res = await http.get('/orders', { params: { status: 'PENDING' } });
      setOrders(res.data.data?.orders || []);
    } catch (err) {
      setOrders([]);
      Alert.alert('Error', extractError(err, 'Failed to load orders'));
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const needsPrice = type !== 'market';

  const submitOrder = async () => {
    if (!amount || Number(amount) <= 0) {
      Alert.alert('Error', 'Enter a valid amount');
      return;
    }
    if (needsPrice && (!price || Number(price) <= 0)) {
      Alert.alert('Error', 'Enter a valid price');
      return;
    }
    setSubmitting(true);
    try {
      const res = await http.post('/orders', {
        pair,
        side,
        type,
        price: needsPrice ? Number(price) : null,
        amount: Number(amount),
      });
      const o = res.data.data;
      setOrders((prev) => [o, ...prev]);
      setAmount('');
      setPrice('');
      Alert.alert('Order submitted', `${o.status} — ${o.pair} #${o.id}`);
    } catch (err) {
      Alert.alert('Error', extractError(err, 'Order failed'));
    } finally {
      setSubmitting(false);
    }
  };

  const cancelOrder = async (id) => {
    try {
      await http.delete(`/orders/${id}`);
      setOrders((prev) => prev.filter((o) => o.id !== id));
    } catch (err) {
      Alert.alert('Error', extractError(err, 'Cancel failed'));
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Trade</Text>

      <View style={styles.pairRow}>
        {pairs.map((p) => (
          <TouchableOpacity
            key={p}
            style={[styles.pairChip, p === pair && styles.pairChipActive]}
            onPress={() => setPair(p)}
          >
            <Text style={[styles.pairChipText, p === pair && { color: theme.bg }]}>{p}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.sideRow}>
        {['buy', 'sell'].map((s) => (
          <TouchableOpacity
            key={s}
            style={[styles.sideBtn, side === s && (s === 'buy' ? styles.buyActive : styles.sellActive)]}
            onPress={() => setSide(s)}
          >
            <Text style={[styles.sideBtnText, side === s && { color: theme.bg, fontWeight: '700' }]}>
              {s === 'buy' ? 'BUY' : 'SELL'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.typeRow}>
        <Text style={styles.label}>Type</Text>
        {orderTypes.map((t) => (
          <TouchableOpacity key={t} style={[styles.typeChip, type === t && styles.typeChipActive]} onPress={() => setType(t)}>
            <Text style={[styles.typeChipText, type === t && { color: theme.bg }]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.fieldRow}>
        <View style={styles.field}>
          <Text style={styles.label}>Price {needsPrice ? '' : '(market)'}</Text>
          <TextInput
            style={styles.input}
            value={price}
            onChangeText={setPrice}
            placeholder={needsPrice ? '0.00' : '—'}
            placeholderTextColor={theme.sub}
            keyboardType="numeric"
            editable={needsPrice}
          />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Amount</Text>
          <TextInput
            style={styles.input}
            value={amount}
            onChangeText={setAmount}
            placeholder="0.00"
            placeholderTextColor={theme.sub}
            keyboardType="numeric"
          />
        </View>
      </View>

      <TouchableOpacity style={[styles.submitBtn, submitting && { opacity: 0.5 }]} onPress={submitOrder} disabled={submitting}>
        {submitting ? <ActivityIndicator color={theme.bg} /> : <Text style={styles.submitBtnText}>Place Order</Text>}
      </TouchableOpacity>

      <Text style={styles.sectionTitle}>Open orders</Text>
      {loadingOrders ? (
        <ActivityIndicator style={{ marginTop: 16 }} color={theme.accent} />
      ) : orders.length === 0 ? (
        <Text style={styles.empty}>No open orders</Text>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(o) => String(o.id)}
          style={styles.list}
          ListHeaderComponent={<Text style={styles.subText}>Tap an order to cancel</Text>}
          renderItem={({ item }) => (
            <TouchableOpacity style={styles.orderRow} onLongPress={() => cancelOrder(item.id)}>
              <View style={{ flex: 1 }}>
                <Text style={styles.orderMain}>
                  {String(item.side).toUpperCase()} {item.amount} {item.pair}
                </Text>
                <Text style={styles.orderSub}>
                  {item.type}
                  {item.price ? ` @ ${item.price}` : ''} · {item.status}
                </Text>
              </View>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => cancelOrder(item.id)}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg, padding: 16 },
  title: { color: theme.text, fontSize: 24, fontWeight: '700', marginBottom: 16 },
  pairRow: { flexDirection: 'row', marginBottom: 16, gap: 8 },
  pairChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
  },
  pairChipActive: { backgroundColor: theme.accent, borderColor: theme.accent },
  pairChipText: { color: theme.text, fontSize: 13, fontWeight: '600' },
  sideRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  sideBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
  },
  buyActive: { backgroundColor: theme.green, borderColor: theme.green },
  sellActive: { backgroundColor: theme.red, borderColor: theme.red },
  sideBtnText: { color: theme.text, fontSize: 15 },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 16 },
  label: { color: theme.sub, fontSize: 12, marginBottom: 6, textTransform: 'uppercase' },
  typeChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
  },
  typeChipActive: { backgroundColor: theme.accent, borderColor: theme.accent },
  typeChipText: { color: theme.text, fontSize: 12 },
  fieldRow: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  field: { flex: 1 },
  input: {
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    color: theme.text,
    padding: 12,
    fontSize: 15,
  },
  submitBtn: {
    backgroundColor: theme.accent,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 24,
  },
  submitBtnText: { color: theme.bg, fontSize: 16, fontWeight: '700' },
  sectionTitle: { color: theme.text, fontSize: 17, fontWeight: '700', marginBottom: 8 },
  subText: { color: theme.sub, fontSize: 12, marginBottom: 8 },
  empty: { color: theme.sub, fontSize: 14, marginTop: 8 },
  list: { marginTop: 4 },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  orderMain: { color: theme.text, fontSize: 14, fontWeight: '600' },
  orderSub: { color: theme.sub, fontSize: 12, marginTop: 2 },
  cancelBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(244,91,105,0.15)',
  },
  cancelText: { color: theme.red, fontSize: 12, fontWeight: '600' },
});
