import { useState } from "preact/hooks";
import { toast } from "@/components/ui/sonner";
import {
  BellRing,
  Fan,
  Power,
  RotateCcw,
  Timer,
  ToggleLeft,
  ToggleRight,
  Zap,
} from "lucide-react";
import { api, ApiError, type RelayInfo, type RelayManual } from "@/lib/api";
import { useLiveStatus } from "@/lib/status-context";
import { cn, humanDuration } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";

const MODES: { id: RelayManual; label: string; hint: string }[] = [
  { id: "auto", label: "Auto", hint: "Driven by the threshold engine" },
  { id: "on", label: "Force on", hint: "Held energised regardless of readings" },
  { id: "off", label: "Force off", hint: "Held released regardless of readings" },
];

function RelayCard({ relay, zones }: { relay: RelayInfo; zones: { name: string; setpoint: number; alarm: boolean }[] }) {
  const { refresh } = useLiveStatus();
  const [busy, setBusy] = useState(false);

  const act = async (fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(okMsg);
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Command failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className={cn(relay.active && "border-[hsl(var(--success))]/50")}>
      <CardHeader className="flex-row items-start justify-between space-y-0 pb-3">
        <div className="flex items-center gap-3">
          <div
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-lg border",
              relay.active
                ? "border-[hsl(var(--success))]/40 bg-[hsl(var(--success))]/15 text-[hsl(var(--success))]"
                : "bg-muted text-muted-foreground"
            )}
          >
            <Fan className={cn("h-5 w-5", relay.active && "animate-spin")} style={relay.active ? { animationDuration: "1.2s" } : undefined} />
          </div>
          <div>
            <CardTitle className="text-base">Relay {relay.index}</CardTitle>
            <CardDescription>
              GPIO {relay.pin} · {relay.activeHigh ? "active HIGH" : "active LOW"}
              {relay.pinLevel && (
                <span className={relay.pinLevel === "HIGH" ? "text-teal-300" : "text-zinc-500"}>
                  {" "}· pin reads {relay.pinLevel}
                </span>
              )}
            </CardDescription>
          </div>
        </div>
        <Badge variant={relay.active ? "success" : "outline"} className="gap-1">
          <Power className="h-3 w-3" />
          {relay.active ? "on" : "off"}
        </Badge>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* manual override */}
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              disabled={busy}
              onClick={() => void act(() => api.relay(relay.index, m.id), `Relay ${relay.index} → ${m.label}`)}
              title={m.hint}
              className={cn(
                "rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                relay.manual === m.id
                  ? "bg-background text-foreground shadow"
                  : "text-muted-foreground hover:text-foreground",
                busy && "opacity-60"
              )}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* live facts */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Engine</span>
            <span className="font-medium">{relay.autoOn ? "demanded" : "idle"}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">On for</span>
            <span className="font-medium tabular-nums">{relay.active ? humanDuration(relay.onSec) : "—"}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Switches</span>
            <span className="font-medium tabular-nums">{relay.toggles}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Zones</span>
            <span className="font-medium tabular-nums">{zones.length}</span>
          </div>
        </div>

        {/* assigned zones */}
        {zones.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {zones.map((z, i) => (
              <Badge key={i} variant={z.alarm ? "destructive" : "muted"} className="gap-1 font-normal">
                {z.alarm && <Zap className="h-3 w-3" />}
                {z.name} · {z.setpoint.toFixed(1)}
              </Badge>
            ))}
          </div>
        )}

        <Separator />

        {/* logic polarity */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium">Logic {relay.activeHigh ? "high" : "low"}</div>
            <p className="text-[0.7rem] leading-snug text-muted-foreground">
              {relay.activeHigh
                ? "Energised by driving the pin HIGH."
                : "Energised by driving the pin LOW (typical opto-isolated module)."}
            </p>
          </div>
          <Switch
            checked={relay.activeHigh}
            disabled={busy}
            onCheckedChange={(v) =>
              void act(
                () => api.relayLogic(relay.index, v),
                `Relay ${relay.index} logic → ${v ? "active HIGH" : "active LOW"}`
              )
            }
          />
        </div>
      </CardContent>

      <CardFooter className="gap-2 border-t pt-3">
        <Button
          variant="outline"
          size="sm"
          className="flex-1"
          disabled={busy}
          onClick={() =>
            void act(() => api.relay(relay.index, relay.active ? "off" : "on"), `Relay ${relay.index} ${relay.active ? "off" : "on"}`)
          }
        >
          {relay.active ? <ToggleLeft className="h-4 w-4" /> : <ToggleRight className="h-4 w-4" />}
          {relay.active ? "Turn off" : "Turn on"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          title="Return this relay to automatic control"
          onClick={() => void act(() => api.relay(relay.index, "auto"), `Relay ${relay.index} → auto`)}
        >
          <RotateCcw className="h-4 w-4" />
        </Button>
      </CardFooter>
    </Card>
  );
}

