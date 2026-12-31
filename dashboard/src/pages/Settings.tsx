import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { toast } from "@/components/ui/sonner";
import {
  BellRing,
  CalendarClock,
  Clock,
  Cog,
  Cpu,
  Droplets,
  Fan,
  KeyRound,
  Power,
  Radio,
  RotateCcw,
  Save,
  ShieldAlert,
  Sun,
  Thermometer,
  Timer,
  Wifi,
} from "lucide-react";
import { api, ApiError, type SettingsResponse, type WifiMode } from "@/lib/api";
import { useLiveStatus } from "@/lib/status-context";
import { cn, hhMmToMinutes, minutesToHhMm } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select } from "@/components/ui/select";

// ---------------------------------------------------------------------------
//  small building blocks
// ---------------------------------------------------------------------------

function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ComponentChildren;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)}>
      <Label>{label}</Label>
      {children}
      {hint && <p className="text-[0.7rem] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ToggleRow({
  title,
  hint,
  checked,
  onCheckedChange,
}: {
  title: string;
  hint: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
      <div className="min-w-0 space-y-0.5">
        <Label className="cursor-pointer">{title}</Label>
        <p className="text-[0.7rem] leading-snug text-muted-foreground">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
}) {
  return (
    <div className="relative">
      <Input
        type="number"
        value={Number.isFinite(value) ? value : 0}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
        className={cn(suffix && "pr-14")}
      />
      {suffix && (
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          {suffix}
        </span>
      )}
    </div>
  );
}

function PinSelect({
  value,
  onChange,
  options,
  allowNone = false,
}: {
  value: number;
  onChange: (pin: number) => void;
  options: number[];
  allowNone?: boolean;
}) {
  const pins = options.includes(value) || value < 0 ? options : [value, ...options];
  const choices = [
    ...(allowNone ? [{ value: "-1", label: "Not used" }] : []),
    ...pins.map((pin) => ({ value: String(pin), label: `GPIO ${pin}` })),
  ];
  return <Select value={String(value)} onValueChange={(v) => onChange(Number(v))} options={choices} />;
}

function TimeInput({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  const [text, setText] = useState(minutesToHhMm(value));
  useEffect(() => setText(minutesToHhMm(value)), [value]);
  return (
    <Input
      type="time"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const m = hhMmToMinutes(e.target.value);
        if (m !== null) onChange(m);
      }}
      className="tabular-nums"
    />
  );
}

// ---------------------------------------------------------------------------

interface Form {
  wifiMode: WifiMode;
  staSsid: string;
  staPass: string;
  apSsid: string;
  apPass: string;
  staRetryMin: number;
  staTimeoutSec: number;
  username: string;
  password: string;
  controlMode: "temperature" | "humidity";
  runSec: number;
  rearmSec: number;
  scheduleEnabled: boolean;
  fromMin: number;
  toMin: number;
  buzzerEnabled: boolean;
  buzzerPassive: boolean;
  beepMs: number;
  gapMs: number;
  repeats: number;
  baud: number;
  parity: string;
  dataBits: number;
  stopBits: number;
  pollMs: number;
  timeoutMs: number;
  retries: number;
  tzOffsetMin: number;
  autoSyncRtc: boolean;
  ntpServer: string;
  relayHigh: boolean[];
  relayPins: number[];
  buzzerPin: number;
  buzzerNegativePin: number;
  rs485TxPin: number;
  rs485RxPin: number;
  rs485DePin: number;
  i2cSdaPin: number;
  i2cSclPin: number;
  gpioOptions: number[];
}

const blank: Form = {
  wifiMode: "sta_fallback_ap",
  staSsid: "",
  staPass: "",
  apSsid: "GH-FanCtrl",
  apPass: "",
  staRetryMin: 5,
  staTimeoutSec: 20,
  username: "admin",
  password: "admin",
  controlMode: "temperature",
  runSec: 300,
  rearmSec: 10,
  scheduleEnabled: true,
  fromMin: 360,
  toMin: 1200,
  buzzerEnabled: true,
  buzzerPassive: true,
  beepMs: 120,
  gapMs: 80,
  repeats: 3,
  baud: 9600,
  parity: "none",
  dataBits: 8,
  stopBits: 1,
  pollMs: 2000,
  timeoutMs: 200,
  retries: 2,
  tzOffsetMin: 480,
  autoSyncRtc: true,
  ntpServer: "pool.ntp.org",
  relayHigh: [true, true, true, true, true, true],
  relayPins: [21, 14, 13, 12, 11, 10],
  buzzerPin: 2,
  buzzerNegativePin: 1,
  rs485TxPin: 17,
  rs485RxPin: 18,
  rs485DePin: -1,
  i2cSdaPin: 8,
  i2cSclPin: 9,
  gpioOptions: [],
};

