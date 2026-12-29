import React, { useEffect, useRef, useState, useCallback } from 'react';
import { View, Text, FlatList, StyleSheet, TouchableOpacity } from 'react-native';
import { io } from 'socket.io-client';
import http, { BASE } from '../api/client';
import { theme, pairs } from '../theme';

function initialQuotes() {
  return Object.fromEntries(pairs.map((p) => [p, null]));
}

export default function MarketsScreen({ navigation }) {
  const [quotes, setQuotes] = useState(initialQuotes);
  const [live, setLive] = useState(false);
  const socketRef = useRef(null);

  const fetchQuotes = useCallback(async () => {
    try {
      const res = await http.get('/markets/quotes');
      const map = initialQuotes();
      (res.data.data?.quotes || []).forEach((q) => {
        map[q.pair] = q.price;
      });
      setQuotes(map);
    } catch {}
  }, []);

  useEffect(() => {
    fetchQuotes();
    const refresh = setInterval(fetchQuotes, 5000);

    const socket = io(`${BASE.replace('http', 'ws')}/prices`, {
      transports: ['websocket', 'polling'],
      path: '/socket.io',
    });
    socketRef.current = socket;
    socket.on('tick', (ticks) => {
      setLive(true);
      setQuotes((prev) => {
        const next = { ...prev };
        ticks.forEach((t) => {
          next[t.pair] = t.price;
        });
        return next;
      });
    });
    socket.on('connect_error', () => setLive(false));

    return () => {
      clearInterval(refresh);
      socket.disconnect();
    };
  }, [fetchQuotes]);

  const fmt = (v) => (v === null ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }));

  const renderRow = ({ item }) => {
    const price = quotes[item];
    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => navigation.navigate('Trade', { pair: item })}
        activeOpacity={0.8}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View>
            <Text style={styles.pair}>{item}</Text>
            <Text style={styles.price}>{fmt(price)} USDT</Text>
          </View>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#081018', fontWeight: '700' }}>↗</Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Markets</Text>
        <View style={[styles.liveChip, { backgroundColor: live ? theme.green : theme.warn }]}>
          <Text style={{ color: '#081018', fontSize: 11, fontWeight: '700' }}>{live ? 'LIVE' : 'SYNC'}</Text>
        </View>
      </View>
      <FlatList
        data={pairs}
        keyExtractor={(k) => k}
        renderItem={renderRow}
        contentContainerStyle={{ padding: 16 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomColor: theme.border, borderBottomWidth: 1 },
  title: { fontSize: 20, fontWeight: '700', color: theme.text },
  liveChip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  card: { backgroundColor: theme.card, borderColor: theme.border, borderWidth: 1, borderRadius: 12, padding: 16, marginBottom: 12 },
  pair: { fontSize: 15, fontWeight: '600', color: theme.text },
  price: { fontSize: 20, fontWeight: '700', color: theme.accent, marginTop: 2 },
});
