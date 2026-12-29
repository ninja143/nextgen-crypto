import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import * as SecureStore from 'expo-secure-store';
import http, { TOKEN_KEY, USER_KEY, extractError } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const t = await SecureStore.getItemAsync(TOKEN_KEY);
        if (t) {
          setToken(t);
          const u = await SecureStore.getItemAsync(USER_KEY);
          if (u) setUser(JSON.parse(u));
        }
      } catch {}
      setBooted(true);
    })();
  }, []);

  const persist = useCallback(async (t, u) => {
    await SecureStore.setItemAsync(TOKEN_KEY, t);
    if (u) await SecureStore.setItemAsync(USER_KEY, JSON.stringify(u));
    setToken(t);
    setUser(u);
  }, []);

  const login = useCallback(
    async (accountName, email, password) => {
      const res = await http.post('/users/login', { accountName, email, password });
      await persist(res.data.token, res.data.data.user);
      return res.data.data.user;
    },
    [persist]
  );

  const register = useCallback(
    async (name, email, password, referralCode) => {
      const res = await http.post('/users/register', { name, email, password, referral_code: referralCode });
      await persist(res.data.token, res.data.data.user);
      return res.data.data.user;
    },
    [persist]
  );

  const logout = useCallback(async () => {
    try {
      await http.get('/users/logout');
    } catch {}
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
    await SecureStore.deleteItemAsync(USER_KEY).catch(() => {});
    setToken(null);
    setUser(null);
  }, []);

  const errorMessage = (err) => extractError(err);

  return (
    <AuthContext.Provider value={{ token, user, booted, login, register, logout, errorMessage }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
