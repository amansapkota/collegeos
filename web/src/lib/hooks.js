import { useState, useEffect, useCallback, useRef } from 'react';
import api from './api';

// Fetch-on-mount with refetch, cancellation and an error surface. Deliberately
// small: the app has no server-state library, and every list screen wants the
// same four things.
export function useFetch(path, query, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const queryRef = useRef(query);
  queryRef.current = query;

  useEffect(() => {
    if (!path) { setLoading(false); return undefined; }
    const controller = new AbortController();
    let cancelled = false;

    setLoading(true);
    api.get(path, queryRef.current, { signal: controller.signal })
      .then((result) => { if (!cancelled) { setData(result); setError(null); } })
      .catch((err) => {
        if (cancelled || err.name === 'AbortError') return;
        setError(err);
      })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);

  const refetch = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, refetch, setData };
}

// Standard list state: page, search term and filters, with the search debounced
// so typing does not fire a request per keystroke.
export function useList(path, initialFilters = {}) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [filters, setFilters] = useState(initialFilters);

  useEffect(() => {
    const id = setTimeout(() => { setDebouncedQ(q); setPage(1); }, 300);
    return () => clearTimeout(id);
  }, [q]);

  const query = { page, q: debouncedQ, ...filters };
  const state = useFetch(path, query, [page, debouncedQ, JSON.stringify(filters)]);

  const setFilter = useCallback((key, value) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  }, []);

  return {
    ...state,
    rows: (state.data && state.data.data) || [],
    total: (state.data && state.data.total) || 0,
    page,
    setPage,
    limit: (state.data && state.data.limit) || 25,
    q,
    setQ,
    filters,
    setFilter,
    setFilters,
  };
}

export function useDebounced(value, delay = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return v;
}

// Persisted UI preference (theme, sidebar state). Never used for anything the
// server must know about.
export function useLocalState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : JSON.parse(raw);
    } catch (e) { return initial; }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
  }, [key, value]);
  return [value, setValue];
}
