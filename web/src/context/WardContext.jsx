import {
  createContext, useContext, useEffect, useMemo, useState,
} from 'react';
import { useAuth } from './AuthContext';
import api from '../lib/api';
import { useLocalState } from '../lib/hooks';

// A parent with more than one child picks which child they are looking at.
// Guardian-facing screens add `wardQuery` to their requests; the server checks
// that the child really is theirs, so this is navigation, not access control.
const WardContext = createContext({
  wards: [], wardId: null, setWardId: () => {}, wardQuery: {}, ward: null,
});

export function WardProvider({ children }) {
  const { user, hasRole } = useAuth();
  const isGuardian = !!user && hasRole('guardian');
  const [wards, setWards] = useState([]);
  const [wardId, setWardId] = useLocalState('aco.ward', null);

  useEffect(() => {
    if (!isGuardian) {
      setWards([]);
      return;
    }
    api.get('/people/my-wards')
      .then((rows) => {
        setWards(rows);
        if (rows.length && !rows.some((w) => w.id === wardId)) setWardId(rows[0].id);
      })
      .catch(() => setWards([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGuardian, user && user.id]);

  const value = useMemo(() => ({
    wards,
    wardId: isGuardian ? wardId : null,
    setWardId,
    wardQuery: isGuardian && wardId ? { student_id: wardId } : {},
    ward: wards.find((w) => w.id === wardId) || null,
  }), [wards, wardId, isGuardian, setWardId]);

  return <WardContext.Provider value={value}>{children}</WardContext.Provider>;
}

export const useWard = () => useContext(WardContext);
