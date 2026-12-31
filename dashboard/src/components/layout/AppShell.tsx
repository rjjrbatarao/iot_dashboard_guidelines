import type { ComponentChildren } from "preact";
import type { Route } from "@/App";
import { StatusProvider } from "@/lib/status-context";
import { AppSidebar } from "./AppSidebar";
import { AppHeader } from "./AppHeader";
import { SidebarInset } from "@/components/ui/sidebar";

export function AppShell({
  route,
  navigate,
  children,
}: {
  route: Route;
  navigate: (r: Route) => void;
  children: ComponentChildren;
}) {
  return (
    <StatusProvider intervalMs={3000}>
      <div className="flex min-h-svh w-full">
        <AppSidebar route={route} navigate={navigate} />
        <SidebarInset>
          <AppHeader route={route} navigate={navigate} />
          <div className="flex-1 p-5 sm:p-8">
            <div className="mx-auto w-full max-w-[1600px]">{children}</div>
          </div>
        </SidebarInset>
      </div>
    </StatusProvider>
  );
}
