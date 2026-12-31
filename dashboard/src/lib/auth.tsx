import { createContext } from "preact";
import { useCallback, useContext, useEffect, useMemo, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { api, ApiError, getToken, setToken } from "./api";

interface AuthValue {
  token: string | null;
  username: string | null;
  ready: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ComponentChildren }) {
  const [token, setTokenState] = useState<string | null>(() => getToken());
  const [username, setUsername] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const apply = useCallback((t: string | null, u: string | null) => {
    setTokenState(t);
    setUsername(u);
    setToken(t);
  }, []);

  // Restore an existing session on boot.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const t = getToken();
      if (!t) {
        setReady(true);
        return;
      }
      try {
        const s = await api.session();
        if (!cancelled) {
          if (s.authenticated) setUsername(s.username);
          else apply(null, null);
        }
      } catch (e) {
        if (!cancelled && e instanceof ApiError && e.status === 401) apply(null, null);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apply]);

  const login = useCallback(
    async (u: string, p: string) => {
      const res = await api.login(u, p);
      apply(res.token, res.username);
    },
    [apply]
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* the device may be gone - clear locally regardless */
    }
    apply(null, null);
  }, [apply]);

  const value = useMemo<AuthValue>(
    () => ({ token, username, ready, login, logout }),
    [token, username, ready, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
