# ESP32-S3 IoT Fan / Relay Controller

A self-contained climate controller for **ESP32-S3** (arduino-esp32 core **3.3.12**) that reads
RS485 **Modbus-RTU** air temperature/humidity sensors, keeps time on a **DS3231**, drives **six fan
relays** and a **buzzer**, and serves a **shadcn/ui**-styled dark-theme dashboard straight out of flash.

No filesystem image, no separate SPIFFS/LittleFS upload — the whole web UI is gzip'd into the
firmware binary (about 55 KB stored, 200 KB raw). The dashboard runs on **Preact**, not React, which
keeps it compact: about 50 KB gzip for the entire application.

**Version 1.3.7.**

1.3.7 rebrands the dashboard as **Greenhouse Fan Controller**, removes chip-brand text from dashboard
device cards, and changes the factory AP SSID default to **GH-FanCtrl**. Existing saved SSIDs are not
forced to change. The network hostname/mDNS name is now `greenhouse-fan`.

**Version 1.3.6.**

1.3.6 adds a **Settings → Pins** section for relay, buzzer, RS485, and I²C GPIO assignments. The map is
stored in a separate versioned NVS record, leaving the existing main settings layout unchanged. Each
GPIO must be unique and supported; pin changes restart the controller after a verified save. Relay
active HIGH/LOW polarity remains a separate control.

**Version 1.3.5.**

1.3.5 adds distinct buzzer cues: two descending tones when a restart is requested, and three ascending
tones when boot completes. Active buzzers use different two-beep and three-beep rhythms. The cues
respect the Buzzer enabled setting and do not block startup or network handling.

1.3.4 adds persistent per-panel source-zone dropdowns for temperature, humidity and setpoint, with
Automatic fallback preserved, and simplifies Firmware Update to file selection, progress, a power
warning and completion. Existing settings remain in their original schema.

1.3.3 fixes display zone fallback: with one configured zone, the humidity panel now reads Zone 1
instead of looking for a nonexistent Zone 2. Temperature panels also read the temperature field
directly, independently of the controller's temperature/humidity mode.

1.3.2 moves the buzzer signal to **GPIO 2** and drives its negative/return terminal on **GPIO 1 LOW**.
The dashboard reports that return level so the wiring can be checked directly.

1.3.1 fixes a Modbus framing bug that made every panel write report "did not acknowledge": reply
frames for function `0x06`/`0x10` are a fixed 8 bytes, but the receive loop treated byte 2 as a
payload length for every function, so a write echo to any register below `0x0100` looked complete
after 5 bytes and the CRC check then failed. Sensor reads were unaffected, which is why temperature
and humidity kept working while the panels never updated.

---

## 1. Hardware

| Function | Factory ESP32-S3 pin | Notes |
|---|---|---|
| RS485 Modbus sensor — **TX** | **GPIO 17** | UART1, sensor factory default 9600 8N1, address 1 |
| RS485 Modbus sensor — **RX** | **GPIO 18** | |
| DS3231 RTC — **SDA** | **GPIO 8** | I²C, 100 kHz |
| DS3231 RTC — **SCL** | **GPIO 9** | |
| Buzzer signal (+) | **GPIO 2** | passive piezo (LEDC 2.7 kHz) or active module |
| Buzzer negative (−) / return | **GPIO 1** | driven **LOW** continuously; never left floating |
| Relay 1 (fan 1) | **GPIO 21** | |
| Relay 2 (fan 2) | **GPIO 14** | |
| Relay 3 (fan 3) | **GPIO 13** | |
| Relay 4 (fan 4) | **GPIO 12** | |
| Relay 5 (fan 5) | **GPIO 11** | |
| Relay 6 (fan 6) | **GPIO 10** | |

