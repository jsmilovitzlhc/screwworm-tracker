import { useState, useEffect, useMemo } from 'react';
import fallbackData from '../data/cases.json';
import { isActive, isCounted } from '../../api/_lib/case-status.js';

export default function useCaseData() {
  const [data, setData] = useState(fallbackData);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/cases');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!cancelled) setData(json);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Every headline number is derived here, once, because it is published from four layouts and a
  // widget. Each used to filter `confirmedCases` itself, so marking a case withdrawn in the DB
  // corrected the active count everywhere and left all five total counts an inflated 249.
  //
  // `data.confirmedCases` stays the full set -- the maps and the timeline show withdrawn cases on
  // purpose, flagged. Anything that counts should use these.
  const countedCases = useMemo(() => data.confirmedCases.filter(isCounted), [data]);
  const activeCases = useMemo(() => countedCases.filter(isActive), [countedCases]);
  const states = useMemo(() => [...new Set(countedCases.map(c => c.state))], [countedCases]);
  const species = useMemo(() => [...new Set(countedCases.map(c => c.species))], [countedCases]);

  return { data, loading, error, countedCases, activeCases, states, species };
}
