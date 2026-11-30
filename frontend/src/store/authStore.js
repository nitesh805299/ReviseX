import { create } from 'zustand';
import { api } from '../lib/api';

export const useAuthStore = create((set) => ({
  user: null,
  loading: true,
  initialized: false,
  authConfig: {
    googleEnabled: Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID),
    googleClientId: import.meta.env.VITE_GOOGLE_CLIENT_ID || null,
    emailVerificationRequired: true,
    emailDeliveryConfigured: true,
  },

  fetchAuthConfig: async () => {
    try {
      const { data } = await api.get('/auth/config');
      set({
        authConfig: {
          googleEnabled: Boolean(data.googleClientId || import.meta.env.VITE_GOOGLE_CLIENT_ID),
          googleClientId: data.googleClientId || import.meta.env.VITE_GOOGLE_CLIENT_ID || null,
          emailVerificationRequired: data.emailVerificationRequired !== false,
          emailDeliveryConfigured: data.emailDeliveryConfigured !== false,
        },
      });
    } catch {
      // Keep defaults on transient network failure
    }
  },

  init: async () => {
    const token = localStorage.getItem('revisex_token');
    if (!token) {
      set({ user: null, loading: false, initialized: true });
      return;
    }
    try {
      const { data } = await api.get('/auth/me');
      set({ user: data.user, loading: false, initialized: true });
    } catch {
      localStorage.removeItem('revisex_token');
      set({ user: null, loading: false, initialized: true });
    }
  },

  login: async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    localStorage.setItem('revisex_token', data.token);
    set({ user: data.user, loading: false, initialized: true });
    return data.user;
  },

  register: async (name, email, password) => {
    const { data } = await api.post('/auth/register', { name, email, password });
    if (data.token && data.user) {
      localStorage.setItem('revisex_token', data.token);
      set({ user: data.user, loading: false, initialized: true });
    }
    return data;
  },

  verifyEmail: async (payload) => {
    const { data } = await api.post('/auth/verify-email', payload);
    localStorage.setItem('revisex_token', data.token);
    set({ user: data.user, loading: false, initialized: true });
    return data.user;
  },

  resendVerification: async (email) => {
    const { data } = await api.post('/auth/resend-verification', { email });
    return data;
  },

  loginWithGoogle: async (credential) => {
    const { data } = await api.post('/auth/google', { credential });
    localStorage.setItem('revisex_token', data.token);
    set({ user: data.user, loading: false, initialized: true });
    return data.user;
  },

  updateProfile: async (payload) => {
    const { data } = await api.patch('/auth/me', payload);
    set({ user: data.user });
    return data.user;
  },

  logout: async () => {
    await api.post('/auth/logout').catch(() => {});
    localStorage.removeItem('revisex_token');
    set({ user: null });
  },
}));
