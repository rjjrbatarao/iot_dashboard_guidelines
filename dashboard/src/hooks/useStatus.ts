import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { api, ApiError, type StatusResponse } from "@/lib/api";

export interface StatusHook {
  status: StatusResponse | null;
  error: string | null;
  loading: boolean;
  lastOk: number | null;
  refresh: () => Promise<void>;
}

/**
 * Polls /api/status on a fixed cadence. The controller serves one request at a
 * time, so a slow poll is deliberate - it keeps the Modbus bus and the web
 * server from fighting each other.
 */
export function useStatus(intervalMs = 3000, enabled = true): StatusHook {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastOk, setLastOk] = useState<number | null>(null);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const s = await api.status();
      setStatus(s);
      setError(null);
      setLastOk(Date.now());
    } catch (e) {
      if (e instanceof ApiError) setError(e.message);
      else setError("Unexpected error");
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setLoading(true);
    refresh();
    const id = window.setInterval(() => {
      if (alive) void refresh();
    }, intervalMs);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [enabled, intervalMs, refresh]);

  return { status, error, loading, lastOk, refresh };
}
