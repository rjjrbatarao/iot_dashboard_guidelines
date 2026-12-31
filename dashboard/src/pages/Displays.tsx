import { useEffect, useState } from "preact/hooks";
import { toast } from "@/components/ui/sonner";
import {
  AlertTriangle,
  Hash,
  PanelTop,
  Play,
  RefreshCw,
  Save,
  Target,
  Thermometer,
  Droplets,
  Fan,
} from "lucide-react";
import {
  api,
  ApiError,
  type DisplayContent,
  type DisplayInfo,
  type DisplaysResponse,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const CONTENT_OPTIONS: { value: DisplayContent; label: string }[] = [
  { value: "none", label: "Nothing" },
  { value: "temperature", label: "Temperature" },
  { value: "humidity", label: "Humidity" },
  { value: "setpoint", label: "Target setpoint" },
  { value: "relays", label: "Active relay count" },
];

const CONTENT_ICON = {
  temperature: Thermometer,
  humidity: Droplets,
  setpoint: Target,
  relays: Fan,
  none: Hash,
} as const;

const CONTENT_BY_VALUE: Record<number, DisplayContent> = {
  0: "none",
  1: "temperature",
  2: "humidity",
  3: "setpoint",
  4: "relays",
};

/** A four-digit readout styled after the physical panel. */
function SevenSeg({ text }: { text: string }) {
  // The panel renders a decimal point on the LED of the digit before it, so
  // the firmware's string carries the '.' between the digits it belongs to.
  const cells: { ch: string; dot: boolean }[] = [];
  for (const ch of text) {
    if (ch === ".") {
      if (cells.length) cells[cells.length - 1].dot = true;
      continue;
    }
    cells.push({ ch, dot: false });
  }

  return (
    <div className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-black/60 px-2 py-1.5">
      {cells.map((c, i) => (
        <span key={i} className="relative">
          <span
            className={cn(
              "block min-w-[1.15rem] text-center font-mono text-base font-semibold tabular-nums",
              c.ch === "-" || c.ch === " " ? "text-zinc-700" : "text-teal-300",
            )}
            style={{ textShadow: "0 0 8px rgba(45,212,191,.55)" }}
          >
            {c.ch === " " ? "\u00a0" : c.ch}
          </span>
          {c.dot && (
            <span className="absolute -bottom-0.5 right-0 h-1 w-1 rounded-full bg-teal-300" />
          )}
        </span>
      ))}
    </div>
  );
}

function PanelCard({
  panel,
  zoneCount,
  zones,
  onSaved,
}: {
  panel: DisplayInfo;
  zoneCount: number;
  zones: DisplaysResponse["zones"];
  onSaved: () => void;
}) {
  const [enabled, setEnabled] = useState(panel.enabled);
  const [address, setAddress] = useState(panel.address);
  const [content, setContent] = useState<DisplayContent>(
    CONTENT_BY_VALUE[panel.content] ?? "none"
  );
  const [configuredZone, setConfiguredZone] = useState(panel.configuredZone ?? -1);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEnabled(panel.enabled);
    setAddress(panel.address);
    setContent(CONTENT_BY_VALUE[panel.content] ?? "none");
    setConfiguredZone(panel.configuredZone ?? -1);
  }, [panel.enabled, panel.address, panel.content, panel.configuredZone]);

  const Icon = CONTENT_ICON[content] ?? Hash;
  const zoneDriven = content === "temperature" || content === "humidity" || content === "setpoint";
  const zoneOptions = [
    { value: "-1", label: "Automatic" },
    ...Array.from({ length: zoneCount }, (_, i) => {
      const zone = zones[i];
      const name = zone?.name && zone.name !== `Zone ${i + 1}` ? ` · ${zone.name}` : "";
      return {
        value: String(i),
        label: `Zone ${i + 1}${name}${zone && !zone.enabled ? " (disabled)" : ""}`,
      };
    }),
  ];

  const save = async () => {
    setBusy(true);
    try {
      await api.saveDisplays({
        displays: [{ index: panel.index, enabled, address, content, configuredZone }],
      });
      toast.success(`Panel ${panel.index + 1} saved`);
      onSaved();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save panel");
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      const r = await api.testDisplay(panel.index, "8888");
      if (r.ok) toast.success(`Panel ${panel.index + 1} acknowledged`);
      else toast.error(r.error ?? "Panel did not respond");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Test failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-white/[0.08] bg-card/80">
      <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <PanelTop className="h-4 w-4 text-zinc-500" />
            Panel {panel.index + 1}
          </CardTitle>
          <CardDescription>
            <span className="flex items-center gap-1.5">
              <Icon className="h-3 w-3" />
              {panel.contentLabel}
            </span>
          </CardDescription>
        </div>
        <SevenSeg text={panel.text} />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between rounded-lg border border-white/[0.06] p-3">
          <Label htmlFor={`d-en-${panel.index}`} className="cursor-pointer text-sm">
            Enabled
          </Label>
          <Switch
            id={`d-en-${panel.index}`}
            checked={enabled}
            onCheckedChange={(v) => setEnabled(v)}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={`d-addr-${panel.index}`} className="text-xs">
              Modbus address
            </Label>
            <Input
              id={`d-addr-${panel.index}`}
              type="number"
              min={1}
              max={247}
              value={address}
              onChange={(e) => setAddress(Number((e.target as HTMLInputElement).value) || 1)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`d-content-${panel.index}`} className="text-xs">
              Shows
            </Label>
            <Select
              id={`d-content-${panel.index}`}
              value={content}
              onValueChange={(v) => setContent(v as DisplayContent)}
              options={CONTENT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            />
          </div>
        </div>

        {zoneDriven && (
          <div className="space-y-1.5">
            <Label htmlFor={`d-zone-${panel.index}`} className="text-xs">
              Source zone
            </Label>
            <Select
              id={`d-zone-${panel.index}`}
              value={String(configuredZone)}
              onValueChange={(v) => setConfiguredZone(Number(v))}
              options={zoneOptions}
            />
          </div>
        )}

        <p className="text-xs text-zinc-500">
          {zoneDriven ? (
            configuredZone === -1 ? (
              content === "setpoint"
                ? `Automatic fallback selected — current panel uses the shared setpoint/fallback zone, Zone ${(panel.zone ?? 0) + 1}.`
                : `Automatic fallback selected — current panel shows ${content} from Zone ${(panel.zone ?? panel.index) + 1}.`
            ) : (
              <>
                Selected zone: Zone {configuredZone + 1}. Current panel uses Zone {(panel.zone ?? 0) + 1}.
                {zones[configuredZone] && !zones[configuredZone].enabled && (
                  <span className="text-[hsl(var(--warning))]"> The selected zone is disabled, so fallback is active.</span>
                )}
              </>
            )
          ) : content === "relays" ? (
            "Shows the number of active relays; no source zone is needed."
          ) : content === "none" ? (
            "Panel display is disabled."
          ) : null}
          {zoneDriven && (panel.zone ?? 0) >= zoneCount && (
            <span className="text-[hsl(var(--warning))]">
              {" "}
              The resolved zone does not exist yet.
            </span>
          )}
        </p>

        <Separator />

        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => void save()} disabled={busy}>
            <Save className="h-3.5 w-3.5" />
            Save
          </Button>
          <Button size="sm" variant="outline" onClick={() => void test()} disabled={busy || !enabled}>
            <Play className="h-3.5 w-3.5" />
            Test 8888
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}


/**
 * Panels leave the factory at address 1, which is also the sensor's default, so
 * a fresh panel never answers the configured 2/3/4 and simply shows its
 * power-on "0". This card finds a panel on the bus and re-addresses it.
 *
 * A write to the address register changes EVERY panel currently sitting on the
 * bus at the "from" address, so only one panel may be powered at that address.
 */
function ProvisioningCard() {
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(2);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const probe = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await api.probeDisplay(from);
      if (r.ok) {
        setResult(`Panel answered at ${from}: model ${r.model}, hardware ${r.hardware}, software ${r.software}`);
        toast.success(`Panel found at address ${from}`);
      } else {
        setResult(r.error ?? `No panel answered at ${from}`);
        toast.error(`No panel answered at ${from}`);
      }
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Probe failed");
    } finally {
      setBusy(false);
    }
  };

  const readdress = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await api.setDisplayAddress(from, to);
      if (r.ok) {
        setResult(`Panel re-addressed from ${from} to ${to} — the new address is saved in the panel.`);
        toast.success(`Panel now answers at ${to}`);
      } else {
        setResult(r.error ?? "Panel did not acknowledge");
        toast.error("Panel did not acknowledge");
      }
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Re-address failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-white/[0.08] bg-card/80">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Hash className="h-4 w-4" />
          Panel provisioning
        </CardTitle>
        <CardDescription>
          Every panel leaves the factory at address 1. Find it on the bus, then give it a new address
          that survives a power cycle.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="p-from" className="text-xs">
              Panel currently at
            </Label>
            <Input
              id="p-from"
              type="number"
              min={1}
              max={254}
              value={from}
              onChange={(e) => setFrom(Number((e.target as HTMLInputElement).value) || 1)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-to" className="text-xs">
              New address
            </Label>
            <Input
              id="p-to"
              type="number"
              min={1}
              max={254}
              value={to}
              onChange={(e) => setTo(Number((e.target as HTMLInputElement).value) || 1)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void probe()} disabled={busy}>
            <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
            Probe address {from}
          </Button>
          <Button size="sm" onClick={() => void readdress()} disabled={busy || from === to}>
            <Save className="h-3.5 w-3.5" />
            Re-address {from} → {to}
          </Button>
        </div>

        {result && <p className="font-mono text-xs text-zinc-400">{result}</p>}

        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <p className="text-sm text-amber-200/80">
            Re-addressing writes the address register, so <strong>every</strong> panel currently
            answering at address {from} changes to {to} at the same time. Power only one panel at that
            address — or set the address from the panel buttons instead (hold SW2, cycle to Address).
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Displays() {
  const [data, setData] = useState<DisplaysResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [setpointZone, setSetpointZone] = useState(0);
  const [refreshSec, setRefreshSec] = useState(3);

  const load = async () => {
    setBusy(true);
    try {
      const d = await api.displays();
      setData(d);
      setSetpointZone(d.setpointZone);
      setRefreshSec(d.refreshSec);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not read panel config");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const saveGlobal = async () => {
    setBusy(true);
    try {
      await api.saveDisplays({ setpointZone, refreshSec });
      toast.success("Panel settings saved");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  };

  const zoneCount = data?.zoneCount ?? 0;

  return (
    <div className="space-y-6">
      {/* ---- status strip ------------------------------------------------ */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="border-white/[0.08] bg-card/80 shadow-glow">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Panels</CardTitle>
            <PanelTop className="h-4 w-4 text-zinc-500" />
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-semibold tracking-tight">
              {data ? data.count : "—"}
            </div>
            <p className="mt-1 text-xs text-zinc-500">on the shared RS485 bus</p>
          </CardContent>
        </Card>

        <Card className="border-white/[0.08] bg-card/80 shadow-glow">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Writes sent</CardTitle>
            <RefreshCw className="h-4 w-4 text-zinc-500" />
          </CardHeader>
          <CardContent>
            <div className="font-mono text-2xl font-semibold tracking-tight text-teal-300">
              {data ? data.writes : "—"}
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              every {data?.refreshSec ?? "—"} s per panel
            </p>
          </CardContent>
        </Card>

        <Card className="border-white/[0.08] bg-card/80 shadow-glow">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Failed writes</CardTitle>
            <AlertTriangle className="h-4 w-4 text-zinc-500" />
          </CardHeader>
          <CardContent>
            <div
              className={cn(
                "font-mono text-2xl font-semibold tracking-tight",
                data && data.fails > 0 ? "text-destructive" : "text-[hsl(var(--success))]"
              )}
            >
              {data ? data.fails : "—"}
            </div>
            <p className="mt-1 truncate text-xs text-zinc-500">
              {data?.lastError || "no errors"}
            </p>
          </CardContent>
        </Card>

        <Card className="border-white/[0.08] bg-card/80 shadow-glow">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Bus state</CardTitle>
            <Hash className="h-4 w-4 text-zinc-500" />
          </CardHeader>
          <CardContent>
            <div
              className={cn(
                "text-2xl font-semibold tracking-tight",
                data && data.conflict >= 0 ? "text-destructive" : "text-[hsl(var(--success))]"
              )}
            >
              {data ? (data.conflict >= 0 ? "Conflict" : "Clean") : "—"}
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              {data && data.conflict >= 0
                ? `panel ${data.conflict + 1} shares an address`
                : "no address clashes"}
            </p>
          </CardContent>
        </Card>
      </div>

      {data && data.conflict >= 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Panel {data.conflict + 1} uses an address already taken by a sensor or another panel. Two
            devices answering one address will corrupt both conversations — change one of them.
          </span>
        </div>
      )}

      {/* ---- panels ------------------------------------------------------- */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {(data?.displays ?? []).map((p) => (
          <PanelCard
            key={p.index}
            panel={p}
            zoneCount={zoneCount}
            zones={data?.zones ?? []}
            onSaved={() => void load()}
          />
        ))}
        {data && data.displays.length === 0 && (
          <Card className="border-white/[0.08] bg-card/80 md:col-span-2 xl:col-span-3">
            <CardContent className="py-12 text-center text-sm text-zinc-500">
              No panels configured. Set the panel count below.
            </CardContent>
          </Card>
        )}
      </div>

      {/* ---- global ------------------------------------------------------- */}
      <Card className="border-white/[0.08] bg-card/80">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Target className="h-4 w-4" />
            Shared settings
          </CardTitle>
          <CardDescription>
            Applies to every panel on the bus. The panels must run at the same baud rate and frame
            format as the sensors, since they share UART1.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="d-count" className="text-xs">
                Panel count
              </Label>
              <Input
                id="d-count"
                type="number"
                min={0}
                max={4}
                value={data?.count ?? 0}
                onChange={(e) => void api
                  .saveDisplays({ count: Number((e.target as HTMLInputElement).value) || 0 })
                  .then(() => load())}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="d-zone" className="text-xs">
                Setpoint / fallback zone
              </Label>
              <Select
                id="d-zone"
                value={String(setpointZone)}
                onValueChange={(v) => setSetpointZone(Number(v))}
                options={Array.from({ length: zoneCount }, (_, i) => ({
                  value: String(i),
                  label: `Zone ${i + 1}`,
                }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="d-refresh" className="text-xs">
                Refresh (seconds)
              </Label>
              <Input
                id="d-refresh"
                type="number"
                min={1}
                max={600}
                value={refreshSec}
                onChange={(e) => setRefreshSec(Number((e.target as HTMLInputElement).value) || 3)}
              />
            </div>
          </div>
          <Button onClick={() => void saveGlobal()} disabled={busy}>
            <Save className="h-4 w-4" />
            Save shared settings
          </Button>
        </CardContent>
      </Card>

      {/* ---- provisioning ------------------------------------------------- */}
      <ProvisioningCard />

      {/* ---- wiring note -------------------------------------------------- */}
      <Card className="border-white/[0.08] bg-card/80">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Wiring &amp; addressing</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="text-zinc-400">Bus</TableCell>
                <TableCell className="font-mono text-xs">UART1 · TX 17 · RX 18 · shared with sensors</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="text-zinc-400">Baud / frame</TableCell>
                <TableCell className="font-mono text-xs">must match the sensor setting</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="text-zinc-400">Factory address</TableCell>
                <TableCell className="font-mono text-xs">
                  1 on every panel — collides with the sensor, so re-address first
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="text-zinc-400">Default here</TableCell>
                <TableCell className="font-mono text-xs">2 · 3 · 4 (temperature · humidity · setpoint)</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="text-zinc-400">Digits</TableCell>
                <TableCell className="font-mono text-xs">4 positions, one decimal-point LED each</TableCell>
              </TableRow>
            </TableBody>
          </Table>
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p className="text-sm text-amber-200/80">
              Every device on the bus needs a unique address. The panels ship at address 1, which is
              the sensor's default, and a panel that has not been re-addressed just shows its
              power-on <span className="font-mono">0</span>. Set them to 2, 3 and 4 — from the
              front-panel buttons (hold SW2, cycle to Address) or with the provisioning tool below —
              before relying on this page.
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={busy}>
          <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
          Refresh
        </Button>
      </div>
    </div>
  );
}