These are factory defaults. Change any relay, buzzer, RS485, or I²C pin number in
*Settings → Pins*; the saved map is applied after a restart. Every relay channel can also be
configured **active HIGH** or **active LOW** independently in *Settings → Relays*, because cheap
opto-isolated boards are usually active-LOW while smart modules are active-HIGH. Pins are driven
to their **safe (de-energised) level before anything else runs**, so no fan can kick in during boot.

The optional RS485 direction pin can be set in *Settings → Pins* (`Not used` = `-1`, for
auto-direction / USB-RS485 adapters). The old `PIN_RS485_DE` compile-time default remains available
for factory provisioning.

---

## 2. Sensor protocol (from the vendor manual)

The firmware implements the exact frames documented in `EN.pdf` §5. The CRC routine was verified
against all four published frames.

| Item | Value |
|---|---|
| Function code | `0x03` read holding registers |
| Register `0x0000` (40001) | **Humidity**, `int16 / 10` → `%RH` |
| Register `0x0001` (40002) | **Temperature**, `int16 / 10` → `°C`, two's complement below zero |
| Register `0x0100` | sensor **address** (function `0x06`) |
| Register `0x0101` | sensor **baud** (function `0x06`, `0`=2400 `1`=4800 `2`=9600) |
| Serial | 9600, 8 data bits, **no** parity, 1 stop bit |
| Address range | 1–251 (multiple sensors share the bus) |

```
read   : 01 03 00 00 00 02 C4 0B          <- request (address, func, start, qty, CRC lo/hi)
reply  : 01 03 04 00 92 FF 9B 5B 85       <- humidity 0x0092 = 146 -> 14.6 %RH
                                              temperature 0xFF9B = -101 -> -10.1 °C
setaddr: 01 06 01 00 00 02 09 F7          <- re-address sensor 1 -> 2
setbaud: 01 06 01 01 00 02 58 37          <- re-baud sensor 1 -> 9600
```

*Zones → the Ⓡ button* next to an address sends the `0x06 / 0x0100` write to the sensor itself
(power-cycle the sensor afterwards for it to latch).

---

## 3. Control logic

Exactly **one** quantity drives the fans — *Heat/Temperature* (default) or *Humidity*. It is chosen
in *Settings → Control*; the other is still displayed but never triggers anything.

For every enabled zone, in the selected unit:

```
value ≥ setpoint + hysteresis   →  alarm latches, buzzer chirps
value ≤ setpoint − hysteresis   →  alarm clears
alarm && inside day window      →  assigned relay energised for `runSec`
after `runSec`                  →  relay released for `rearmSec`, then re-evaluated
outside day window              →  fan held off
```

* Zones sharing one relay are **OR-ed** together.
* A zone whose sensor has not answered recently is marked stale and **will not** drive a relay.
* The buzzer is fully non-blocking (LEDC tone pattern) so the Modbus poll and the HTTP server are
  never stalled. **Restarting** plays two descending tones (two short beeps on an active buzzer);
  **boot complete** plays three ascending tones (three short beeps on an active buzzer). Restart
  requests leave a short delay so the cue can finish, and the boot cue starts after initialization.
  Its factory two-wire connection is **GPIO 2 = signal (+)** and **GPIO 1 = negative (−)**; both can
  be reassigned in *Settings → Pins*. The driver holds the negative return LOW at boot and after
  every settings reinitialisation. The dashboard reports the return pin's measured level so a
  floating or high return is visible.
* The day window defaults to **06:00–20:00** local time and can cross midnight.

---

## 4. Time keeping

The **DS3231 is always the authority**.

* On boot the clock is seeded from the RTC, so an AP-only device still has correct time and the
  schedule keeps working.
* Whenever the station link comes up (or you press **Sync now** in the header / *Settings → Time*),
  NTP is consulted and the result is **written back into the DS3231**.
* `configTime()`'s offset is used for *display only*; the epoch itself comes from `time(nullptr)`,
  which is UTC by definition.
* Timezone defaults to **UTC+8** (480 min) and is configurable.

---

## 5. Networking

