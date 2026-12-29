import React from 'react';
import { View, ActivityIndicator, SafeAreaView } from 'react-native';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from './src/auth/AuthContext';
import { theme } from './src/theme';
import AuthScreen from './src/screens/AuthScreen';
import MarketsScreen from './src/screens/MarketsScreen';
import WalletScreen from './src/screens/WalletScreen';
import TradeScreen from './src/screens/TradeScreen';
import SecurityScreen from './src/screens/SecurityScreen';

const Stack = createNativeStackNavigator();

const navTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: theme.bg, card: theme.card, text: theme.text },
};

function MainStack() {
  return (
    <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: theme.bg }, headerTintColor: theme.text, headerTitleStyle: { color: theme.text, fontWeight: '700' } }}>
      <Stack.Screen name="Markets" component={MarketsScreen} />
      <Stack.Screen name="Wallet" component={WalletScreen} options={{ title: 'Wallet' }} />
      <Stack.Screen name="Trade" component={TradeScreen} options={{ title: 'Trade' }} />
      <Stack.Screen name="Security" component={SecurityScreen} options={{ title: 'Security' }} />
    </Stack.Navigator>
  );
}

function Root() {
  const { booted, token } = useAuth();

  if (!booted) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={theme.accent} />
      </SafeAreaView>
    );
  }

  return (
    <NavigationContainer theme={navTheme}>
      <StatusBar style="light" />
      {token ? <MainStack /> : <Stack.Navigator><Stack.Screen name="Auth" component={AuthScreen} options={{ headerShown: false }} /></Stack.Navigator>}
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Root />
    </AuthProvider>
  );
}
