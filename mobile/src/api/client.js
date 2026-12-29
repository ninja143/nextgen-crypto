import axios from 'axios';
import * as SecureStore from 'expo-secure-store';

// Base URL: point at the API host. Override via EXPO_PUBLIC_API_BASE at build time.
const BASE =
  (typeof process !== 'undefined' && process.env && process.env.EXPO_PUBLIC_API_BASE) ||
  'http://localhost:5001';

const http = axios.create({
  baseURL: `${BASE}/api/v1`,
  timeout: 15000,
});

export const TOKEN_KEY = 'ngc_token';
export const USER_KEY = 'ngc_user';

http.interceptors.request.use(async (config) => {
  const token = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

http.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response && err.response.status === 401) {
      SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
      SecureStore.deleteItemAsync(USER_KEY).catch(() => {});
    }
    return Promise.reject(err);
  }
);

export default http;
export { BASE };

export function extractError(err, fallback = 'Something went wrong') {
  return err?.response?.data?.message?.error || fallback;
}
