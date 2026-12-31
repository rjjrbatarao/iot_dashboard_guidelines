import { useEffect, useMemo, useState } from "preact/hooks";
import { toast } from "@/components/ui/sonner";
import {
  AlertTriangle,
  Droplets,
  Fan,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Thermometer,
} from "lucide-react";
import { api, ApiError, sensorStatusLabel, type ZoneInfo } from "@/lib/api";
import { useLiveStatus } from "@/lib/status-context";
import { cn, humanDuration } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

interface Draft {
  address: number;
  zone: string;
  setpoint: number;
  hysteresis: number;
  relays: number[];
  enabled: boolean;
}

const emptyDraft = (index: number): Draft => ({
  address: Math.min(247, index + 1),
  zone: `Zone ${index + 1}`,
  setpoint: 30,
  hysteresis: 0.5,
  relays: [],
  enabled: true,
});

/**
 * Multi-select relay chips.
 *
 * A zone may drive several fans at once, so this is a set, not a single choice:
 * clicking a chip toggles it. Relays shared by two zones are OR-ed by the
 * firmware, which is what lets one sensor cool two rooms.
 */
function RelayPicker({
  value,
  onChange,
  disabled,
}: {
  value: number[];
  onChange: (v: number[]) => void;
  disabled?: boolean;
}) {
  const toggle = (n: number) => {
    if (disabled) return;
    onChange(
      value.includes(n)
        ? value.filter((x) => x !== n)
        : [...value, n].sort((a, b) => a - b)
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      {Array.from({ length: 6 }, (_, i) => i + 1).map((n) => {
        const on = value.includes(n);
        return (
          <button
            key={n}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => toggle(n)}
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-md border text-xs font-medium tabular-nums transition-colors",
              on
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input text-muted-foreground hover:bg-accent hover:text-accent-foreground",
              disabled && "cursor-not-allowed opacity-50"
            )}
            title={on ? `Relay ${n} assigned — click to remove` : `Assign relay ${n}`}
          >
            {n}
          </button>
        );
      })}
      {value.length === 0 && (
        <span className="pl-1 text-[0.7rem] text-muted-foreground">none</span>
      )}
    </div>
  );
}

function ZoneForm({
  draft,
  setDraft,
  submitting,
  onSubmit,
  onCancel,
  mode,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  submitting: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  mode: "add" | "edit";
}) {
  const unit = "°C";
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="z-address">Modbus address</Label>
          <Input
            id="z-address"
            type="number"
            min={1}
            max={247}
            value={draft.address}
            onChange={(e) => setDraft({ ...draft, address: Number(e.target.value) || 1 })}
          />
          <p className="text-[0.7rem] text-muted-foreground">1–247. Factory default is 1.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="z-name">Zone</Label>
          <Input
            id="z-name"
            maxLength={24}
            value={draft.zone}
            onChange={(e) => setDraft({ ...draft, zone: e.target.value })}
            placeholder="e.g. Server room"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="z-set">Setpoint</Label>
          <Input
            id="z-set"
            type="number"
            step="0.1"
            value={draft.setpoint}
            onChange={(e) => setDraft({ ...draft, setpoint: Number(e.target.value) })}
          />
          <p className="text-[0.7rem] text-muted-foreground">Threshold in {unit} (or %RH in humidity mode).</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="z-hyst">Hysteresis</Label>
          <Input
            id="z-hyst"
            type="number"
            step="0.1"
            min={0}
            value={draft.hysteresis}
            onChange={(e) => setDraft({ ...draft, hysteresis: Number(e.target.value) || 0 })}
          />
          <p className="text-[0.7rem] text-muted-foreground">Dead-band around the setpoint.</p>
        </div>
      </div>

      <Separator />

      <div className="space-y-2">
        <Label>Relays to activate</Label>
        <RelayPicker
          value={draft.relays}
          onChange={(v) => setDraft({ ...draft, relays: v })}
        />
        <p className="text-[0.7rem] text-muted-foreground">
          Select one or more fan relays this zone drives, or leave none for a read-only zone.
          Relays shared by several zones are OR-ed, so any of them keeps the fan running.
        </p>
      </div>

      <div className="flex items-center justify-between rounded-md border p-3">
        <div className="space-y-0.5">
          <Label htmlFor="z-enabled" className="cursor-pointer">
            Zone enabled
          </Label>
          <p className="text-[0.7rem] text-muted-foreground">Disabled zones are skipped by the poll and the engine.</p>
        </div>
        <Switch
          id="z-enabled"
          checked={draft.enabled}
          onCheckedChange={(v) => setDraft({ ...draft, enabled: v })}
        />
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
        <Button onClick={onSubmit} disabled={submitting}>
          {submitting ? <RefreshCw className="animate-spin" /> : mode === "add" ? <Plus /> : <Save />}
          {mode === "add" ? "Add zone" : "Save changes"}
        </Button>
      </DialogFooter>
    </div>
  );
}