| Mode | Behaviour |
|---|---|
| **AP only** | soft-AP only, never scans. Dashboard at `http://192.168.4.1`, any URL resolves there (captive-portal DNS). |
| **STA + AP fallback** *(default)* | joins your LAN **and** keeps the AP up, so the panel is always reachable. |
| **STA only** | LAN only, no AP. |

* **STA retry interval** defaults to **5 minutes** and is configurable (1–1440 min).
* **STA connect timeout** defaults to 20 s; after that the attempt is abandoned and the AP remains.
* mDNS advertises `greenhouse-fan.local` once a link is up.

---

## 6. Build & flash

### Prerequisites

```bash
arduino-cli core update-index --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli core install esp32:esp32@3.3.12 --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli lib install RTClib        # DS3231 (+ Adafruit BusIO)
arduino-cli lib install ArduinoJson   # REST/JSON API
```

> `ModbusMaster` is **not** required — the RTU master lives in `modbus_sensor.cpp` so the CRC,
> the byte-order and the multi-drop timing stay under our control.

### One command

```bash
./build.sh              # deps -> frontend -> embed -> compile
./build.sh --all        # ... then upload and open the serial monitor
PORT=/dev/ttyACM0 ./build.sh --upload
```

### Manual

```bash
cd dashboard && npm install && npm run build
node ../tools/embed_frontend.mjs      # dist/ -> frontend_data.h
```

`embed_frontend.mjs` walks `dashboard/dist/`, gzips each file at maximum compression and writes
`frontend_data.h` with a **base64** payload plus an FNV-1a **ETag** per asset. The sketch decodes
the base64 straight into the HTTP response, so no decompressor runs on the ESP32 — the browser
inflates it from `Content-Encoding: gzip`.

| | size |
|---|---|
| `dist/` uncompressed | 172.3 KB |
| stored gzip'd | 48.4 KB (**71.9 %** smaller) |
| `frontend_data.h` source | 69.7 KB |

Base64 in C string literals costs ~1.37 source characters per stored byte; the earlier hex byte
arrays cost ~6 and produced a 1015 KB header for the same content.

arduino-cli compile \
  --fqbn "esp32:esp32:esp32s3:FlashSize=8M,PartitionScheme=default_8MB" \
  .

arduino-cli upload -p /dev/ttyUSB0 \
  --fqbn "esp32:esp32:esp32s3:FlashSize=8M,PartitionScheme=default_8MB" .