function fromResponse(s: SettingsResponse): Form {
  const gpio = s.gpio;
  return {
    wifiMode: s.wifi.mode,
    staSsid: s.wifi.staSsid ?? "",
    staPass: s.wifi.staPass ?? "",
    apSsid: s.wifi.apSsid ?? "",
    apPass: s.wifi.apPass ?? "",
    staRetryMin: s.wifi.staRetryMin,
    staTimeoutSec: s.wifi.staTimeoutSec,
    username: s.auth.username,
    password: s.auth.password,
    controlMode: s.control.mode,
    runSec: s.control.runSec,
    rearmSec: s.control.rearmSec,
    scheduleEnabled: s.control.scheduleEnabled,
    fromMin: s.control.fromMin,
    toMin: s.control.toMin,
    buzzerEnabled: s.buzzer.enabled,
    buzzerPassive: s.buzzer.passive,
    beepMs: s.buzzer.beepMs,
    gapMs: s.buzzer.gapMs,
    repeats: s.buzzer.repeats,
    baud: s.modbus.baud,
    parity: s.modbus.parity,
    dataBits: s.modbus.dataBits,
    stopBits: s.modbus.stopBits,
    pollMs: s.modbus.pollMs,
    timeoutMs: s.modbus.timeoutMs,
    retries: s.modbus.retries,
    tzOffsetMin: s.time.tzOffsetMin,
    autoSyncRtc: s.time.autoSyncRtc,
    ntpServer: s.time.ntpServer,
    relayHigh: (s.relays ?? []).map((r) => r.activeHigh),
    relayPins: gpio?.relayPins ?? (s.relays ?? []).map((r) => r.pin),
    buzzerPin: gpio?.buzzerPin ?? s.buzzer.pin,
    buzzerNegativePin: gpio?.buzzerNegativePin ?? s.buzzer.negativePin,
    rs485TxPin: gpio?.rs485TxPin ?? s.modbus.txPin,
    rs485RxPin: gpio?.rs485RxPin ?? s.modbus.rxPin,
    rs485DePin: gpio?.rs485DePin ?? -1,
    i2cSdaPin: gpio?.i2cSdaPin ?? blank.i2cSdaPin,
    i2cSclPin: gpio?.i2cSclPin ?? blank.i2cSclPin,
    gpioOptions: gpio?.availablePins ?? [],
  };
}