export default function Zones() {
  const { status, refresh } = useLiveStatus();
  const [addOpen, setAddOpen] = useState(false);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft(0));
  const [submitting, setSubmitting] = useState(false);
  const [readdressing, setReaddressing] = useState<number | null>(null);
  const [newAddr, setNewAddr] = useState<number>(1);

  const zones = status?.zones ?? [];
  const unit = status?.control.unit ?? "°C";

  useEffect(() => {
    if (!addOpen && editIndex === null) setDraft(emptyDraft(zones.length));
  }, [addOpen, editIndex, zones.length]);

  const stats = useMemo(() => {
    const online = zones.filter((z) => z.valid).length;
    const alarms = zones.filter((z) => z.alarm).length;
    const assigned = zones.filter((z) => (z.relays?.length ?? 0) > 0).length;
    return { online, alarms, assigned };
  }, [zones]);

  const submitAdd = async () => {
    setSubmitting(true);
    try {
      await api.zoneAdd({
        address: draft.address,
        zone: draft.zone.trim() || `Zone ${zones.length + 1}`,
        setpoint: draft.setpoint,
        hysteresis: draft.hysteresis,
        relays: draft.relays,
        enabled: draft.enabled,
      });
      toast.success(`Zone added at address ${draft.address}`);
      setAddOpen(false);
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not add zone");
    } finally {
      setSubmitting(false);
    }
  };

  const submitEdit = async () => {
    if (editIndex === null) return;
    setSubmitting(true);
    try {
      await api.zoneUpdate({
        index: editIndex,
        address: draft.address,
        zone: draft.zone.trim(),
        setpoint: draft.setpoint,
        hysteresis: draft.hysteresis,
        relays: draft.relays,
        enabled: draft.enabled,
      });
      toast.success("Zone saved");
      setEditIndex(null);
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save zone");
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async (z: ZoneInfo) => {
    if (!window.confirm(`Delete zone "${z.name}" (Modbus address ${z.address})?`)) return;
    try {
      await api.zoneDelete(z.index);
      toast.success("Zone deleted");
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not delete zone");
    }
  };

  const toggleEnabled = async (z: ZoneInfo, enabled: boolean) => {
    try {
      await api.zoneUpdate({
        index: z.index,
        address: z.address,
        zone: z.name,
        setpoint: z.setpoint,
        hysteresis: z.hysteresis,
        relays: z.relays ?? [],
        enabled,
      });
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not update zone");
    }
  };

  const assignRelays = async (z: ZoneInfo, relays: number[]) => {
    try {
      await api.zoneUpdate({
        index: z.index,
        address: z.address,
        zone: z.name,
        setpoint: z.setpoint,
        hysteresis: z.hysteresis,
        relays,
        enabled: z.enabled,
      });
      toast.success(
        relays.length
          ? `Zone "${z.name}" → ${relays.length === 1 ? "relay" : "relays"} ${relays.join(", ")}`
          : `Relays cleared for "${z.name}"`
      );
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not assign relays");
    }
  };

  const writeAddress = async () => {
    if (readdressing === null) return;
    try {
      const r = await api.zoneSetAddress(readdressing, newAddr);
      if (r.ok) toast.success(`Address written · ${r.note}`);
      else toast.error(r.note || "Sensor did not acknowledge");
      setReaddressing(null);
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not write address");
    }
  };

  const editing = editIndex !== null ? zones.find((z) => z.index === editIndex) : undefined;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">Zones</div>
            <div className="text-2xl font-semibold tabular-nums">{zones.length}</div>
            <div className="text-xs text-muted-foreground">max 16 on one RS485 bus</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">Online</div>
            <div className="text-2xl font-semibold tabular-nums text-[hsl(var(--success))]">{stats.online}</div>
            <div className="text-xs text-muted-foreground">answering Modbus polls</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">In alarm</div>
            <div className={cn("text-2xl font-semibold tabular-nums", stats.alarms ? "text-destructive" : "")}>
              {stats.alarms}
            </div>
            <div className="text-xs text-muted-foreground">above setpoint + hysteresis</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-[0.7rem] font-medium uppercase tracking-wide text-muted-foreground">Relays assigned</div>
            <div className="text-2xl font-semibold tabular-nums">{stats.assigned}</div>
            <div className="text-xs text-muted-foreground">of 6 available</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Thermometer className="h-4 w-4" /> Zones &amp; sensors
            </CardTitle>
            <CardDescription>
              One row per RS485 Modbus-RTU sensor. Address 0x0000 = humidity, 0x0001 = temperature (int16 / 10).
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void refresh()} title="Poll every sensor now">
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" /> Add zone
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">On</TableHead>
                <TableHead>Zone</TableHead>
                <TableHead className="text-right">Addr</TableHead>
                <TableHead className="text-right">Temp</TableHead>
                <TableHead className="text-right">Humidity</TableHead>
                <TableHead className="text-right">Setpoint</TableHead>
                <TableHead className="text-right">Hyst.</TableHead>
                <TableHead>Relay</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="w-28" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {zones.map((z) => (
                <TableRow key={z.index} className={cn(!z.enabled && "opacity-55")}>
                  <TableCell>
                    <Switch checked={z.enabled} onCheckedChange={(v) => void toggleEnabled(z, v)} />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "h-2 w-2 shrink-0 rounded-full",
                          !z.enabled ? "bg-muted-foreground/40" : !z.valid ? "bg-[hsl(var(--warning))]" : z.alarm ? "bg-destructive" : "bg-[hsl(var(--success))]"
                        )}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{z.name}</div>
                        <div className="truncate text-[0.7rem] text-muted-foreground">
                          {z.enabled ? sensorStatusLabel(z.status) : "disabled"}
                          {z.valid && z.lastOkAgeSec > 0 && ` · ${humanDuration(z.lastOkAgeSec)} ago`}
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <span className="tabular-nums text-sm">{z.address}</span>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="Rewrite this sensor's Modbus address over the bus (function 0x06)"
                        onClick={() => {
                          setReaddressing(z.index);
                          setNewAddr(z.address);
                        }}
                      >
                        <Radio className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {z.temperature == null ? "—" : `${z.temperature.toFixed(1)}`}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {z.humidity == null ? "—" : `${z.humidity.toFixed(1)}`}
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-medium">
                    {z.setpoint.toFixed(1)} {unit}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    ±{z.hysteresis.toFixed(1)}
                  </TableCell>
                  <TableCell>
                    <RelayPicker
                      value={z.relays ?? []}
                      onChange={(v) => void assignRelays(z, v)}
                      disabled={!z.enabled}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      {z.alarm ? (
                        <Badge variant="destructive" className="gap-1">
                          <AlertTriangle className="h-3 w-3" /> alarm
                        </Badge>
                      ) : z.valid ? (
                        <Badge variant="success">ok</Badge>
                      ) : (
                        <Badge variant="muted">{sensorStatusLabel(z.status)}</Badge>
                      )}
                      {z.fanOn && (
                        <Badge variant="outline" className="gap-1">
                          <Fan className="h-3 w-3" /> fan {humanDuration(z.fanRemainingSec)}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="Edit zone"
                        onClick={() => {
                          setDraft({
                            address: z.address,
                            zone: z.name,
                            setpoint: z.setpoint,
                            hysteresis: z.hysteresis,
                            relays: z.relays ?? [],
                            enabled: z.enabled,
                          });
                          setEditIndex(z.index);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon-sm" title="Delete zone" onClick={() => void remove(z)}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {!zones.length && (
                <TableRow>
                  <TableCell colSpan={10} className="py-12 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <Radio className="h-8 w-8 text-muted-foreground" />
                      <div>
                        <p className="text-sm font-medium">No zones yet</p>
                        <p className="text-xs text-muted-foreground">
                          Add the first RS485 sensor — the factory default address is 1.
                        </p>
                      </div>
                      <Button size="sm" onClick={() => setAddOpen(true)}>
                        <Plus className="h-4 w-4" /> Add zone
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>

        <CardFooter className="flex-wrap justify-between gap-2 border-t pt-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Search className="h-3 w-3" /> Polling every {status?.modbus.pollMs ?? "—"} ms, {status?.modbus.retries ?? 0}{" "}
            retries, {status?.modbus.timeoutMs ?? 0} ms timeout
          </span>
          <span className="flex items-center gap-1.5">
            <Droplets className="h-3 w-3" /> Control unit: {status?.control.label ?? "—"}
          </span>
        </CardFooter>
      </Card>

      {/* ---- add dialog ---- */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add a zone</DialogTitle>
            <DialogDescription>
              Each row is one RS485 Modbus sensor on the shared bus. Setpoint and relay are stored on the device.
            </DialogDescription>
          </DialogHeader>
          <ZoneForm
            draft={draft}
            setDraft={setDraft}
            submitting={submitting}
            onSubmit={submitAdd}
            onCancel={() => setAddOpen(false)}
            mode="add"
          />
        </DialogContent>
      </Dialog>

      {/* ---- edit dialog ---- */}
      <Dialog open={editIndex !== null} onOpenChange={(o) => !o && setEditIndex(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit {editing?.name ?? "zone"}</DialogTitle>
            <DialogDescription>Changes are written to NVS and take effect on the next poll.</DialogDescription>
          </DialogHeader>
          <ZoneForm
            draft={draft}
            setDraft={setDraft}
            submitting={submitting}
            onSubmit={submitEdit}
            onCancel={() => setEditIndex(null)}
            mode="edit"
          />
        </DialogContent>
      </Dialog>

      {/* ---- re-address dialog ---- */}
      <Dialog open={readdressing !== null} onOpenChange={(o) => !o && setReaddressing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change sensor address</DialogTitle>
            <DialogDescription>
              Sends <span className="font-mono">06 01 00 &lt;addr&gt;</span> (function 0x06, register 0x0100) to the
              sensor currently at address {editing?.address ?? zones.find((z) => z.index === readdressing)?.address}.
              Power-cycle the sensor afterwards for the change to latch.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="new-addr">New Modbus address (1–247)</Label>
            <Input
              id="new-addr"
              type="number"
              min={1}
              max={247}
              value={newAddr}
              onChange={(e) => setNewAddr(Number(e.target.value) || 1)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReaddressing(null)}>
              Cancel
            </Button>
            <Button onClick={() => void writeAddress()}>
              <Radio className="h-4 w-4" /> Write to sensor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
