import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Alert, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { theme } from '../theme';

export default function AuthScreen() {
  const { login, register, errorMessage } = useAuth();
  const [mode, setMode] = useState('login');
  const [accountName, setAccountName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      if (mode === 'login') await login(accountName, email, password);
      else await register(name, email, password, '');
    } catch (err) {
      Alert.alert('Error', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const field = {
    backgroundColor: theme.card,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 8,
    color: theme.text,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 12,
    fontSize: 15,
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: theme.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 26, fontWeight: '700', color: theme.text }}>NextGen Crypto</Text>
        <Text style={{ color: theme.sub, marginBottom: 24 }}>
          {mode === 'login' ? 'Sign in to your account' : 'Create your account'}
        </Text>

        {mode === 'login' ? (
          <TextInput
            placeholder="Account name or email"
            placeholderTextColor={theme.sub}
            value={accountName}
            onChangeText={setAccountName}
            autoCapitalize="none"
            style={field}
          />
        ) : (
          <>
            <TextInput
              placeholder="Full name"
              placeholderTextColor={theme.sub}
              value={name}
              onChangeText={setName}
              style={field}
            />
            <TextInput
              placeholder="Email"
              placeholderTextColor={theme.sub}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              style={field}
            />
          </>
        )}

        <TextInput
          placeholder="Password"
          placeholderTextColor={theme.sub}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          style={field}
        />

        <TouchableOpacity
          style={{
            backgroundColor: theme.accent,
            borderRadius: 8,
            paddingVertical: 14,
            alignItems: 'center',
            marginBottom: 16,
            opacity: busy ? 0.6 : 1,
          }}
          onPress={submit}
          disabled={busy}
        >
          <Text style={{ color: '#081018', fontWeight: '700', fontSize: 15 }}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setMode(mode === 'login' ? 'register' : 'login')}>
          <Text style={{ color: theme.accent, textAlign: 'center' }}>
            {mode === 'login' ? "Don't have an account? Register" : 'Already registered? Sign in'}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
