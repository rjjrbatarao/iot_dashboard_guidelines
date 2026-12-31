import { useMemo } from "preact/hooks";
import type { ComponentChildren, ComponentType } from "preact";
import {
  AlertTriangle,
  BellRing,
  Box,
  Cpu,
  Database,
  Droplets,
  Fan,
  HardDrive,
  MemoryStick,
  ShieldCheck,
  Sun,
  Thermometer,
  Timer,
  Wifi,
} from "lucide-react";
import type { Route } from "@/App";
import { useLiveStatus } from "@/lib/status-context";
import { sensorStatusLabel, type ZoneInfo } from "@/lib/api";
import { humanBytes, humanDuration, prettyLocal, cn } from "@/lib/utils";
import { CircularGauge } from "@/components/CircularGauge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  tone = "default",
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  value: ComponentChildren;
  sub?: ComponentChildren;
  tone?: "default" | "success" | "warning" | "destructive";
}) {
  const toneText = {
    default: "text-foreground",
    success: "text-[hsl(var(--success))]",
    warning: "text-[hsl(var(--warning))]",
    destructive: "text-destructive",
  }[tone];

  return (
    <Card>
      <CardContent className="flex items-start gap-3 p-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
          <div className={cn("truncate text-base font-semibold tabular-nums", toneText)}>{value}</div>
          {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
        </div>
      </CardContent>
    </Card>
  );
}

function ZoneRow({ z, unit }: { z: ZoneInfo; unit: string }) {
  const value = z.controlValue;
  const over = z.alarm;
  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              !z.valid ? "bg-muted-foreground/50" : over ? "bg-destructive" : "bg-[hsl(var(--success))]"
            )}
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{z.name || `Zone ${z.index + 1}`}</div>
            <div className="truncate text-[0.7rem] text-muted-foreground">Modbus addr {z.address}</div>
          </div>
        </div>
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {z.temperature == null ? "—" : `${z.temperature.toFixed(1)} °C`}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {z.humidity == null ? "—" : `${z.humidity.toFixed(1)} %`}
      </TableCell>
      <TableCell className="text-right tabular-nums text-muted-foreground">
        {z.setpoint.toFixed(1)} {unit}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        <span className={cn("font-medium", over && "text-destructive")}>
          {value == null ? "—" : `${value.toFixed(1)} ${unit}`}
        </span>
      </TableCell>
      <TableCell>
        {over ? (
          <Badge variant="destructive" className="gap-1">
            <AlertTriangle className="h-3 w-3" /> alarm
          </Badge>
        ) : z.valid ? (
          <Badge variant="success">ok</Badge>
        ) : (
          <Badge variant="muted">{sensorStatusLabel(z.status)}</Badge>
        )}
      </TableCell>
      <TableCell className="text-right">
        {(z.relays?.length ?? 0) > 0 ? (
          <div className="flex flex-wrap justify-end gap-1">
            {(z.relays ?? []).map((n) => (
              <Badge key={n} variant={z.fanOn ? "success" : "outline"} className="gap-1">
                <Fan className="h-3 w-3" />
                R{n}
                {z.fanOn && z.fanRemainingSec > 0 && (
                  <span className="tabular-nums">{humanDuration(z.fanRemainingSec)}</span>
                )}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">none</span>
        )}
      </TableCell>
    </TableRow>
  );
}

export default function Dashboard({ navigate }: { navigate: (r: Route) => void }) {
  const { status, loading, error } = useLiveStatus();

  const primary = useMemo<ZoneInfo | null>(() => {
    if (!status) return null;
    const enabled = status.zones.filter((z) => z.enabled);
    return enabled[0] ?? status.zones[0] ?? null;
  }, [status]);

  const multiZone = (status?.zones.length ?? 0) > 1;

  const avg = useMemo(() => {
    if (!status) return { t: null as number | null, h: null as number | null };
    const valid = status.zones.filter((z) => z.enabled && z.valid);
    if (!valid.length) return { t: null, h: null };
    return {
      t: valid.reduce((a, z) => a + (z.temperature ?? 0), 0) / valid.length,
      h: valid.reduce((a, z) => a + (z.humidity ?? 0), 0) / valid.length,
    };
  }, [status]);

  if (loading && !status) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
    );
  }

  const unit = status?.control.unit ?? "°C";
  const setpoint = primary?.setpoint ?? null;
  const anyAlarm = (status?.summary.alarmZones ?? 0) > 0;

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
          <span>{error}</span>
        </div>
      )}

      {/* ---------------- live circular cards ---------------- */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Card className={cn(anyAlarm && status?.control.mode === "temperature" && "border-destructive/50")}>
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Thermometer className="h-4 w-4 text-teal-300" /> Temperature
              </CardTitle>
              <CardDescription>
                {status?.control.mode === "temperature" ? "Active control quantity" : "Monitored"}
              </CardDescription>
            </div>
            {status?.control.mode === "temperature" && (
              <Badge variant="success" className="gap-1">
                <ShieldCheck className="h-3 w-3" /> control
              </Badge>
            )}
          </CardHeader>
          <CardContent className="flex justify-center pb-6">
            <CircularGauge
              value={avg.t}
              unit="°C"
              label={multiZone ? "Average of zones" : (primary?.name ?? "Temperature")}
              min={-20}
              max={60}
              setpoint={status?.control.mode === "temperature" ? setpoint : null}
              tone={
                status?.control.mode !== "temperature"
                  ? "temperature"
                  : anyAlarm
                    ? "destructive"
                    : "temperature"
              }
              alarm={status?.control.mode === "temperature" && anyAlarm}
              caption={primary ? `setpoint ${primary.setpoint.toFixed(1)} °C · ±${primary.hysteresis.toFixed(1)}` : undefined}
            />
          </CardContent>
        </Card>

        <Card className={cn(anyAlarm && status?.control.mode === "humidity" && "border-destructive/50")}>
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Droplets className="h-4 w-4 text-blue-300" /> Humidity
              </CardTitle>
              <CardDescription>
                {status?.control.mode === "humidity" ? "Active control quantity" : "Monitored"}
              </CardDescription>
            </div>
            {status?.control.mode === "humidity" && (
              <Badge variant="success" className="gap-1">
                <ShieldCheck className="h-3 w-3" /> control
              </Badge>
            )}
          </CardHeader>
          <CardContent className="flex justify-center pb-6">
            <CircularGauge
              value={avg.h}
              unit="%RH"
              label={multiZone ? "Average of zones" : (primary?.name ?? "Humidity")}
              min={0}
              max={100}
              setpoint={status?.control.mode === "humidity" ? setpoint : null}
              tone={
                status?.control.mode !== "humidity"
                  ? "humidity"
                  : anyAlarm
                    ? "destructive"
                    : "humidity"
              }
              alarm={status?.control.mode === "humidity" && anyAlarm}
              caption={primary ? `setpoint ${primary.setpoint.toFixed(1)} %RH · ±${primary.hysteresis.toFixed(1)}` : undefined}
            />
          </CardContent>
        </Card>
      </div>

      {/* ---------------- device / system strip ---------------- */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          icon={Box}
          label="Firmware"
          value={`v${status?.device.version ?? "—"}`}
          sub={status ? `Controller revision ${status.device.chipRevision}` : undefined}
        />
        <StatCard
          icon={MemoryStick}
          label="RAM free"
          value={status ? humanBytes(status.device.freeHeap) : "—"}
          sub={status ? `min ${humanBytes(status.device.minFreeHeap)} · PSRAM ${humanBytes(status.device.freePsram)}` : undefined}
          tone={status && status.device.freeHeap < 40000 ? "warning" : "default"}
        />
        <StatCard
          icon={HardDrive}
          label="Storage"
          value={status ? `${humanBytes(status.device.sketchSize)} / ${humanBytes(status.device.flashSize)}` : "—"}
          sub={
            status
              ? `${humanBytes(status.device.freeSketchSpace)} free · NVS ${status.device.nvsUsed ?? "?"}/${status.device.nvsTotal ?? "?"}`
              : undefined
          }
        />
        <StatCard
          icon={status?.control.mode === "humidity" ? Droplets : Thermometer}
          label="Current control"
          value={status?.control.label ?? "—"}
          sub={status ? `fan on ${status.control.runSec}s · rest ${status.control.rearmSec}s` : undefined}
        />
        <StatCard
          icon={Timer}
          label="Date & time"
          value={status?.time.local ?? "—"}
          sub={status ? `${prettyLocal(status.time.iso)} · ${status.time.source}` : undefined}
          tone={status?.time.synced ? "default" : "warning"}
        />
        <StatCard
          icon={status?.network.staConnected ? Wifi : Sun}
          label={status?.network.staConnected ? "Network" : "Schedule"}
          value={
            status?.network.staConnected
              ? status.network.ip || "connected"
              : status
                ? `${status.control.from}–${status.control.to}`
                : "—"
          }
          sub={
            status?.network.staConnected
              ? `${status.network.ssid || "STA"} · ${status.network.rssi} dBm`
              : status
                ? status.control.inWindow
                  ? "day window open"
                  : "night hold"
                : undefined
          }
          tone={status?.network.staConnected ? "success" : status?.control.inWindow ? "default" : "warning"}
        />
      </div>

      {/* ---------------- fans + buzzer ---------------- */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Fan className="h-4 w-4" /> Fan relays
              </CardTitle>
              <CardDescription>{status?.summary.activeRelays ?? 0} of 6 energised</CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => navigate("relays")}>
              Manage
            </Button>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {(status?.relays ?? []).map((r) => (
                <div
                  key={r.index}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-lg border px-2 py-3 transition-colors",
                    r.active ? "border-[hsl(var(--success))]/50 bg-[hsl(var(--success))]/10" : "bg-muted/30"
                  )}
                >
                  <Fan
                    className={cn(
                      "h-5 w-5",
                      r.active ? "text-[hsl(var(--success))] animate-spin" : "text-muted-foreground"
                    )}
                    style={r.active ? { animationDuration: "1.4s" } : undefined}
                  />
                  <span className="text-xs font-medium">R{r.index}</span>
                  <span className="text-[0.65rem] tabular-nums text-muted-foreground">
                    {r.active ? humanDuration(r.onSec) : r.manual}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BellRing className="h-4 w-4" /> Alarm state
            </CardTitle>
            <CardDescription>Threshold buzzer + fan trigger</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Zones in alarm</span>
              <Badge variant={anyAlarm ? "destructive" : "success"}>
                {status?.summary.alarmZones ?? 0} / {status?.summary.zonesConfigured ?? 0}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Sensors online</span>
              <Badge variant="outline">
                {status?.summary.sensorsOnline ?? 0} / {status?.summary.zonesConfigured ?? 0}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Buzzer</span>
              <Badge variant={status?.buzzer.enabled ? (status.buzzer.busy ? "warning" : "success") : "muted"}>
                {status?.buzzer.enabled ? (status.buzzer.busy ? "chirping" : "armed") : "muted"}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Uptime</span>
              <span className="text-sm tabular-nums">{humanDuration(status?.device.uptimeSec)}</span>
            </div>
            <Button variant="outline" size="sm" className="w-full" onClick={() => navigate("zones")}>
              <Cpu className="h-4 w-4" /> Open zones
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* ---------------- zone table ---------------- */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="h-4 w-4" /> Zones
            </CardTitle>
            <CardDescription>
              RS485 Modbus-RTU · {status?.modbus.baud} {status?.modbus.dataBits}
              {status?.modbus.parity?.charAt(0).toUpperCase()}
              {status?.modbus.stopBits} · poll {status?.modbus.pollMs} ms
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => navigate("zones")}>
            Configure
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Zone</TableHead>
                <TableHead className="text-right">Temp</TableHead>
                <TableHead className="text-right">Humidity</TableHead>
                <TableHead className="text-right">Setpoint</TableHead>
                <TableHead className="text-right">Control value</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right">Fan</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(status?.zones ?? []).map((z) => (
                <ZoneRow key={z.index} z={z} unit={unit} />
              ))}
              {!status?.zones.length && (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                    No zones configured yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
        <CardFooter className="justify-between border-t pt-4 text-xs text-muted-foreground">
          <span>
            Schedule {status?.control.from}–{status?.control.to}{" "}
            {status?.control.scheduleEnabled ? "(daytime only)" : "(disabled)"}
          </span>
          <span>{status?.control.inWindow ? "Control active" : "Control held until sunrise window"}</span>
        </CardFooter>
      </Card>
    </div>
  );
}
