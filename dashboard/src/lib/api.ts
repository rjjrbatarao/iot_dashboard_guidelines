// ---------------------------------------------------------------------------
//  Typed client for the controller firmware REST API.
//  Every payload here mirrors the JSON built in web_api.cpp exactly.
// ---------------------------------------------------------------------------

const TOKEN_KEY = "esp32fan.token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(t: string | null) {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage disabled - session lives in memory only */
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;

  let payload: string | undefined;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: payload, cache: "no-store" });
  } catch {
    throw new ApiError("Device unreachable - check the Wi-Fi link", 0);
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new ApiError(`Unexpected response (${res.status})`, res.status);
    }
  }

  if (res.status === 401) {
    setToken(null);
    throw new ApiError("Session expired - please sign in again", 401);
  }
  if (!res.ok) {
    const msg =
      data && typeof data === "object" && "error" in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

// ---------------------------------------------------------------------------
//  Types
// ---------------------------------------------------------------------------

export type WifiMode = "ap_only" | "sta_only" | "sta_fallback_ap";
export type ControlMode = "temperature" | "humidity";
export type RelayManual = "auto" | "on" | "off";

export interface DeviceInfo {
  name: string;
  version: string;
  build: string;
  chip: string;
  chipRevision: number;
  cores: number;
  cpuMhz: number;
  mac: string;
  uptimeSec: number;
  freeHeap: number;
  minFreeHeap: number;
  freePsram: number;
  totalPsram: number;
  flashSize: number;
  flashSpeed: number;
  sketchSize: number;
  freeSketchSpace: number;
  settingsBytes: number;
  resetReason: number;
  nvsUsed?: number;
  nvsFree?: number;
  nvsTotal?: number;
}

export interface TimeInfo {
  epoch: number;
  source: string;
  synced: boolean;
  ntpOk: boolean;
  rtcPresent: boolean;
  rtcLostPower: boolean;
  rtcRunning: boolean;
  rtcStatus: string;
  rtcTemp: number | null;
  tzOffsetMin: number;
  iso: string;
  local: string;
  schedule: { enabled: boolean; fromMin: number; toMin: number; from: string; to: string; inWindow: boolean };
}

export interface NetworkInfo {
  mode: WifiMode;
  staEnabled: boolean;
  staConnected: boolean;
  staConnecting: boolean;
  apActive: boolean;
  ssid: string;
  ip: string;
  rssi: number;
  apSsid: string;
  apIp: string;
  status: string;
  retryMin: number;
  timeoutSec: number;
  failures: number;
  successes: number;
  channel: number;
  nextRetryInSec: number;
}

export interface ControlInfo {
  mode: ControlMode;
  label: string;
  unit: string;
  runSec: number;
  rearmSec: number;
  scheduleEnabled: boolean;
  inWindow: boolean;
  fromMin: number;
  toMin: number;
  from: string;
  to: string;
  alarmZones: number;
}

export interface RelayInfo {
  index: number;
  pin: number;
  activeHigh: boolean;
  manual: RelayManual;
  autoOn: boolean;
  active: boolean;
  onSec: number;
  toggles: number;
  demanded: boolean;
  /** Logic level read back from the GPIO itself, not just the resolved state. */
  pinLevel?: "HIGH" | "LOW";
}

export interface ZoneInfo {
  index: number;
  enabled: boolean;
  address: number;
  name: string;
  zone?: string;
  setpoint: number;
  hysteresis: number;
  relay: number;          // legacy: lowest assigned relay, 0 = none
  relayMask?: number;     // bit (n-1) => relay n
  relays?: number[];      // decoded list, e.g. [1, 3]
  relayEnabled?: boolean;
  temperature: number | null;
  humidity: number | null;
  controlValue: number | null;
  valid: boolean;
  alarm: boolean;
  fanOn: boolean;
  readsOk: number;
  readsFail: number;
  status: number;
  lastOkAgeSec: number;
  fanRemainingSec: number;
}

export interface BuzzerInfo {
  enabled: boolean;
  passive: boolean;
  busy: boolean;
  pin: number;
  negativePin: number;
  negativeLevel: "HIGH" | "LOW";
}

export interface ModbusInfo {
  baud: number;
  parity: string;
  dataBits: number;
  stopBits: number;
  pollMs: number;
  timeoutMs: number;
  retries: number;
  txPin: number;
  rxPin: number;
  lastFrame: string;
}

export interface StatusResponse {
  device: DeviceInfo;
  time: TimeInfo;
  network: NetworkInfo;
  control: ControlInfo;
  relays: RelayInfo[];
  zones: ZoneInfo[];
  buzzer: BuzzerInfo;
  modbus: ModbusInfo;
  summary: {
    alarmZones: number;
    activeRelays: number;
    sensorsOnline: number;
    zonesConfigured: number;
    inWindow: boolean;
  };
}

export interface GpioSettings {
  relayPins: number[];
  buzzerPin: number;
  buzzerNegativePin: number;
  rs485TxPin: number;
  rs485RxPin: number;
  rs485DePin: number;
  i2cSdaPin: number;
  i2cSclPin: number;
  availablePins: number[];
}

export interface SettingsResponse {
  ok: boolean;
  gpio: GpioSettings;
  wifi: {
    mode: WifiMode;
    staSsid: string;
    staPass: string;
    apSsid: string;
    apPass: string;
    staRetryMin: number;
    staTimeoutSec: number;
  };
  auth: { username: string; password: string };
  control: {
    mode: ControlMode;
    label: string;
    unit: string;
    runSec: number;
    rearmSec: number;
    scheduleEnabled: boolean;
    fromMin: number;
    toMin: number;
    fromHhMm: string;
    toHhMm: string;
  };
  buzzer: {
    enabled: boolean;
    passive: boolean;
    beepMs: number;
    gapMs: number;
    repeats: number;
    pin: number;
    negativePin: number;
    negativeLevel: "HIGH" | "LOW";
  };
  modbus: ModbusInfo;
  time: { tzOffsetMin: number; autoSyncRtc: boolean; ntpServer: string };
  relays: { index: number; pin: number; activeHigh: boolean; manual: RelayManual; pinLevel?: "HIGH" | "LOW" }[];
  zones: ZoneConfigInfo[];
}

/**
 * What the firmware accepts for a zone. `relays` is the human-friendly form and
 * `relayMask` the packed one; the device takes either, so the UI only sends
 * `relays` and lets the firmware do the bit maths.
 */
export interface ZonePayload {
  address: number;
  zone: string;
  setpoint: number;
  hysteresis: number;
  relays: number[];
  enabled: boolean;
}

/** Zone configuration as returned by /api/settings (no live telemetry). */
export interface ZoneConfigInfo {
  index: number;
  enabled: boolean;
  address: number;
  name: string;
  zone: string;
  setpoint: number;
  hysteresis: number;
  relay: number;          // legacy: lowest assigned relay, 0 = none
  relayMask: number;      // bit (n-1) => relay n
  relays: number[];       // decoded list, e.g. [1, 3]
  relayEnabled: boolean;
}

/** What a panel is showing. Mirrors DisplayContent in app_types.h. */
export type DisplayContent = "none" | "temperature" | "humidity" | "setpoint" | "relays";

export interface DisplayInfo {
  index: number;
  enabled: boolean;
  address: number;
  content: number;
  contentLabel: string;
  /** Stored selection: -1 means Automatic, otherwise a zero-based zone index. */
  configuredZone: number;
  /** True when configuredZone is Automatic. */
  zoneAutomatic: boolean;
  /** Resolved zero-based source zone after fallback. */
  zone: number;
  /** The exact four characters being sent, e.g. " 245". */
  text: string;
  /** One bit per digit position carrying a decimal point. */
  raw: number;
  dp: number;
  valid: boolean;
  /** Hex of the space-padded byte payload written to register 0x70. */
  payload: string;
}

export interface DisplaysResponse {
  ok: boolean;
  /** False while the register map is unconfirmed - writes are refused. */
  enabled: boolean;
  count: number;
  zoneCount: number;
  zones: { index: number; name: string; enabled: boolean; address: number }[];
  setpointZone: number;
  refreshSec: number;
  /** Index of a panel clashing with a sensor or another panel, else -1. */
  conflict: number;
  writes: number;
  fails: number;
  lastError: string;
  displays: DisplayInfo[];
}

export interface OtaSlot {
  label: string;
  offset: number;
  size: number;
}

export interface OtaInfo {
  ok: boolean;
  device: { version: string; freeSketchSpace: number; sketchSize: number };
  running?: OtaSlot;
  next?: OtaSlot;
  otaSupported: boolean;
}

export interface OtaResult {
  ok: boolean;
  bytes?: number;
  version?: string;
  rebooting?: boolean;
  error?: string;
}

export interface DiagnosticsResponse {
  ok: boolean;
  modbusLastFrame: string;
  rtcStatus: string;
  rtcPresent: boolean;
  rtcLostPower: boolean;
  rtcTemp: number | null;
  timeSource: string;
  ntpOk: boolean;
  wifiStatus: string;
  wifiStaConnected: boolean;
  wifiApActive: boolean;
  wifiFailures: number;
  wifiSuccesses: number;
  freeHeap: number;
  uptimeSec: number;
  zones: { index: number; address: number; name: string; enabled: boolean; status: number; readsOk: number; readsFail: number; lastOkAgeSec: number }[];
}

// ---------------------------------------------------------------------------
//  Endpoints
// ---------------------------------------------------------------------------

export const api = {
  login: (username: string, password: string) =>
    request<{ ok: boolean; token: string; username: string; expiresInSec: number }>("POST", "/api/login", {
      username,
      password,
    }),

  logout: () => request<{ ok: boolean }>("POST", "/api/logout"),

  session: () => request<{ ok: boolean; authenticated: boolean; username: string }>("GET", "/api/session"),

  status: () => request<StatusResponse>("GET", "/api/status"),

  settings: () => request<SettingsResponse>("GET", "/api/settings"),

  saveSettings: (patch: Record<string, unknown>) =>
    request<{ ok: boolean; saved: boolean; persisted: boolean; error?: string; wifiRestartPending: boolean; restartPending?: boolean }>(
      "POST",
      "/api/settings",
      patch
    ),

  zones: () => request<{ ok: boolean; zones: ZoneInfo[] }>("GET", "/api/zones"),

  zoneAdd: (z: ZonePayload) =>
    request<{ ok: boolean; index: number }>("POST", "/api/zones/add", z),

  zoneUpdate: (z: ZonePayload & { index: number }) =>
    request<{ ok: boolean }>("POST", "/api/zones/update", z),

  zoneDelete: (index: number) => request<{ ok: boolean }>("POST", "/api/zones/delete", { index }),

  zoneSetAddress: (index: number, address: number) =>
    request<{ ok: boolean; written: boolean; note: string }>("POST", "/api/zones/address", { index, address }),

  relay: (index: number, mode: RelayManual) => request<{ ok: boolean; manual: RelayManual; active: boolean }>("POST", "/api/relays", { index, mode }),

  relayAuto: (index: number, on: boolean) => request<{ ok: boolean }>("POST", "/api/relays", { index, auto: on }),

  relayLogic: (index: number, activeHigh: boolean) => request<{ ok: boolean }>("POST", "/api/relays", { index, activeHigh }),

  timeSync: () => request<{ ok: boolean; epoch: number; iso: string; writtenToRtc: boolean } | { ok: false; error: string }>("POST", "/api/time/sync"),

  timeSet: (epoch: number) => request<{ ok: boolean; epoch: number; iso: string }>("POST", "/api/time/set", { epoch }),

  buzzerTest: (repeats?: number) => request<{ ok: boolean }>("POST", "/api/buzzer/test", { repeats: repeats ?? 3 }),

  refresh: () => request<{ ok: boolean }>("POST", "/api/refresh"),

  reboot: () => request<{ ok: boolean }>("POST", "/api/reboot"),

  factoryReset: () => request<{ ok: boolean }>("POST", "/api/factory-reset"),

  diagnostics: () => request<DiagnosticsResponse>("GET", "/api/diagnostics"),

  otaInfo: () => request<OtaInfo>("GET", "/api/ota/info"),

  displays: () => request<DisplaysResponse>("GET", "/api/displays"),

  saveDisplays: (patch: {
    count?: number;
    setpointZone?: number;
    refreshSec?: number;
    displays?: { index: number; enabled?: boolean; address?: number; content?: DisplayContent; configuredZone?: number }[];
  }) => request<{ ok: boolean; saved: boolean; persisted: boolean; conflict: number; warning?: string; error?: string }>(
    "POST",
    "/api/displays",
    patch
  ),

  testDisplay: (index: number, pattern = "8888") =>
    request<{ ok: boolean; error?: string }>("POST", "/api/displays/test", { index, pattern }),

  /** Read a panel's model / hardware / software registers to prove it answers. */
  probeDisplay: (address: number) =>
    request<{ ok: boolean; address: number; model?: number; hardware?: number; software?: number; error?: string }>(
      "POST",
      "/api/displays/probe",
      { address }
    ),

  /**
   * Re-address the panel currently answering at `from` to `to` (register 0x02,
   * saved in the panel's flash). Every panel on the bus at `from` changes at
   * once, so only one panel may be powered at that address.
   */
  setDisplayAddress: (from: number, to: number) =>
    request<{ ok: boolean; from: number; to: number; error?: string }>(
      "POST",
      "/api/displays/address",
      { from, to }
    ),
};

/**
 * Upload a firmware image as multipart/form-data.
 *
 * XHR rather than fetch: fetch has no upload-progress event, and a 1.1 MB image
 * over the device's own soft-AP is slow enough that the user needs to see it
 * move. The firmware streams the body straight into flash, so nothing is
 * buffered on either side.
 */
export function uploadFirmware(
  file: File,
  onProgress: (sent: number, total: number) => void
): Promise<OtaResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const fd = new FormData();
    fd.append("firmware", file, file.name);

    xhr.open("POST", "/api/ota");
    const token = getToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded, e.total);
    };

    xhr.onload = () => {
      let data: unknown = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* the device may drop the connection as it reboots */
      }
      const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
      if (xhr.status >= 200 && xhr.status < 300 && obj && obj.ok) {
        resolve(obj as unknown as OtaResult);
        return;
      }
      reject(
        new ApiError(
          obj && typeof obj.error === "string" ? obj.error : `Update failed (${xhr.status})`,
          xhr.status
        )
      );
    };

    // A reboot mid-response surfaces here; the caller decides whether that
    // counts as success by re-checking the device.
    xhr.onerror = () => reject(new ApiError("Connection lost during upload", 0));
    xhr.ontimeout = () => reject(new ApiError("Upload timed out", 0));

    xhr.send(fd);
  });
}

/** Modbus sensor status codes as emitted by the firmware. */
export const SENSOR_STATUS = ["ok", "no reply", "bad CRC", "exception", "disabled"] as const;

export function sensorStatusLabel(code: number): string {
  return SENSOR_STATUS[code] ?? `code ${code}`;
}
