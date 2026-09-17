import {
  createContext, useContext, useState, useEffect, useCallback, useMemo,
} from 'react';
import api, { setTokens, clearTokens, getTokens, onAuthLost } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [branding, setBranding] = useState(null);
  const [loading, setLoading] = useState(true);

  const signOut = useCallback(async () => {
    const { refresh } = getTokens();
    try { await api.post('/auth/logout', { refreshToken: refresh }); } catch (e) { /* already gone */ }
    clearTokens();
    setUser(null);
  }, []);

  // A refresh that fails anywhere in the app lands here, so one expired
  // session does not leave half the screens showing stale data.
  useEffect(() => onAuthLost(() => {
    clearTokens();
    setUser(null);
  }), []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      api.get('/branding').then((b) => { if (!cancelled) setBranding(b); }).catch(() => {});

      const { access, refresh } = getTokens();
      if (!access && !refresh) {
        if (!cancelled) setLoading(false);
        return;
      }
      try {
        const me = await api.get('/auth/me');
        if (!cancelled) setUser(me);
      } catch (err) {
        clearTokens();
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, []);

  const signIn = useCallback(async (username, password) => {
    const data = await api.post('/auth/login', { username, password });
    setTokens(data);
    const me = await api.get('/auth/me');
    setUser(me);
    return me;
  }, []);

  const refreshUser = useCallback(async () => {
    const me = await api.get('/auth/me');
    setUser(me);
    return me;
  }, []);

  const value = useMemo(() => {
    const roles = user ? user.roles || [] : [];
    const permissions = user ? user.permissions || [] : [];
    const isSuper = roles.includes('super_admin');

    return {
      user,
      branding,
      loading,
      signIn,
      signOut,
      refreshUser,
      roles,
      permissions,
      isSuper,
      // super_admin passes every permission check, matching the server's bypass.
      can: (...needed) => isSuper || needed.some((p) => permissions.includes(p)),
      // Exact membership, deliberately WITHOUT the super_admin bypass: screens
      // use this to pick which view to render (student transcript vs results
      // grid), and a super admin is not a student. Use can() for access.
      hasRole: (...wanted) => wanted.some((r) => roles.includes(r)),
      // Which portal the person is looking at, in priority order.
      portal: (() => {
        if (roles.includes('student')) return 'student';
        if (roles.includes('guardian')) return 'guardian';
        if (isSuper || roles.includes('admin')) return 'admin';
        if (roles.includes('faculty') || roles.includes('hod')) return 'faculty';
        if (roles.includes('accountant')) return 'finance';
        if (roles.includes('librarian')) return 'library';
        if (roles.includes('hr')) return 'hr';
        if (roles.includes('exam_officer')) return 'exams';
        return 'admin';
      })(),
    };
  }, [user, branding, loading, signIn, signOut, refreshUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
