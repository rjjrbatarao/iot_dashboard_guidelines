import { useState } from "preact/hooks";
import type { ComponentChildren, ComponentType } from "preact";
import { toast } from "@/components/ui/sonner";
import {
  CalendarClock,
  Clock,
  Cloud,
  CloudOff,
  Droplets,
  RefreshCw,
  Sun,
  SunDim,
  Thermometer,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { Route } from "@/App";
import { api, ApiError } from "@/lib/api";
import { useLiveStatus } from "@/lib/status-context";
import { cn, prettyLocal } from "@/lib/utils";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

const TITLES: Record<Route, { title: string; sub: string }> = {
  dashboard: { title: "Dashboard", sub: "Live climate, fan state and device health" },
  zones: { title: "Zones & Sensors", sub: "RS485 Modbus sensors and their thresholds" },
  relays: { title: "Relays & Fans", sub: "Six fan outputs with manual override" },
  displays: { title: "LED Panels", sub: "RS485 digit displays on the shared bus" },
  settings: { title: "Settings", sub: "Network, time, control, buzzer and security" },
  update: { title: "Firmware Update", sub: "Install a firmware file and keep power connected" },
  diagnostics: { title: "Diagnostics", sub: "Modbus frames, RTC health and subsystem state" },
};

function Pill({
  icon: Icon,
  children,
  tone = "muted",
  title,
}: {
  icon: ComponentType<{ className?: string }>;
  children: ComponentChildren;
  tone?: "muted" | "success" | "warning" | "destructive";
  title?: string;
}) {
  const toneClass = {
    muted: "text-muted-foreground",
    success: "text-[hsl(var(--success))]",
    warning: "text-[hsl(var(--warning))]",
    destructive: "text-destructive",
  }[tone];
  return (
    <div
      title={title}
      className={cn("hidden items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium sm:flex", toneClass)}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{children}</span>
    </div>
  );
}

export function AppHeader({ route }: { route: Route; navigate: (r: Route) => void }) {
  const { status, error, refresh, lastOk } = useLiveStatus();
  const [busy, setBusy] = useState(false);
  const meta = TITLES[route];

  const doRefresh = async () => {
    setBusy(true);
    try {
      await api.refresh();
      await refresh();
      toast.success("Sensors polled");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Poll failed");
    } finally {
      setBusy(false);
    }
  };

  const doSync = async () => {
    setBusy(true);
    try {
      const r = await api.timeSync();
      if ("ok" in r && r.ok) toast.success(`Time synced · ${prettyLocal(r.iso)}`);
      else toast.error("error" in r ? String(r.error) : "Sync failed");
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Sync failed");
    } finally {
      setBusy(false);
    }
  };

  const control = status?.control;
  const time = status?.time;
  const net = status?.network;

  return (
    <header className="sticky top-0 z-30 flex min-h-20 shrink-0 items-center gap-3 border-b border-white/[0.07] bg-background/85 px-5 py-4 backdrop-blur-xl sm:px-8">
      <SidebarTrigger />

      <div className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-lg font-semibold tracking-tight sm:text-xl">{meta.title}</span>
        <span className="hidden truncate text-sm text-muted-foreground md:block">{meta.sub}</span>
      </div>

      <div className="ml-auto flex items-center gap-2">
        {error && (
          <Badge variant="destructive" className="hidden sm:inline-flex">
            link lost
          </Badge>
        )}

        <Pill
          icon={Clock}
          tone={time?.synced ? "muted" : "warning"}
          title={time ? `source: ${time.source}` : undefined}
        >
          {time?.local ?? "--:--:--"}
        </Pill>

        <Pill
          icon={control?.mode === "humidity" ? Droplets : Thermometer}
          title="Currently controlled quantity"
        >
          {control?.label ?? "—"}
        </Pill>

        <Pill
          icon={control?.inWindow ? Sun : SunDim}
          tone={control?.scheduleEnabled ? (control?.inWindow ? "success" : "warning") : "muted"}
          title={
            control?.scheduleEnabled
              ? `Day window ${control.from}–${control.to} (${control.inWindow ? "open" : "closed"})`
              : "Schedule disabled — running 24/7"
          }
        >
          {control?.scheduleEnabled ? (control.inWindow ? "day window" : "night hold") : "24/7"}
        </Pill>

        <Pill
          icon={net?.staConnected ? Wifi : net?.apActive ? Cloud : WifiOff}
          tone={net?.staConnected ? "success" : net?.apActive ? "warning" : "destructive"}
          title={net?.status}
        >
          {net?.staConnected ? net.ip || "STA" : net?.apActive ? "AP" : "offline"}
        </Pill>

        <Separator orientation="vertical" className="hidden h-6 sm:block" />

        <Button variant="ghost" size="icon" onClick={doSync} disabled={busy} title="Sync time from NTP into the DS3231">
          <CalendarClock />
        </Button>
        <Button variant="ghost" size="icon" onClick={doRefresh} disabled={busy} title="Poll every sensor now">
          <RefreshCw className={cn(busy && "animate-spin")} />
        </Button>

        <div className="hidden text-right text-[0.65rem] leading-tight text-muted-foreground lg:block">
          <div>{lastOk ? `updated ${new Date(lastOk).toLocaleTimeString()}` : "waiting…"}</div>
          {time?.rtcPresent ? (
            <div className="flex items-center gap-1">
              <Cloud className="h-3 w-3" /> RTC {time.rtcStatus}
            </div>
          ) : (
            <div className="flex items-center gap-1">
              <CloudOff className="h-3 w-3" /> no RTC
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
