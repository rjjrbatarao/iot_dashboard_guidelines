import { createContext } from "preact";
import { useContext, useMemo } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { useStatus, type StatusHook } from "@/hooks/useStatus";

const StatusContext = createContext<StatusHook | null>(null);

/**
 * One polling loop for the whole shell. The controller serves a single HTTP client
 * at a time, so several components each polling would just queue up requests.
 */
export function StatusProvider({ children, intervalMs = 3000 }: { children: ComponentChildren; intervalMs?: number }) {
  const value = useStatus(intervalMs);
  return <StatusContext.Provider value={value}>{children}</StatusContext.Provider>;
}

export function useLiveStatus(): StatusHook {
  const ctx = useContext(StatusContext);
  if (!ctx) throw new Error("useLiveStatus must be used inside <StatusProvider>");
  return ctx;
}

/** Convenience selector hook. */
export function useStatusSelector<T>(pick: (s: NonNullable<StatusHook["status"]>) => T): T | null {
  const { status } = useLiveStatus();
  return useMemo(() => (status ? pick(status) : null), [status, pick]);
}