export default function Relays() {
  const { status, refresh } = useLiveStatus();
  const [buzzerBusy, setBuzzerBusy] = useState(false);

  // A relay can now serve several zones and a zone can drive several relays, so
  // this is a many-to-many map built from each zone's relay list.
  const zonesByRelay = new Map<number, { name: string; setpoint: number; alarm: boolean }[]>();
  for (const z of status?.zones ?? []) {
    for (const n of z.relays ?? []) {
      const list = zonesByRelay.get(n) ?? [];
      list.push({ name: z.name, setpoint: z.setpoint, alarm: z.alarm });
      zonesByRelay.set(n, list);
    }
  }

  const testBuzzer = async () => {
    setBuzzerBusy(true);
    try {
      await api.buzzerTest(3);
      toast.success("Buzzer chirped");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Buzzer test failed");
    } finally {
      setBuzzerBusy(false);
    }
  };

  const active = status?.relays.filter((r) => r.active).length ?? 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">Energised</div>
            <div className="text-2xl font-semibold tabular-nums text-[hsl(var(--success))]">{active}</div>
            <div className="text-xs text-muted-foreground">of 6 fan relays</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">Run duration</div>
            <div className="text-2xl font-semibold tabular-nums">{humanDuration(status?.control.runSec)}</div>
            <div className="text-xs text-muted-foreground">per trigger</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">Rest before re-arm</div>
            <div className="text-2xl font-semibold tabular-nums">{humanDuration(status?.control.rearmSec)}</div>
            <div className="text-xs text-muted-foreground">after each run</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">Day window</div>
            <div className="text-2xl font-semibold tabular-nums">
              {status?.control.from}–{status?.control.to}
            </div>
            <div className="text-xs text-muted-foreground">
              {status?.control.scheduleEnabled ? (status.control.inWindow ? "open now" : "closed now") : "schedule off"}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {(status?.relays ?? []).map((r) => (
          <RelayCard key={r.index} relay={r} zones={zonesByRelay.get(r.index) ?? []} />
        ))}
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <BellRing className="h-4 w-4" /> Buzzer
            </CardTitle>
            <CardDescription>
              Signal GPIO {status?.buzzer.pin} · negative GPIO {status?.buzzer.negativePin ?? 1} {status?.buzzer.negativeLevel ?? "LOW"} ·{" "}
              {status?.buzzer.passive ? "passive piezo (tone)" : "active module (level)"} ·{" "}
              {status?.buzzer.enabled ? "armed" : "muted"}
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void testBuzzer()} disabled={buzzerBusy}>
            <BellRing className="h-4 w-4" /> Test chirp
          </Button>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Timer className="h-3.5 w-3.5" /> Beeps on every threshold rising edge
          </span>
          <span className="flex items-center gap-1.5">
            <Fan className="h-3.5 w-3.5" /> Fan relay energises for {humanDuration(status?.control.runSec)}
          </span>
          <Button variant="ghost" size="sm" onClick={() => void refresh()}>
            <RotateCcw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
