import { useEffect, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { toast } from "@/components/ui/sonner";
import {
  Activity,
  Clock,
  Cpu,
  MemoryStick,
  Radio,
  RefreshCw,
  Signal,
  Timer,
  Wifi,
} from "lucide-react";
import { api, ApiError, sensorStatusLabel, type DiagnosticsResponse } from "@/lib/api";
import { useLiveStatus } from "@/lib/status-context";
import { cn, humanBytes, humanDuration } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function Row({ label, value, tone }: { label: string; value: ComponentChildren; tone?: "ok" | "warn" | "bad" }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1.5 last:border-0">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        className={cn(
          "truncate text-right text-sm font-medium tabular-nums",
          tone === "ok" && "text-[hsl(var(--success))]",
          tone === "warn" && "text-[hsl(var(--warning))]",
          tone === "bad" && "text-destructive"
        )}
      >
        {value}
      </span>
    </div>
  );
}

export default function Diagnostics() {
  const { status, refresh } = useLiveStatus();
  const [diag, setDiag] = useState<DiagnosticsResponse | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    try {
      setDiag(await api.diagnostics());
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not read diagnostics");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(id);
  }, []);

  const pollAll = async () => {
    setBusy(true);
    try {
      await api.refresh();
      await refresh();
      await load();
      toast.success("Full sensor sweep requested");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Poll failed");
    } finally {
      setBusy(false);
    }
  };

  const frame = diag?.modbusLastFrame || status?.modbus.lastFrame || "";

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">
              <Activity className="h-3.5 w-3.5" /> Uptime
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{humanDuration(status?.device.uptimeSec)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">
              <MemoryStick className="h-3.5 w-3.5" /> Free heap
            </div>
            <div className={cn("mt-1 text-2xl font-semibold tabular-nums", (status?.device.freeHeap ?? 0) < 40000 && "text-[hsl(var(--warning))]")}>
              {humanBytes(status?.device.freeHeap)}
            </div>
            <div className="text-xs text-muted-foreground">min {humanBytes(status?.device.minFreeHeap)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">
              <Clock className="h-3.5 w-3.5" /> Time source
            </div>
            <div className="mt-1 text-2xl font-semibold">{status?.time.source ?? "—"}</div>
            <div className="text-xs text-muted-foreground">{status?.time.local}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">
              <Wifi className="h-3.5 w-3.5" /> Link
            </div>
            <div className="mt-1 text-2xl font-semibold">{status?.network.staConnected ? "STA" : status?.network.apActive ? "AP" : "down"}</div>
            <div className="text-xs text-muted-foreground">
              {status?.network.failures ?? 0} fails / {status?.network.successes ?? 0} ups
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Radio className="h-4 w-4" /> Modbus-RTU
              </CardTitle>
              <CardDescription>
                {status?.modbus.baud} {status?.modbus.dataBits}
                {status?.modbus.parity?.charAt(0).toUpperCase()}
                {status?.modbus.stopBits} · TX {status?.modbus.txPin} / RX {status?.modbus.rxPin}
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => void pollAll()} disabled={busy}>
              <RefreshCw className={cn("h-4 w-4", busy && "animate-spin")} /> Sweep
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <ScrollArea className="h-24 rounded-md border bg-muted/40">
              <code className="block break-all p-3 text-[0.7rem] leading-relaxed">{frame || "no exchange yet"}</code>
            </ScrollArea>
            <p className="text-[0.7rem] leading-snug text-muted-foreground">
              Request <span className="font-mono">01 03 00 00 00 02 C4 0B</span> reads humidity (0x0000) then
              temperature (0x0001). Response <span className="font-mono">01 03 04 00 92 FF 9B 5B 85</span> decodes to
              14.6 %RH and −10.1 °C. Values are int16 scaled by 10, temperature in two&apos;s complement.
            </p>
            <Separator />
            <div className="grid gap-x-6 sm:grid-cols-2">
              <Row label="Poll interval" value={`${status?.modbus.pollMs} ms`} />
              <Row label="Reply timeout" value={`${status?.modbus.timeoutMs} ms`} />
              <Row label="Retries" value={status?.modbus.retries} />
              <Row label="Zones" value={status?.summary.zonesConfigured} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Timer className="h-4 w-4" /> Clock &amp; RTC
            </CardTitle>
            <CardDescription>DS3231 on I2C SDA 8 / SCL 9</CardDescription>
          </CardHeader>
          <CardContent>
            <Row label="RTC" value={diag?.rtcStatus ?? status?.time.rtcStatus} tone={diag?.rtcPresent ? "ok" : "bad"} />
            <Row label="Present" value={diag?.rtcPresent ? "yes" : "no"} tone={diag?.rtcPresent ? "ok" : "bad"} />
            <Row label="Lost power (OSF)" value={diag?.rtcLostPower ? "yes" : "no"} tone={diag?.rtcLostPower ? "warn" : "ok"} />
            <Row
              label="Die temperature"
              value={diag?.rtcTemp != null ? `${diag.rtcTemp.toFixed(2)} °C` : "—"}
            />
            <Row label="Source" value={diag?.timeSource ?? status?.time.source} />
            <Row label="Last NTP ok" value={diag?.ntpOk ? "yes" : "no"} tone={diag?.ntpOk ? "ok" : "warn"} />
            <Row label="UTC epoch" value={status?.time.epoch} />
            <Row label="Local" value={status?.time.local} />
            <Row label="Timezone" value={`UTC${(status?.time.tzOffsetMin ?? 0) >= 0 ? "+" : "-"}${String(Math.floor(Math.abs(status?.time.tzOffsetMin ?? 0) / 60)).padStart(2, "0")}:${String(Math.abs(status?.time.tzOffsetMin ?? 0) % 60).padStart(2, "0")}`} />
            <Row label="Day window" value={`${status?.control.from}–${status?.control.to}`} tone={status?.control.inWindow ? "ok" : "warn"} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Signal className="h-4 w-4" /> Network
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Row label="Mode" value={status?.network.mode.replace(/_/g, " ")} />
            <Row label="Station" value={status?.network.staConnected ? status.network.ip : "down"} tone={status?.network.staConnected ? "ok" : "warn"} />
            <Row label="SSID" value={status?.network.ssid || "—"} />
            <Row label="RSSI" value={status?.network.rssi ? `${status.network.rssi} dBm` : "—"} />
            <Row label="Channel" value={status?.network.channel} />
            <Row label="AP" value={status?.network.apActive ? `${status.network.apSsid} @ ${status.network.apIp}` : "off"} />
            <Row label="AP clients" value={status?.network.apActive ? "active" : "—"} />
            <Row label="Retry every" value={`${status?.network.retryMin} min`} />
            <Row label="Next retry" value={status?.network.nextRetryInSec ? `${status.network.nextRetryInSec}s` : "—"} />
            <Row label="Status" value={status?.network.status} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Cpu className="h-4 w-4" /> Per-zone bus health
            </CardTitle>
            <CardDescription>Cumulative Modbus exchange counters</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Zone</TableHead>
                  <TableHead className="text-right">Addr</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">OK</TableHead>
                  <TableHead className="text-right">Fail</TableHead>
                  <TableHead className="text-right">Last ok</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(diag?.zones ?? []).map((z) => (
                  <TableRow key={z.index}>
                    <TableCell className="font-medium">{z.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{z.address}</TableCell>
                    <TableCell>
                      <Badge variant={z.status === 0 ? "success" : z.status === 4 ? "muted" : "destructive"}>
                        {sensorStatusLabel(z.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-[hsl(var(--success))]">{z.readsOk}</TableCell>
                    <TableCell className="text-right tabular-nums text-destructive">{z.readsFail}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {z.lastOkAgeSec ? humanDuration(z.lastOkAgeSec) : "never"}
                    </TableCell>
                  </TableRow>
                ))}
                {!diag?.zones?.length && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                      No zones configured.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