```

**Partition scheme matters — and it decides whether OTA works at all.** The default `default` scheme
only leaves 1.2 MB per app, which is too small once the dashboard is embedded. `default_8MB` gives
**two** app slots of 3.19 MB each (`ota_0` + `ota_1`), which is what an over-the-air update needs:
the new image is written into the slot that is *not* running, then the bootloader is pointed at it.

The tempting `huge_app` scheme is a trap — it is labelled "No OTA" in `boards.txt` because it has a
single 3 MB `ota_0` and **no `ota_1`**, so there is nowhere to write an update. `build.sh` defaults to
`default_8MB` for this reason.

Other board sizes (all must have two app slots):

```bash
# 16 MB flash
--fqbn "esp32:esp32:esp32s3:FlashSize=16M,PartitionScheme=app3M_fat9M_16MB"
# 4 MB flash
--fqbn "esp32:esp32:esp32s3:FlashSize=4M,PartitionScheme=no_fs"
```

Enable PSRAM for the R8/OPI modules with `PSRAM=opi` or `PSRAM=enabled`.

### Local frontend development

```bash
cd dashboard && ESP32_HOST=http://192.168.4.1 npm run dev
```

Vite proxies `/api/*` to the device, so you can iterate on the UI without re-flashing.

---

## 7. Dashboard

Built on **Preact** with the same shadcn/ui component surface — `Button`, `Card`, `Table`,
`Dialog`, `Tabs`, `Switch`, `Select`… — but implemented on native HTML elements and Preact's own
`ComponentProps` typing rather than Radix. Dropping the Radix dependency tree is what took the
bundle from 163 KB to 43 KB gzip.

| | React (1.0) | Preact (1.1) |
|---|---|---|
| `app.js` raw | 523 KB | 171 KB |
| `app.js` gzip | 163 KB | **50 KB** |
| `app.css` gzip | 6 KB | 6 KB |
| `frontend_data.h` | 1015 KB (hex) | **79 KB** (base64) |

Components live in `dashboard/src/components/ui/` and are edited in place.

Sign in with the factory default **`admin` / `admin`** (change it under *Settings → Security*).

| Page | Contents |
|---|---|
| **Dashboard** | Circular progress cards for live **temperature** and **humidity** (with a setpoint marker on the ring), plus tiles for **firmware version, RAM, storage, current control quantity, date & time**, network and schedule state. Fan strip, alarm summary and the per-zone table. |
| **Zones & Sensors** | One row per Modbus sensor. **`+` Add zone** opens a row with *address, zone name, setpoint, hysteresis and a multi-select relay picker*. Inline enable switch, per-row relay assignment, edit, delete and re-address. |
| **Relays & Fans** | Six cards with **Auto / Force on / Force off**, live on-time, switch counter, the zones assigned to that relay, and the **active HIGH / active LOW** switch. Buzzer test chirp. |
| **LED Panels** | RS485 digit panels with a live four-digit preview of exactly what is being sent, per-panel address/content and a persistent **Source zone** dropdown (Automatic or a named zone) for temperature, humidity and setpoint, a `8888` test write, and bus-conflict detection. |
| **Settings** | Network · Time · Control · Buzzer · Modbus · Relays · Security · System. |
| **Firmware Update** | Separate **Maintenance** menu. Shows the running version, lets you choose a `.ino.bin` file, displays upload progress, warns to keep power connected, and confirms when the controller is back online. |
| **Diagnostics** | Last raw Modbus frame, per-zone OK/fail counters, RTC health, link state, heap. |

### Zones can drive several relays

A zone's relay assignment is a **bitmask**, not a single relay: bit *n-1* means relay *n*. That makes
the relationship many-to-many — one sensor can cool two rooms, and two sensors can share one fan.

In the engine, a relay is energised when **any** zone assigned to it demands it (OR), so a shared fan
stays on as long as at least one of its zones is above threshold. Manual overrides on the
*Relays & Fans* page still win over everything, in the order manual-ON > manual-OFF > auto.

The mask is stored in the same one-byte slot the old single `relay` field used, so the NVS blob is
byte-compatible and a v1 configuration is migrated on first boot (`relay: 3` → `relayMask: 0x04`).
See `migrateV1ToV2()` in `app_settings.cpp`.

### Over-the-air update

`POST /api/ota` takes a `multipart/form-data` upload and streams it straight into the flash writer —
the whole image is never held in RAM, so a 1.16 MB firmware costs a few KB. Upload the file named
`esp32-s3-iot-fan-controller.ino.bin`, **not** the `.merged.bin` (that one is a full 8 MB flash image
including the bootloader).

The flow is: authenticate → check the request against the free slot → `Update.begin()` →
write chunk by chunk → `Update.end(true)` verifies the image → answer the client → reboot 1.5 s
later. If verification fails the old image is untouched; if the new image boots but crashes, the
bootloader rolls back to the previous slot on its own because `otadata` still points there.

**This requires a partition table with two app slots.** See §6.

### LED digit panels (LED-485-034R)

Three 4-digit RS485 panels share the sensor bus and show live values:

| Panel | Default content | Address |
|---|---|---|
| 1 | Temperature | 2 |
| 2 | Humidity | 3 |
| 3 | Target setpoint (of a configurable zone) | 4 |

Temperature and humidity panels use their matching zone when that zone exists. With fewer zones
than panels, they fall back to the selected setpoint/fallback zone and then the first enabled zone;
this is what makes the default three-panel layout work with one sensor. Each panel can instead
store an explicit source zone for temperature, humidity or setpoint. **Automatic** (`configuredZone:
-1` in the API) preserves that legacy fallback; an explicit value is a zero-based zone index and is
saved in a separate persistent record. The API's `zone` field reports the resolved zone after any
fallback, while `configuredZone` reports the stored selection.

**They share UART1 with the sensors.** That is safe because everything runs on one thread —
`control::loop()` blocks through one sensor transaction and returns before `display::loop()` is
called, so two Modbus masters can never talk at once. The cost is that a panel write blocks the main
loop for one transaction (~10–20 ms at 9600 baud), so `display::loop()` writes **one panel per pass**
and is rate-limited to `displayRefreshSec` (default 3 s).

**Register `0x70` — ASCII display string** (written with function `0x10`). One Modbus transaction
carries the whole reading; the `.` character in the string lights the decimal-point LED of the digit
before it, so the point travels with the value instead of living in the volatile `0x04` register
that the manual says is lost on power cycle.

| value | wire payload | panel shows |
|---|---|---|
| `24.5` | `24.5 ` | `24.5` |
| `-5.3` | `-5.3 ` | `-5.3` |
| `-99.9` | `-99.9` | `-99.9` |
| `100` | `100 ` | `100` |
| no data | `----` | `----` |
| relay count 5 | `5 ` | `5` |

The payload is space-padded to an even byte count because Modbus registers are 16-bit wide. The
decimal point is a **separate LED per digit**, not a character position, so it never consumes one.

> **Panel addresses — read this before you wonder why a panel shows `0`.** Every panel leaves the
> factory at address `0x01`, which is also the sensor's default address. A panel that has not been
> re-addressed therefore never answers the configured `0x02`/`0x03`/`0x04`, and its front panel just
> shows the power-on `0` (boot flag `0x0C` = 0 in the manual).
>
> Re-address each panel **one at a time**, either from its buttons — hold `SW2`, cycle to *Address
> Setting*, adjust with `SW1`/`SW2`, then save — or over the bus with:
>
> ```
> POST /api/displays/probe     {"address": 1}        # prove a panel answers there
> POST /api/displays/address   {"from": 1, "to": 2}  # write register 0x02, saved in flash
> ```
>
> Both are also on the dashboard under **LED Panels → Panel provisioning**. A write to the address
> register changes *every* panel currently answering at `from`, so power only one panel at that
> address. Do not write the baud register (`0x03`) blindly: a wrong value takes the panel off the
> bus until it is reset from its buttons.
>
> The address conflict checker flags a clash between a panel and a sensor, or between two panels,
> before anything is written.

The shell is a **collapsible icon sidebar** (shadcn) — click the panel icon or press
<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>B</kbd>. Collapsed it becomes a 3.5 rem rail with tooltips; the
state persists in `localStorage`. The **default theme is dark**.

---

## 8. HTTP API

All routes except `/api/login` and `/api/session` require
`Authorization: Bearer <token>`. Tokens live 12 h and are held in RAM (max 4 concurrent).

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/login` | `{username,password}` → `{token, expiresInSec}` |
| POST | `/api/logout` | drop the session |
| GET | `/api/session` | `{authenticated, username}` |
| GET | `/api/status` | full live snapshot (the 3 s polling endpoint) |
| GET | `/api/settings` | editable configuration |
| POST | `/api/settings` | partial patch — any subset of `wifi`/`auth`/`control`/`buzzer`/`modbus`/`time`/`relays` |
| GET | `/api/zones` | zone list with live values |
| POST | `/api/zones/add` | `{address, zone, setpoint, hysteresis, relays:[1..6], enabled}` |
| POST | `/api/zones/update` | same + `index` |
| POST | `/api/zones/delete` | `{index}` |
| POST | `/api/zones/address` | `{index,address}` — Modbus `0x06` write to the sensor |
| POST | `/api/relays` | `{index, mode:"auto"\|"on"\|"off"}` or `{index, activeHigh:bool}` |
| POST | `/api/time/sync` | NTP now → DS3231 |
| POST | `/api/time/set` | `{epoch}` (UTC seconds) |
| POST | `/api/buzzer/test` | `{repeats}` |
| GET | `/api/displays` | panel config, zone list, stored `configuredZone` (`-1` = Automatic), resolved `zone`, `zoneCount`, and the exact text being sent to each |
| POST | `/api/displays` | `{count, setpointZone, refreshSec, displays:[{index,enabled,address,content,configuredZone}]}`; `configuredZone` is `-1` or an existing zero-based zone index |
| POST | `/api/displays/test` | `{index, pattern}` — write a test string to one panel |
| POST | `/api/displays/probe` | `{address}` — read the panel's model/hw/sw registers to prove it answers |
| POST | `/api/displays/address` | `{from, to}` — re-address the panel answering at `from` (register `0x02`, saved) |
| POST | `/api/ota` | multipart `firmware` = `.ino.bin`, streamed into the free OTA slot |
| GET | `/api/ota/info` | running/next slot, sizes, free sketch space |
| POST | `/api/refresh` | force a full sensor sweep |
| POST | `/api/reboot` | restart |
| POST | `/api/factory-reset` | wipe NVS and restart |
| GET | `/api/diagnostics` | frames, counters, subsystem health |

---

## 9. Persistence

The main configuration lives in the NVS blob `iotfan/cfg`, written through `Preferences` and guarded
by a magic value, schema version and exact size check. Its current schema is v3 and its size is 1048
bytes on this target. Zones remain in that blob. An incompatible or missing main blob falls back to
factory defaults.

Per-panel source selections use a separate versioned NVS record, `iotfan/displayZones`, containing a
magic value, record version and `zones[MAX_DISPLAYS]`. This keeps the existing main blob layout and
configurations untouched. A missing or malformed optional record selects **Automatic** for every
panel without rewriting the main blob during load. A normal user save writes and verifies the new
record; deleting a zone resets its own selections to Automatic and shifts later selections with the
remaining zones.

`settingsSave()` reads the main values and zone record straight back before it closes the NVS handle
and reports whether the writes actually verified. The result is returned by `POST /api/settings` and
`POST /api/displays` as `persisted` (HTTP 500 when it failed), so a failed flash write cannot
masquerade as a successful one. The serial console logs both sides of every load and save:

```
[cfg] load: magic=0x494F5446 ver=3 size=1048 (want magic=0x494F5446 ver=3 size=1048)
[cfg] saved 1048 B, schema v3
```

If the device reboots into factory defaults, those two lines say immediately whether the load or
the save is at fault.

Settings that change at runtime are applied live — Modbus parameters re-init UART1, the buzzer
re-attaches LEDC, and the relay polarity mask re-drives the pins. A Wi-Fi change defers the radio
restart by 600 ms so the HTTP response can flush first.

---

## 10. Layout

```
esp32-s3-iot-fan-controller/
├── esp32-s3-iot-fan-controller.ino   setup()/loop() + serial banner
├── app_config.h                      pin map, limits, firmware version
├── app_types.h                       enums, Settings, ZoneConfig, runtime state
├── app_settings.{h,cpp}              NVS load/save/sanitize + zone CRUD
├── modbus_sensor.{h,cpp}             Modbus-RTU master (CRC16, 0x03 read, 0x06 write)
├── rtc_clock.{h,cpp}                 DS3231 over RTClib
├── time_service.{h,cpp}              epoch source, NTP sync, schedule window
├── relay_driver.{h,cpp}              6 channels, polarity, manual override
├── buzzer.{h,cpp}                    non-blocking chirp patterns
├── control_engine.{h,cpp}            threshold → buzzer → fan pipeline
├── display_service.{h,cpp}           RS485 LED panels (4-digit rendering + writes)
├── wifi_manager.{h,cpp}              AP / STA / fallback + retry timer
├── web_api.{h,cpp}                   routes, sessions, JSON, gzip/ETag serving, OTA upload
├── frontend_data.h                   GENERATED - base64 gzip'd dashboard in PROGMEM
├── tools/embed_frontend.mjs          dist/ -> frontend_data.h (gzip + base64 + ETag + self-check)
├── build.sh                          deps -> build -> embed -> compile -> flash
└── dashboard/                        Preact + Vite + Tailwind 3 + shadcn-style UI
    └── src/
        ├── pages/                    8 pages incl. Update.tsx and Displays.tsx
        ├── components/layout/        AppShell, AppSidebar, AppHeader
        └── components/ui/            17 primitives, edited in place
```

---

## 11. UI theme

Dark-first industrial operations UI, following the shared Luckfox theme guide:

| Token | Value | Use |
|---|---|---|
| `--background` | `#09090b` | page background |
| `--card` | `#0e0e11` | card surfaces |
| `--primary` | `#1ccaa1` (teal) | accent, active nav, buttons, focus rings |
| `--border` / `--input` | `#27272b` / `#2c2c30` | borders and inputs |
| `--radius` | `0.75rem` | base radius |
| sidebar | `#0c0c0f`, `w-64` / `w-[76px]` | shell |
| dialog | `#111114` | modals |

Measurement colours are fixed per metric and never drift between cards, tables and badges:
temperature `teal-300`, humidity `blue-300`, lux `amber-300`, CO₂ `violet-300`.

Layout constants: header `min-h-20` with `backdrop-blur-xl`, page padding `p-5 sm:p-8`, content
`max-w-[1600px]`, card padding `p-5`, page rhythm `space-y-6`. Metric cards carry `shadow-glow`
(`0 0 40px rgba(45,212,191,.08)`). Fonts fall back to the system stack; Inter and IBM Plex Mono are
named first so a build that ships them picks them up.

All of it lives in `dashboard/src/index.css` (CSS variables, `.grid-bg`, `.scrollbar-thin`) and
`dashboard/tailwind.config.ts` (fonts, `shadow-glow`, radius scale).

---

## 12. Troubleshooting

| Symptom | Check |
|---|---|
| `DS3231 not found` | SDA 8 / SCL 9 swapped, no pull-ups, or the module has no backup cell |
| `sensor no reply` | A/B reversed, wrong baud, or the address does not match the zone. Watch **Diagnostics → Modbus-RTU** for the raw frame |
| `bad CRC` | Line noise / long run — add termination, shorten the bus, lower the baud |
| Dashboard never loads | You are probably on the default 1.2 MB partition; rebuild with `PartitionScheme=default_8MB` |
| OTA says "Unavailable" | The running image uses a single-slot scheme (e.g. `huge_app`). Rebuild with `PartitionScheme=default_8MB` and flash once over serial — OTA cannot rescue a partition table that has no second slot |
| OTA upload rejected as too large | Check the *Firmware Update* page's "Free OTA slot"; the image must fit in one app slot |
| LED panels show `0` / nothing | The panel is still at its factory address 1. Use **LED Panels → Panel provisioning** to probe address 1 and re-address it to 2/3/4 — one panel powered at a time. The dashboard shows the exact `0x70` payload hex being written, and `Failed writes` shows the last bus error |
| LED panels show garbage | The panel is on a different baud/frame than the sensors. They share UART1, so all devices must match |
| Sensor reads fail after adding panels | Two devices on one address. The *LED Panels* page flags this as a bus conflict |
| Fans run at night | *Settings → Control → Daytime schedule* is off, or the window crosses midnight |
| Time drifts in AP mode | Press **Sync now** once while online so the DS3231 is written |
| Compile out of space | Use `FlashSize=16M,PartitionScheme=app3M_fat9M_16MB` |
