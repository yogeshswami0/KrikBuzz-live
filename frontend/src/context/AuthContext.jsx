import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getStoredToken()));

  useEffect(() => {
    let active = true;
    const verify = async () => {
      if (!token) {
        setUser(null);
        setLoading(false);
        return;
      }
      try {
        const data = await apiRequest('/api/auth/me', { token });
        if (active) setUser(data.user);
      } catch (err) {
        if (active && err.status === 401) {
          setStoredToken('');
          setToken('');
          setUser(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    verify();
    return () => {
      active = false;
    };
  }, [token]);

  const login = useCallback(async (email, password) => {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email, password },
      token: '',
    });
    setStoredToken(data.token);
    setToken(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const signup = useCallback(async (name, email, password, adminCode = '') => {
    const body = { name, email, password };
    if (adminCode && adminCode.trim()) {
      body.adminCode = adminCode.trim();
    }
    const data = await apiRequest('/api/auth/signup', {
      method: 'POST',
      body,
      token: '',
    });
    setStoredToken(data.token);
    setToken(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    const currentToken = getStoredToken();
    if (currentToken) {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST', token: currentToken });
      } catch {
        // Always clear local session even if server is offline
      }
    }
    setStoredToken('');
    setToken('');
    setUser(null);
  }, []);

  const updateProfileName = useCallback(async (name) => {
    const data = await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      body: { name },
    });
    setUser(data.user);
    return data.user;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        login,
        signup,
        logout,
        updateProfileName,
        isAdmin: user?.role === 'admin',
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