export default function Settings() {
  const { status, refresh } = useLiveStatus();
  const [form, setForm] = useState<Form>(blank);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [manualTime, setManualTime] = useState("");

  const set = useCallback(<K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v })), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const s = await api.settings();
        if (alive) {
          setForm(fromResponse(s));
          setLoaded(true);
        }
      } catch (e) {
        toast.error(e instanceof ApiError ? e.message : "Could not load settings");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (status?.time.local) setManualTime(status.time.local.replace(" ", "T"));
  }, [status?.time.local]);

  const save = async (section: string, patch: Record<string, unknown>, msg: string) => {
    setSaving(section);
    try {
      const r = await api.saveSettings(patch);
      if (r.persisted === false) {
        toast.error(`Could not write settings to flash: ${r.error ?? "NVS write failed"}`);
        return;
      }
      if (r.restartPending) toast.success(`${msg} — restarting to apply the pin map`);
      else toast.success(r.wifiRestartPending ? `${msg} — the radio is restarting` : msg);
      if (!r.restartPending) await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save settings");
    } finally {
      setSaving(null);
    }
  };

  const relayPatch = useMemo(
    () => form.relayHigh.map((high, i) => ({ index: i + 1, activeHigh: high })),
    [form.relayHigh]
  );

  const gpioPatch = useMemo(
    () => ({
      gpio: {
        relayPins: form.relayPins,
        buzzerPin: form.buzzerPin,
        buzzerNegativePin: form.buzzerNegativePin,
        rs485TxPin: form.rs485TxPin,
        rs485RxPin: form.rs485RxPin,
        rs485DePin: form.rs485DePin,
        i2cSdaPin: form.i2cSdaPin,
        i2cSclPin: form.i2cSclPin,
      },
    }),
    [
      form.relayPins,
      form.buzzerPin,
      form.buzzerNegativePin,
      form.rs485TxPin,
      form.rs485RxPin,
      form.rs485DePin,
      form.i2cSdaPin,
      form.i2cSclPin,
    ]
  );

  const tzLabel = useMemo(() => {
    const sign = form.tzOffsetMin < 0 ? "-" : "+";
    const a = Math.abs(form.tzOffsetMin);
    return `UTC${sign}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
  }, [form.tzOffsetMin]);

  const syncNow = async () => {
    try {
      const r = await api.timeSync();
      if ("ok" in r && r.ok) toast.success(`Synced · ${r.iso}`);
      else toast.error("error" in r ? String(r.error) : "Sync failed");
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Sync failed");
    }
  };

  const setTime = async () => {
    const d = new Date(manualTime);
    if (Number.isNaN(d.getTime())) {
      toast.error("Pick a valid date and time");
      return;
    }
    try {
      // The device stores UTC; the browser hands us an epoch that already
      // includes the local offset, so send it straight through.
      await api.timeSet(Math.floor(d.getTime() / 1000));
      toast.success("RTC updated");
      await refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not set the time");
    }
  };

  const reboot = async () => {
    if (!window.confirm("Reboot the controller now?")) return;
    try {
      await api.reboot();
      toast.info("Rebooting… the page will reconnect");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Reboot failed");
    }
  };

  const factoryReset = async () => {
    if (!window.confirm("Factory reset? All zones, Wi-Fi and credentials return to defaults and the device reboots.")) return;
    try {
      await api.factoryReset();
      toast.info("Factory reset — rebooting");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Reset failed");
    }
  };

  if (!loaded) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
          <RotateCcw className="h-4 w-4 animate-spin" /> Loading configuration from the device…
        </CardContent>
      </Card>
    );
  }

  const SaveBar = ({ section, onClick, label }: { section: string; onClick: () => void; label: string }) => (
    <CardFooter className="border-t pt-4">
      <Button onClick={onClick} disabled={saving === section}>
        {saving === section ? <RotateCcw className="animate-spin" /> : <Save />}
        {label}
      </Button>
    </CardFooter>
  );

  return (
    <div className="space-y-6">
      <Tabs defaultValue="network" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="network">
            <Wifi className="mr-1.5 h-4 w-4" /> Network
          </TabsTrigger>
          <TabsTrigger value="time">
            <Clock className="mr-1.5 h-4 w-4" /> Time
          </TabsTrigger>
          <TabsTrigger value="control">
            <Fan className="mr-1.5 h-4 w-4" /> Control
          </TabsTrigger>
          <TabsTrigger value="buzzer">
            <BellRing className="mr-1.5 h-4 w-4" /> Buzzer
          </TabsTrigger>
          <TabsTrigger value="modbus">
            <Radio className="mr-1.5 h-4 w-4" /> Modbus
          </TabsTrigger>
          <TabsTrigger value="pins">
            <Cpu className="mr-1.5 h-4 w-4" /> Pins
          </TabsTrigger>
          <TabsTrigger value="relays">
            <Power className="mr-1.5 h-4 w-4" /> Relays
          </TabsTrigger>
          <TabsTrigger value="security">
            <KeyRound className="mr-1.5 h-4 w-4" /> Security
          </TabsTrigger>
          <TabsTrigger value="system">
            <Cog className="mr-1.5 h-4 w-4" /> System
          </TabsTrigger>
        </TabsList>

        {/* ---------------------------- network ---------------------------- */}
        <TabsContent value="network" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Wifi className="h-4 w-4" /> Wi-Fi role
              </CardTitle>
              <CardDescription>
                In <em>STA with AP fallback</em> the panel stays reachable on its own access point while the station
                link is retried every {form.staRetryMin} minute{form.staRetryMin === 1 ? "" : "s"}.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-3 sm:grid-cols-3">
                {(
                  [
                    { id: "ap_only", title: "AP only", hint: "No LAN. Time comes from the DS3231." },
                    { id: "sta_fallback_ap", title: "STA + AP fallback", hint: "Recommended. AP always available." },
                    { id: "sta_only", title: "STA only", hint: "No access point at all." },
                  ] as { id: WifiMode; title: string; hint: string }[]
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => set("wifiMode", m.id)}
                    className={cn(
                      "rounded-lg border p-3 text-left transition-colors",
                      form.wifiMode === m.id
                        ? "border-primary bg-primary/10"
                        : "hover:bg-accent hover:text-accent-foreground"
                    )}
                  >
                    <div className="text-sm font-medium">{m.title}</div>
                    <div className="mt-0.5 text-[0.7rem] leading-snug text-muted-foreground">{m.hint}</div>
                  </button>
                ))}
              </div>

              <Separator />

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Station SSID">
                  <Input
                    value={form.staSsid}
                    maxLength={32}
                    onChange={(e) => set("staSsid", e.target.value)}
                    placeholder="Your network name"
                  />
                </Field>
                <Field label="Station password">
                  <Input
                    type="password"
                    value={form.staPass}
                    maxLength={63}
                    onChange={(e) => set("staPass", e.target.value)}
                    placeholder="••••••••"
                  />
                </Field>
                <Field label="Access point SSID">
                  <Input
                    value={form.apSsid}
                    maxLength={32}
                    onChange={(e) => set("apSsid", e.target.value)}
                    placeholder="GH-FanCtrl"
                  />
                </Field>
                <Field label="Access point password" hint="Leave empty for an open AP. WPA2 needs 8–63 characters.">
                  <Input
                    type="password"
                    value={form.apPass}
                    maxLength={63}
                    onChange={(e) => set("apPass", e.target.value)}
                    placeholder="open network"
                  />
                </Field>
                <Field label="STA retry interval" hint="How long to wait after a failed attempt before retrying.">
                  <NumberInput
                    value={form.staRetryMin}
                    min={1}
                    max={1440}
                    suffix="min"
                    onChange={(v) => set("staRetryMin", v)}
                  />
                </Field>
                <Field label="STA connect timeout" hint="Give-up window before falling back to the AP.">
                  <NumberInput
                    value={form.staTimeoutSec}
                    min={5}
                    max={300}
                    suffix="s"
                    onChange={(v) => set("staTimeoutSec", v)}
                  />
                </Field>
              </div>
            </CardContent>
            <SaveBar
              section="wifi"
              label="Save & restart radio"
              onClick={() =>
                void save(
                  "wifi",
                  {
                    wifi: {
                      mode: form.wifiMode,
                      staSsid: form.staSsid,
                      staPass: form.staPass,
                      apSsid: form.apSsid,
                      apPass: form.apPass,
                      staRetryMin: form.staRetryMin,
                      staTimeoutSec: form.staTimeoutSec,
                    },
                  },
                  "Network settings saved"
                )
              }
            />
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Current link</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <div className="text-xs text-muted-foreground">Mode</div>
                <div className="font-medium">{status?.network.mode.replace(/_/g, " ")}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Station</div>
                <div className="font-medium">
                  {status?.network.staConnected ? status.network.ip || "connected" : status?.network.staConnecting ? "connecting…" : "down"}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Access point</div>
                <div className="font-medium">
                  {status?.network.apActive ? `${status.network.apSsid} · ${status.network.apIp}` : "off"}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Next retry</div>
                <div className="font-medium tabular-nums">
                  {status?.network.nextRetryInSec ? `${status.network.nextRetryInSec}s` : "—"}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ------------------------------ time ------------------------------ */}
        <TabsContent value="time" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Clock className="h-4 w-4" /> Time source
              </CardTitle>
              <CardDescription>
                The DS3231 is the authority. NTP only refines it while a station link is up, and the result is written
                back so an AP-only boot still has correct time.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Timezone offset" hint={tzLabel}>
                  <NumberInput
                    value={form.tzOffsetMin}
                    min={-840}
                    max={840}
                    step={15}
                    suffix="min"
                    onChange={(v) => set("tzOffsetMin", v)}
                  />
                </Field>
                <Field label="NTP server">
                  <Input
                    value={form.ntpServer}
                    maxLength={47}
                    onChange={(e) => set("ntpServer", e.target.value)}
                    placeholder="pool.ntp.org"
                  />
                </Field>
              </div>

              <ToggleRow
                title="Write NTP time into the DS3231"
                hint="Keeps the schedule correct after a power cycle with no internet."
                checked={form.autoSyncRtc}
                onCheckedChange={(v) => set("autoSyncRtc", v)}
              />

              <Separator />

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Device time now">
                  <div className="flex items-center gap-2">
                    <Badge variant={status?.time.synced ? "success" : "warning"}>
                      {status?.time.local ?? "—"}
                    </Badge>
                    <Badge variant="outline">source: {status?.time.source}</Badge>
                  </div>
                </Field>
                <Field label="Set manually" hint="Uses your browser's timezone.">
                  <div className="flex gap-2">
                    <Input type="datetime-local" value={manualTime} onChange={(e) => setManualTime(e.target.value)} />
                    <Button variant="outline" onClick={() => void setTime()}>
                      Set
                    </Button>
                  </div>
                </Field>
              </div>

              <div className="grid gap-2 rounded-lg border p-3 text-xs text-muted-foreground sm:grid-cols-3">
                <div>
                  <span className="font-medium text-foreground">RTC</span> {status?.time.rtcStatus}
                </div>
                <div>
                  <span className="font-medium text-foreground">Die temp</span>{" "}
                  {status?.time.rtcTemp != null ? `${status.time.rtcTemp.toFixed(2)} °C` : "—"}
                </div>
                <div>
                  <span className="font-medium text-foreground">Lost power</span>{" "}
                  {status?.time.rtcLostPower ? "yes — needs sync" : "no"}
                </div>
              </div>
            </CardContent>
            <CardFooter className="flex-wrap gap-2 border-t pt-4">
              <Button onClick={() => void save("time", { time: { tzOffsetMin: form.tzOffsetMin, autoSyncRtc: form.autoSyncRtc, ntpServer: form.ntpServer } }, "Time settings saved")} disabled={saving === "time"}>
                <Save /> Save time settings
              </Button>
              <Button variant="outline" onClick={() => void syncNow()}>
                <CalendarClock /> Sync now → DS3231
              </Button>
            </CardFooter>
          </Card>
        </TabsContent>

        {/* ----------------------------- control ----------------------------- */}
        <TabsContent value="control" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Fan className="h-4 w-4" /> What to control
              </CardTitle>
              <CardDescription>
                Exactly one quantity drives the fans. Only the selected one is evaluated against the zone setpoints.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    {
                      id: "temperature",
                      title: "Heat / Temperature",
                      hint: "Fan runs when the zone temperature rises above its setpoint.",
                      icon: Thermometer,
                    },
                    {
                      id: "humidity",
                      title: "Humidity",
                      hint: "Fan runs when relative humidity rises above its setpoint.",
                      icon: Droplets,
                    },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  const active = form.controlMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => set("controlMode", m.id)}
                      className={cn(
                        "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                        active ? "border-primary bg-primary/10" : "hover:bg-accent hover:text-accent-foreground"
                      )}
                    >
                      <Icon className={cn("mt-0.5 h-5 w-5 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
                      <div>
                        <div className="text-sm font-medium">{m.title}</div>
                        <div className="mt-0.5 text-[0.7rem] leading-snug text-muted-foreground">{m.hint}</div>
                      </div>
                      {active && <Badge variant="success" className="ml-auto">active</Badge>}
                    </button>
                  );
                })}
              </div>

              <Separator />

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Relay run duration" hint="How long the fan relay stays energised per trigger.">
                  <NumberInput value={form.runSec} min={1} max={86400} suffix="s" onChange={(v) => set("runSec", v)} />
                </Field>
                <Field label="Rest before re-arm" hint="Cooldown after a run before the fan may fire again.">
                  <NumberInput value={form.rearmSec} min={0} max={3600} suffix="s" onChange={(v) => set("rearmSec", v)} />
                </Field>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sun className="h-4 w-4" /> Daytime schedule
              </CardTitle>
              <CardDescription>
                Automatic relay control only runs inside this local-time window, so the fans stay quiet after dark.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <ToggleRow
                title="Limit control to a daytime window"
                hint="Off means 24/7 operation."
                checked={form.scheduleEnabled}
                onCheckedChange={(v) => set("scheduleEnabled", v)}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="From" hint={minutesToHhMm(form.fromMin)}>
                  <TimeInput value={form.fromMin} onChange={(m) => set("fromMin", m)} />
                </Field>
                <Field label="To" hint={minutesToHhMm(form.toMin)}>
                  <TimeInput value={form.toMin} onChange={(m) => set("toMin", m)} />
                </Field>
              </div>
              {form.toMin <= form.fromMin && (
                <p className="rounded-md border border-[hsl(var(--warning))]/40 bg-[hsl(var(--warning))]/10 px-3 py-2 text-xs text-[hsl(var(--warning))]">
                  The window crosses midnight ({minutesToHhMm(form.fromMin)} → {minutesToHhMm(form.toMin)} next day).
                </p>
              )}
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Timer className="h-3.5 w-3.5" />
                Right now the window is{" "}
                <Badge variant={status?.control.inWindow ? "success" : "warning"}>
                  {status?.control.inWindow ? "open" : "closed"}
                </Badge>
              </div>
            </CardContent>
            <SaveBar
              section="control"
              label="Save control settings"
              onClick={() =>
                void save(
                  "control",
                  {
                    control: {
                      mode: form.controlMode,
                      runSec: form.runSec,
                      rearmSec: form.rearmSec,
                      scheduleEnabled: form.scheduleEnabled,
                      fromMin: form.fromMin,
                      toMin: form.toMin,
                    },
                  },
                  "Control settings saved"
                )
              }
            />
          </Card>
        </TabsContent>

        {/* ----------------------------- buzzer ----------------------------- */}
        <TabsContent value="buzzer" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <BellRing className="h-4 w-4" /> Buzzer
              </CardTitle>
              <CardDescription>
                Threshold chirps plus distinct restarting (two descending tones) and boot-complete (three ascending tones) cues. Assign the signal and negative return pins under Pins.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <ToggleRow
                title="Buzzer enabled"
                hint="Mute alarms and startup/restart cues while keeping the relay control running."
                checked={form.buzzerEnabled}
                onCheckedChange={(v) => set("buzzerEnabled", v)}
              />
              <ToggleRow
                title="Passive piezo buzzer"
                hint="On = LEDC tones with pitch sequences. Off = active module driven HIGH/LOW; cues use distinct rhythms."
                checked={form.buzzerPassive}
                onCheckedChange={(v) => set("buzzerPassive", v)}
              />
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Beep length">
                  <NumberInput value={form.beepMs} min={10} max={5000} suffix="ms" onChange={(v) => set("beepMs", v)} />
                </Field>
                <Field label="Gap between beeps">
                  <NumberInput value={form.gapMs} min={0} max={5000} suffix="ms" onChange={(v) => set("gapMs", v)} />
                </Field>
                <Field label="Repeats">
                  <NumberInput value={form.repeats} min={1} max={20} onChange={(v) => set("repeats", v)} />
                </Field>
              </div>
            </CardContent>
            <CardFooter className="flex-wrap gap-2 border-t pt-4">
              <Button onClick={() => void save("buzzer", { buzzer: { enabled: form.buzzerEnabled, passive: form.buzzerPassive, beepMs: form.beepMs, gapMs: form.gapMs, repeats: form.repeats } }, "Buzzer saved")} disabled={saving === "buzzer"}>
                <Save /> Save buzzer
              </Button>
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    await api.buzzerTest(form.repeats);
                    toast.success("Test chirp sent");
                  } catch (e) {
                    toast.error(e instanceof ApiError ? e.message : "Test failed");
                  }
                }}
              >
                <BellRing /> Test
              </Button>
            </CardFooter>
          </Card>
        </TabsContent>

        {/* ----------------------------- modbus ----------------------------- */}
        <TabsContent value="modbus" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Radio className="h-4 w-4" /> RS485 Modbus-RTU
              </CardTitle>
              <CardDescription>
                UART1 — assign TX, RX, and the optional direction pin under Pins. The sensor supports
                2400 / 4800 / 9600 baud and 8N1 by default.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Baud rate">
                  <Select
                    value={String(form.baud)}
                    onValueChange={(v) => set("baud", Number(v))}
                    options={[{ value: "2400", label: "2400" }, { value: "4800", label: "4800" }, { value: "9600", label: "9600 (default)" }]}
                  />
                </Field>
                <Field label="Parity">
                  <Select
                    value={form.parity}
                    onValueChange={(v) => set("parity", v)}
                    options={[{ value: "none", label: "None" }, { value: "even", label: "Even" }, { value: "odd", label: "Odd" }]}
                  />
                </Field>
                <Field label="Data bits">
                  <Select
                    value={String(form.dataBits)}
                    onValueChange={(v) => set("dataBits", Number(v))}
                    options={[5, 6, 7, 8].map((n) => ({ value: String(n), label: String(n) }))}
                  />
                </Field>
                <Field label="Stop bits">
                  <Select
                    value={String(form.stopBits)}
                    onValueChange={(v) => set("stopBits", Number(v))}
                    options={[{ value: "1", label: "1" }, { value: "2", label: "2" }]}
                  />
                </Field>
                <Field label="Poll interval" hint="Per zone, round-robin across the bus.">
                  <NumberInput value={form.pollMs} min={200} max={60000} step={100} suffix="ms" onChange={(v) => set("pollMs", v)} />
                </Field>
                <Field label="Reply timeout">
                  <NumberInput value={form.timeoutMs} min={50} max={2000} step={10} suffix="ms" onChange={(v) => set("timeoutMs", v)} />
                </Field>
                <Field label="Retries">
                  <NumberInput value={form.retries} min={0} max={10} onChange={(v) => set("retries", v)} />
                </Field>
                <Field label="Last frame on the wire">
                  <code className="block break-all rounded-md bg-muted px-2 py-1.5 text-[0.7rem] leading-snug">
                    {status?.modbus.lastFrame || "—"}
                  </code>
                </Field>
              </div>
            </CardContent>
            <SaveBar
              section="modbus"
              label="Save Modbus settings"
              onClick={() =>
                void save(
                  "modbus",
                  {
                    modbus: {
                      baud: form.baud,
                      parity: form.parity,
                      dataBits: form.dataBits,
                      stopBits: form.stopBits,
                      pollMs: form.pollMs,
                      timeoutMs: form.timeoutMs,
                      retries: form.retries,
                    },
                  },
                  "Modbus settings saved"
                )
              }
            />
          </Card>
        </TabsContent>

        {/* ------------------------------ pins ------------------------------ */}
        <TabsContent value="pins" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Cpu className="h-4 w-4" /> GPIO pin assignment
              </CardTitle>
              <CardDescription>
                Match the controller to your board. Each GPIO can be assigned only once. Boot, flash, PSRAM, USB,
                and console pins are not offered. Saving a changed map restarts the controller safely.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-3">
                <h3 className="text-sm font-medium">Relay outputs</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {form.relayPins.map((pin, i) => (
                    <Field key={i} label={`Relay ${i + 1}`}>
                      <PinSelect
                        value={pin}
                        options={form.gpioOptions}
                        onChange={(next) => {
                          const pins = [...form.relayPins];
                          pins[i] = next;
                          set("relayPins", pins);
                        }}
                      />
                    </Field>
                  ))}
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="Buzzer signal">
                  <PinSelect value={form.buzzerPin} options={form.gpioOptions} onChange={(v) => set("buzzerPin", v)} />
                </Field>
                <Field label="Buzzer negative return">
                  <PinSelect value={form.buzzerNegativePin} options={form.gpioOptions} onChange={(v) => set("buzzerNegativePin", v)} />
                </Field>
                <Field label="RS485 TX">
                  <PinSelect value={form.rs485TxPin} options={form.gpioOptions} onChange={(v) => set("rs485TxPin", v)} />
                </Field>
                <Field label="RS485 RX">
                  <PinSelect value={form.rs485RxPin} options={form.gpioOptions} onChange={(v) => set("rs485RxPin", v)} />
                </Field>
                <Field label="RS485 direction (DE)" hint="Optional; choose Not used for auto-direction adapters.">
                  <PinSelect value={form.rs485DePin} options={form.gpioOptions} allowNone onChange={(v) => set("rs485DePin", v)} />
                </Field>
                <Field label="I²C SDA">
                  <PinSelect value={form.i2cSdaPin} options={form.gpioOptions} onChange={(v) => set("i2cSdaPin", v)} />
                </Field>
                <Field label="I²C SCL">
                  <PinSelect value={form.i2cSclPin} options={form.gpioOptions} onChange={(v) => set("i2cSclPin", v)} />
                </Field>
              </div>
              <p className="text-xs text-muted-foreground">
                Relay active HIGH/LOW polarity remains in the Relays tab and is independent of these pin numbers.
              </p>
            </CardContent>
            <SaveBar section="pins" label="Save pins & restart" onClick={() => void save("pins", gpioPatch, "GPIO assignments saved")} />
          </Card>
        </TabsContent>

        {/* ----------------------------- relays ----------------------------- */}
        <TabsContent value="relays" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Power className="h-4 w-4" /> Relay output polarity
              </CardTitle>
              <CardDescription>
                Choose active HIGH or active LOW for each channel. GPIO numbers are assigned independently under Pins.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(status?.relays ?? []).map((r, i) => (
                <div key={r.index} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">Relay {r.index}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[0.7rem] font-medium tabular-nums">
                      {form.relayHigh[i] ? "Active HIGH" : "Active LOW"}
                    </span>
                    <Switch
                      checked={form.relayHigh[i]}
                      onCheckedChange={(v) => {
                        const next = [...form.relayHigh];
                        next[i] = v;
                        set("relayHigh", next);
                      }}
                    />
                  </div>
                </div>
              ))}
            </CardContent>
            <SaveBar
              section="relays"
              label="Save relay polarity"
              onClick={() => void save("relays", { relays: relayPatch }, "Relay polarity saved")}
            />
          </Card>
        </TabsContent>

        {/* ---------------------------- security ---------------------------- */}
        <TabsContent value="security" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="h-4 w-4" /> Dashboard credentials
              </CardTitle>
              <CardDescription>
                Stored in NVS on the device. The factory default is <span className="font-mono">admin / admin</span> —
                change it before putting the panel on an untrusted network.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field label="Username">
                <Input value={form.username} maxLength={31} onChange={(e) => set("username", e.target.value)} />
              </Field>
              <Field label="Password">
                <Input
                  type="password"
                  value={form.password}
                  maxLength={63}
                  onChange={(e) => set("password", e.target.value)}
                />
              </Field>
              {(form.username === "admin" && form.password === "admin") && (
                <p className="flex items-center gap-2 rounded-md border border-[hsl(var(--warning))]/40 bg-[hsl(var(--warning))]/10 px-3 py-2 text-xs text-[hsl(var(--warning))] sm:col-span-2">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  You are still using the factory default credentials.
                </p>
              )}
            </CardContent>
            <CardFooter className="border-t pt-4">
              <Button onClick={() => void save("auth", { auth: { username: form.username, password: form.password } }, "Credentials saved — sign in again if they changed")} disabled={saving === "auth"}>
                <Save /> Save credentials
              </Button>
            </CardFooter>
          </Card>
        </TabsContent>

        {/* ----------------------------- system ----------------------------- */}
        <TabsContent value="system" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Device</CardTitle>
              <CardDescription>Runtime facts reported by the firmware.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {[
                ["Firmware", `v${status?.device.version}`],
                ["Build", status?.device.build],
                ["Controller", `Revision ${status?.device.chipRevision ?? "—"}`],
                ["Cores / clock", `${status?.device.cores} @ ${status?.device.cpuMhz} MHz`],
                ["MAC", status?.device.mac],
                ["Uptime", `${Math.floor((status?.device.uptimeSec ?? 0) / 60)} min`],
                ["Free heap", `${((status?.device.freeHeap ?? 0) / 1024).toFixed(0)} KB`],
                ["Free PSRAM", `${((status?.device.freePsram ?? 0) / 1024).toFixed(0)} KB`],
                ["Flash", `${((status?.device.flashSize ?? 0) / 1048576).toFixed(0)} MB`],
                ["Sketch", `${((status?.device.sketchSize ?? 0) / 1024).toFixed(0)} KB`],
                ["Free app space", `${((status?.device.freeSketchSpace ?? 0) / 1024).toFixed(0)} KB`],
                ["Settings blob", `${status?.device.settingsBytes ?? 0} B`],
                ["NVS entries", `${status?.device.nvsUsed ?? "?"} / ${status?.device.nvsTotal ?? "?"}`],
                ["Reset reason", String(status?.device.resetReason ?? "—")],
              ].map(([k, v]) => (
                <div key={k as string} className="flex items-baseline justify-between gap-2 border-b border-border/60 py-1">
                  <span className="text-xs text-muted-foreground">{k}</span>
                  <span className="truncate font-medium tabular-nums">{v ?? "—"}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border-destructive/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base text-destructive">
                <ShieldAlert className="h-4 w-4" /> Danger zone
              </CardTitle>
              <CardDescription>
                A factory reset restores admin/admin, clears every zone and returns the radio to STA + AP fallback.
              </CardDescription>
            </CardHeader>
            <CardFooter className="flex-wrap gap-2">
              <Button variant="outline" onClick={() => void reboot()}>
                <Power /> Reboot device
              </Button>
              <Button variant="destructive" onClick={() => void factoryReset()}>
                <RotateCcw /> Factory reset
              </Button>
            </CardFooter>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
