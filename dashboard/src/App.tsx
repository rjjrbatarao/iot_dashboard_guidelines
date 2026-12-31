import { useCallback, useEffect, useState } from "preact/hooks";
import { useAuth } from "@/lib/auth";
import { SidebarProvider } from "@/components/ui/sidebar";
import Login from "@/pages/Login";
import Dashboard from "@/pages/Dashboard";
import Zones from "@/pages/Zones";
import Relays from "@/pages/Relays";
import Displays from "@/pages/Displays";
import Settings from "@/pages/Settings";
import Update from "@/pages/Update";
import Diagnostics from "@/pages/Diagnostics";
import { AppShell } from "@/components/layout/AppShell";

export type Route =
  | "dashboard"
  | "zones"
  | "relays"
  | "displays"
  | "settings"
  | "update"
  | "diagnostics";

const ROUTES: Route[] = [
  "dashboard",
  "zones",
  "relays",
  "displays",
  "settings",
  "update",
  "diagnostics",
];

function routeFromHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, "").split("?")[0];
  return (ROUTES as string[]).includes(h) ? (h as Route) : "dashboard";
}

export default function App() {
  const { token, ready } = useAuth();
  const [route, setRoute] = useState<Route>(routeFromHash);

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((r: Route) => {
    window.location.hash = `#/${r}`;
    setRoute(r);
  }, []);

  if (!ready) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted border-t-primary" />
      </div>
    );
  }

  if (!token) return <Login />;

  return (
    <SidebarProvider>
      <AppShell route={route} navigate={navigate}>
        {route === "dashboard" && <Dashboard navigate={navigate} />}
        {route === "zones" && <Zones />}
        {route === "relays" && <Relays />}
        {route === "displays" && <Displays />}
        {route === "settings" && <Settings />}
        {route === "update" && <Update />}
        {route === "diagnostics" && <Diagnostics />}
      </AppShell>
    </SidebarProvider>
  );
}
