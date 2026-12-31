import {
  Activity,
  Download,
  Fan,
  Gauge,
  LogOut,
  PanelTop,
  Settings as SettingsIcon,
  Stethoscope,
  Thermometer,
} from "lucide-react";
import type { Route } from "@/App";
import type { ComponentType } from "preact";
import { useAuth } from "@/lib/auth";
import { useLiveStatus } from "@/lib/status-context";
import { cn } from "@/lib/utils";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";

interface NavItem {
  route: Route;
  label: string;
  icon: ComponentType<{ className?: string }>;
  hint?: string;
}

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Overview",
    items: [{ route: "dashboard", label: "Dashboard", icon: Gauge, hint: "Live readings" }],
  },
  {
    group: "Control",
    items: [
      { route: "zones", label: "Zones & Sensors", icon: Thermometer, hint: "Modbus zones" },
      { route: "relays", label: "Relays & Fans", icon: Fan, hint: "6 outputs" },
      { route: "displays", label: "LED Panels", icon: PanelTop, hint: "RS485 displays" },
    ],
  },
  {
    group: "System",
    items: [
      { route: "settings", label: "Settings", icon: SettingsIcon, hint: "Network, time, auth" },
      { route: "diagnostics", label: "Diagnostics", icon: Stethoscope, hint: "Bus & health" },
    ],
  },
  {
    group: "Maintenance",
    items: [
      { route: "update", label: "Firmware Update", icon: Download, hint: "Install a firmware file" },
    ],
  },
];

export function AppSidebar({ route, navigate }: { route: Route; navigate: (r: Route) => void }) {
  const { logout, username } = useAuth();
  const { status } = useLiveStatus();

  const alarms = status?.summary.alarmZones ?? 0;
  const fans = status?.summary.activeRelays ?? 0;
  const staUp = status?.network.staConnected ?? false;
  const apUp = status?.network.apActive ?? false;

  return (
    <Sidebar>
      <SidebarHeader>
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Activity className="h-5 w-5" />
            <span
              className={cn(
                "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#0c0c0f]",
                staUp ? "bg-emerald-400" : apUp ? "bg-amber-400" : "bg-destructive"
              )}
            />
          </div>
          <div className="flex min-w-0 flex-col leading-tight group-data-[state=collapsed]/sidebar:hidden">
            <span className="truncate text-sm font-semibold">Greenhouse Fan Controller</span>
            <span className="truncate text-[0.7rem] text-muted-foreground">
              {status ? `v${status.device.version} · Controller` : "Controller"}
            </span>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        {NAV.map((section) => (
          <SidebarGroup key={section.group}>
            <SidebarGroupLabel>{section.group}</SidebarGroupLabel>
            <SidebarMenu>
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = route === item.route;
                return (
                  <SidebarMenuItem key={item.route}>
                    <SidebarMenuButton
                      isActive={active}
                      tooltip={item.label}
                      title={item.hint}
                      onClick={() => navigate(item.route)}
                    >
                      <Icon />
                      <span>{item.label}</span>
                      {item.route === "dashboard" && alarms > 0 && (
                        <Badge variant="destructive" className="ml-auto h-4 min-w-4 justify-center px-1 text-[0.6rem]">
                          {alarms}
                        </Badge>
                      )}
                      {item.route === "relays" && fans > 0 && (
                        <Badge variant="success" className="ml-auto h-4 min-w-4 justify-center px-1 text-[0.6rem]">
                          {fans}
                        </Badge>
                      )}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="space-y-2">
        <div className="flex items-center gap-2 px-1.5 text-xs text-muted-foreground group-data-[state=collapsed]/sidebar:hidden">
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              staUp ? "bg-[hsl(var(--success))]" : apUp ? "bg-[hsl(var(--warning))]" : "bg-destructive"
            )}
          />
          <span className="truncate">
            {staUp ? "Wi-Fi station" : apUp ? "Access point" : "Offline"}
          </span>
        </div>

        <Separator />

        <div className="flex items-center gap-2 group-data-[state=collapsed]/sidebar:flex-col">
          <div className="flex min-w-0 flex-1 flex-col px-1.5 leading-tight group-data-[state=collapsed]/sidebar:hidden">
            <span className="truncate text-xs font-medium">{username ?? "admin"}</span>
            <span className="truncate text-[0.65rem] text-muted-foreground">signed in</span>
          </div>
          <SidebarMenuButton
            tooltip="Sign out"
            className="w-auto shrink-0 justify-center px-2"
            aria-label="Sign out"
            onClick={() => void logout()}
          >
            <LogOut />
          </SidebarMenuButton>
        </div>

        <div className="flex items-center gap-1.5 px-1.5 text-[0.65rem] text-muted-foreground group-data-[state=collapsed]/sidebar:hidden">
          <Activity className="h-3 w-3" />
          <span className="truncate">{status ? `${status.device.freeHeap / 1024 | 0} KB heap free` : "connecting…"}</span>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
