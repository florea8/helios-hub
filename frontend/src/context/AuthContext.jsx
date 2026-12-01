/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect } from 'react';
import api from '../services/api';

const AuthContext = createContext();

export const useAuth = () => {
  return useContext(AuthContext);
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const decodeToken = (token) => {
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      return {
        id: payload.id,
        role: payload.role
      };
    } catch {
      return null;
    }
  };

  const fetchUserProfile = async () => {
    try {
      const res = await api.get('/api/auth/profile');
      return res.data;
    } catch (err) {
      console.error('Failed to fetch user profile:', err);
      return null;
    }
  };

  // A 401 on a request that carried a token means the session is over (expired, or the account is gone).
  // Signing out sends the person to the login page instead of leaving them on pages that all fail.
  // A request sent with an older token says nothing about this session: the password was changed meanwhile.
  useEffect(() => {
    const id = api.interceptors.response.use(
      (res) => res,
      (err) => {
        const token = localStorage.getItem('token');
        if (err.response?.status === 401 && token && err.config?.headers?.Authorization === `Bearer ${token}`) {
          localStorage.removeItem('token');
          setUser(null);
        }
        return Promise.reject(err);
      }
    );
    return () => api.interceptors.response.eject(id);
  }, []);

  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem('token');
      if (token) {
        const decoded = decodeToken(token);
        if (decoded) {
          const profile = await fetchUserProfile();
          // Gone means the server rejected the token and the interceptor signed out.
          if (localStorage.getItem('token')) setUser({ token, ...decoded, ...profile });
        } else {
          localStorage.removeItem('token');
        }
      }
      setLoading(false);
    };
    initAuth();
  }, []);

  // Changing the password in another tab replaces the token; take it over so live updates reconnect here too.
  useEffect(() => {
    const onStorage = ({ key, newValue }) => {
      if (key !== 'token' || !newValue) return;
      setUser((prev) => (prev && decodeToken(newValue)?.id === prev.id ? { ...prev, token: newValue } : prev));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const login = async (token) => {
    localStorage.setItem('token', token);
    const decoded = decodeToken(token);
    const profile = await fetchUserProfile();
    if (profile) {
      setUser({ token, ...decoded, ...profile });
    } else {
      setUser(decoded ? { token, ...decoded } : { token });
    }
  };

  const logout = () => {
    localStorage.removeItem('token');
    setUser(null);
  };

  const updateUser = (updates) => {
    setUser(prev => ({ ...prev, ...updates }));
  };

  const value = {
    user,
    login,
    logout,
    loading,
    updateUser,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};