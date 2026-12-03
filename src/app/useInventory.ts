import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, type InventoryApi, type ListQuery, type ListResult } from '../api/contract';

export const REFRESH_INTERVAL_MS = 30_000;

export interface InventoryState {
  data: ListResult | null;
  loading: boolean;
  error: string | null;
  /** Re-fetches the current page now. */
  refresh: () => void;
}

/**
 * Loads one page of inventory for a query.
 *  - Responses that arrive out of order are discarded (latest request wins).
 *  - The page refreshes every 30 s while the tab is visible and when the tab
 *    becomes visible again; it does not poll a hidden tab.
 *  - On failure the last good result stays on screen with an error message.
 */
export function useInventory(api: InventoryApi, query: ListQuery): InventoryState {
  const [data, setData] = useState<ListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const sequence = useRef(0);
  const queryKey = JSON.stringify(query);

  const load = useCallback(async () => {
    const id = ++sequence.current;
    setLoading(true);
    try {
      const result = await api.listInventory(JSON.parse(queryKey) as ListQuery);
      if (id !== sequence.current) return;
      setData(result);
      setError(null);
    } catch (e) {
      if (id !== sequence.current) return;
      const requestId = e instanceof ApiError ? ` (reference ${e.requestId.slice(0, 8)})` : '';
      setError(`Couldn't refresh inventory${requestId}. Showing the last loaded results.`);
    } finally {
      if (id === sequence.current) setLoading(false);
    }
  }, [api, queryKey]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, REFRESH_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  const refresh = useCallback(() => void load(), [load]);
  return { data, loading, error, refresh };
}
