#include "app_settings.h"
#include "app_config.h"
#include "gpio_config.h"

Settings     g_cfg;
Preferences  g_prefs;
uint8_t      g_displayZones[MAX_DISPLAYS];

static const uint32_t CFG_MAGIC   = 0x494F5446UL;   // 'IOTF'
// v2 (1.1.0): ZoneConfig::relay (single, 1..6) became ZoneConfig::relayMask
// (bitmask). Same struct size, so a v1 blob still loads - the byte just has to
// be reinterpreted. See the migration in settingsLoad().
static const uint16_t CFG_VERSION = 3;

// sizeof(Settings) as of schema v2 (firmware 1.1). The v3 display block was
// appended, so a v2 blob is a byte-identical prefix of the current struct and
// can be migrated by copying this many bytes and zeroing the rest.
static const size_t SETTINGS_SIZE_V2 = 708;

// Set by settingsLoad() when it read an older blob and migrated it in memory.
// settingsBegin() uses it to persist the upgrade immediately.
static bool s_migrated = false;

// True when an existing but unrecognized/corrupt main blob must be preserved.
// settingsBegin() may create defaults only when NVS is genuinely empty.
static bool s_preserveOnLoadFailure = false;

// Outcome of the last settingsSave(), surfaced to the dashboard so a failed
// NVS write is visible instead of silently reverting to defaults on next boot.
static bool  s_saveOk = false;
static String s_saveError;

// Panel zone choices have their own versioned NVS record. Keeping this out of
// Settings means adding the feature does not reinterpret any existing cfg bytes.
static const char DISPLAY_ZONE_KEY[] = "displayZones";
static const uint32_t DISPLAY_ZONE_MAGIC = 0x445A4E31UL; // 'DZN1'
static const uint32_t DISPLAY_ZONE_VERSION = 1;
struct DisplayZoneRecord {
  uint32_t magic;
  uint32_t version;
  uint8_t  zones[MAX_DISPLAYS];
};

// GPIO assignments have their own schema as well. The main Settings struct is
// deliberately untouched so existing cfg blobs keep their exact meaning.
static const char GPIO_MAP_KEY[] = "gpioPins";
static const uint32_t GPIO_MAP_MAGIC = 0x47504E31UL; // 'GPN1'
static const uint32_t GPIO_MAP_VERSION = 1;
struct GpioMapRecord {
  uint32_t magic;
  uint32_t version;
  GpioConfig pins;
};

static void displayZoneDefaults() {
  for (uint8_t i = 0; i < MAX_DISPLAYS; i++) g_displayZones[i] = DISPLAY_ZONE_AUTO;
}

// g_prefs must already be open. Returns 1 for a valid record, 0 when absent,
// and -1 for an invalid/corrupt record. Missing or invalid records safely fall
// back to Automatic without discarding the main settings blob.
static int8_t loadDisplayZones() {
  DisplayZoneRecord rec{};
  size_t len = g_prefs.getBytesLength(DISPLAY_ZONE_KEY);
  if (len == 0) {
    displayZoneDefaults();
    return 0;
  }
  if (len != sizeof(rec) ||
      g_prefs.getBytes(DISPLAY_ZONE_KEY, &rec, sizeof(rec)) != sizeof(rec) ||
      rec.magic != DISPLAY_ZONE_MAGIC || rec.version != DISPLAY_ZONE_VERSION) {
    displayZoneDefaults();
    return -1;
  }
  for (uint8_t i = 0; i < MAX_DISPLAYS; i++) g_displayZones[i] = rec.zones[i];
  return 1;
}

static bool saveDisplayZones() {
  DisplayZoneRecord rec{};
  rec.magic = DISPLAY_ZONE_MAGIC;
  rec.version = DISPLAY_ZONE_VERSION;
  memcpy(rec.zones, g_displayZones, sizeof(rec.zones));
  return g_prefs.putBytes(DISPLAY_ZONE_KEY, &rec, sizeof(rec)) == sizeof(rec);
}

// Missing or invalid GPIO records fall back to the factory map without touching
// the main configuration. A later normal settings save writes the valid record.
static int8_t loadGpioMap() {
  GpioMapRecord rec{};
  size_t len = g_prefs.getBytesLength(GPIO_MAP_KEY);
  if (len == 0) {
    gpioConfig::defaults();
    return 0;
  }
  if (len != sizeof(rec) ||
      g_prefs.getBytes(GPIO_MAP_KEY, &rec, sizeof(rec)) != sizeof(rec) ||
      rec.magic != GPIO_MAP_MAGIC || rec.version != GPIO_MAP_VERSION) {
    gpioConfig::defaults();
    return -1;
  }
  char error[96];
  if (!gpioConfig::validate(rec.pins, error, sizeof(error))) {
    gpioConfig::defaults();
    Serial.printf("[cfg] GPIO record invalid: %s; using factory pins\n", error);
    return -1;
  }
  g_gpioPins = rec.pins;
  return 1;
}

static bool saveGpioMap() {
  GpioMapRecord rec{};
  rec.magic = GPIO_MAP_MAGIC;
  rec.version = GPIO_MAP_VERSION;
  rec.pins = g_gpioPins;
  return g_prefs.putBytes(GPIO_MAP_KEY, &rec, sizeof(rec)) == sizeof(rec);
}

static void safeStr(char *dst, size_t dstLen, const char *src) {
  if (!src) { dst[0] = '\0'; return; }
  strncpy(dst, src, dstLen - 1);
  dst[dstLen - 1] = '\0';
}

void settingsDefaults() {
  memset(&g_cfg, 0, sizeof(g_cfg));
  displayZoneDefaults();
  gpioConfig::defaults();

  // ---------------- network ----------------
  g_cfg.wifiMode      = WIFI_STA_FALLBACK_AP;
  safeStr(g_cfg.staSsid, sizeof(g_cfg.staSsid), "");
  safeStr(g_cfg.staPass, sizeof(g_cfg.staPass), "");
  safeStr(g_cfg.apSsid,  sizeof(g_cfg.apSsid),  "GH-FanCtrl");
  safeStr(g_cfg.apPass,  sizeof(g_cfg.apPass),  "");       // open AP out of the box
  g_cfg.staRetryMin    = DEFAULT_STA_RETRY_MIN;
  g_cfg.staTimeoutSec  = 20;

  // ---------------- credentials ----------------
  safeStr(g_cfg.adminUser, sizeof(g_cfg.adminUser), "admin");
  safeStr(g_cfg.adminPass, sizeof(g_cfg.adminPass), "admin");

  // ---------------- control ----------------
  g_cfg.controlMode    = CONTROL_TEMPERATURE;   // "Heat / Temperature"
  g_cfg.relayRunSec    = DEFAULT_RUN_SEC;
  g_cfg.relayRearmSec  = DEFAULT_REARM_SEC;
  g_cfg.scheduleEnabled = true;
  g_cfg.scheduleFromMin = DEFAULT_SCHED_FROM;
  g_cfg.scheduleToMin   = DEFAULT_SCHED_TO;

  // ---------------- buzzer ----------------
  g_cfg.buzzerEnabled = true;
  g_cfg.buzzerPassive = true;
  g_cfg.buzzerBeepMs  = 120;
  g_cfg.buzzerGapMs   = 80;
  g_cfg.buzzerRepeats = 3;

  // ---------------- modbus ----------------
  g_cfg.modbusBaud      = 9600;      // sensor factory default
  g_cfg.modbusParity    = 0;         // None
  g_cfg.modbusDataBits  = 8;
  g_cfg.modbusStopBits  = 1;
  g_cfg.modbusPollMs    = DEFAULT_POLL_MS;
  g_cfg.modbusTimeoutMs = 300;
  g_cfg.modbusRetries   = 2;

  // ---------------- time ----------------
  g_cfg.tzOffsetMin = 480;           // UTC+8 (Asia/Singapore, Asia/Manila)
  g_cfg.autoSyncRtc = true;
  safeStr(g_cfg.ntpServer, sizeof(g_cfg.ntpServer), "pool.ntp.org");

  // ---------------- relays ----------------
  // Most bare relay boards are active-LOW; most "smart" modules are active-HIGH.
  g_cfg.relayActiveHighMask = 0x3F;  // all six default to active HIGH

  // ---------------- zones ----------------
  // One zone per sensor, all sharing the same RS485 bus.
  g_cfg.zoneCount = 1;
  memset(g_cfg.zones, 0, sizeof(g_cfg.zones));

  ZoneConfig &z0 = g_cfg.zones[0];
  z0.enabled   = true;
  z0.address   = 1;                       // sensor factory default address
  safeStr(z0.name, sizeof(z0.name), "Zone 1");
  z0.setpoint  = 30.0f;                   // deg C (temperature control)
  z0.hysteresis = 0.5f;
  z0.relayMask = 0x01;                    // relay 1 = fan 1

  // ---------------- LED panels ----------------
  // Three panels: temperature, humidity, setpoint.
  //
  // Every panel leaves the factory at address 0x01 - the sensor's own default -
  // so the addresses below are the ones the panels must be re-addressed to.
  // Re-address them from the front-panel buttons (hold SW2, cycle to Address),
  // one panel at a time, or with POST /api/displays/address while only one
  // panel is powered. Writing to 0x02 changes every panel sitting on the bus at
  // the "from" address at once, so never provision with several panels connected.
  g_cfg.displayCount      = 3;
  g_cfg.setpointZone      = 0;            // zone 1
  g_cfg.displayRefreshSec = DISPLAY_REFRESH_SEC;
  memset(g_cfg.displays, 0, sizeof(g_cfg.displays));

  static const uint8_t kDefaultContent[3] = {
    DISPLAY_TEMPERATURE, DISPLAY_HUMIDITY, DISPLAY_SETPOINT
  };
  for (uint8_t i = 0; i < 3; i++) {
    DisplayConfig &d = g_cfg.displays[i];
    d.enabled = true;
    d.address = (uint8_t)(DEFAULT_DISPLAY_ADDR_BASE + i);   // 0x02, 0x03, 0x04
    d.content = kDefaultContent[i];
  }
}

void settingsSanitize() {
  if (g_cfg.wifiMode > WIFI_STA_ONLY) g_cfg.wifiMode = WIFI_STA_FALLBACK_AP;
  if (g_cfg.controlMode > CONTROL_HUMIDITY) g_cfg.controlMode = CONTROL_TEMPERATURE;

  // always keep a usable AP SSID
  if (g_cfg.apSsid[0] == '\0') safeStr(g_cfg.apSsid, sizeof(g_cfg.apSsid), "GH-FanCtrl");
  // WPA2 needs 8..63 chars, otherwise it must be an open network
  size_t apl = strlen(g_cfg.apPass);
  if (apl != 0 && apl < 8) g_cfg.apPass[0] = '\0';

  if (g_cfg.staRetryMin == 0)   g_cfg.staRetryMin = DEFAULT_STA_RETRY_MIN;
  if (g_cfg.staRetryMin > 1440) g_cfg.staRetryMin = 1440;
  if (g_cfg.staTimeoutSec < 5)  g_cfg.staTimeoutSec = 5;
  if (g_cfg.staTimeoutSec > 300) g_cfg.staTimeoutSec = 300;

  if (g_cfg.adminUser[0] == '\0') safeStr(g_cfg.adminUser, sizeof(g_cfg.adminUser), "admin");
  if (g_cfg.adminPass[0] == '\0') safeStr(g_cfg.adminPass, sizeof(g_cfg.adminPass), "admin");

  if (g_cfg.relayRunSec == 0)   g_cfg.relayRunSec = DEFAULT_RUN_SEC;
  if (g_cfg.relayRunSec > 86400) g_cfg.relayRunSec = 86400;
  if (g_cfg.relayRearmSec > 3600) g_cfg.relayRearmSec = 3600;

  if (g_cfg.scheduleFromMin > 1439) g_cfg.scheduleFromMin = DEFAULT_SCHED_FROM;
  if (g_cfg.scheduleToMin   > 1439) g_cfg.scheduleToMin   = DEFAULT_SCHED_TO;

  if (g_cfg.buzzerBeepMs == 0)   g_cfg.buzzerBeepMs = 120;
  if (g_cfg.buzzerBeepMs > 5000) g_cfg.buzzerBeepMs = 5000;
  if (g_cfg.buzzerGapMs  > 5000) g_cfg.buzzerGapMs  = 0;
  if (g_cfg.buzzerRepeats == 0 || g_cfg.buzzerRepeats > 20) g_cfg.buzzerRepeats = 3;

  // sensor supports 2400 / 4800 / 9600
  if (g_cfg.modbusBaud != 2400 && g_cfg.modbusBaud != 4800 && g_cfg.modbusBaud != 9600) {
    g_cfg.modbusBaud = 9600;
  }
  if (g_cfg.modbusParity > 2)    g_cfg.modbusParity = 0;
  if (g_cfg.modbusDataBits < 5 || g_cfg.modbusDataBits > 8) g_cfg.modbusDataBits = 8;
  if (g_cfg.modbusStopBits < 1 || g_cfg.modbusStopBits > 2) g_cfg.modbusStopBits = 1;
  if (g_cfg.modbusPollMs < 200)   g_cfg.modbusPollMs = DEFAULT_POLL_MS;
  if (g_cfg.modbusPollMs > 60000) g_cfg.modbusPollMs = 60000;
  if (g_cfg.modbusTimeoutMs < 50)  g_cfg.modbusTimeoutMs = 50;
  if (g_cfg.modbusTimeoutMs > 2000) g_cfg.modbusTimeoutMs = 2000;
  if (g_cfg.modbusRetries > 10)    g_cfg.modbusRetries = 10;

  if (g_cfg.tzOffsetMin < -840 || g_cfg.tzOffsetMin > 840) g_cfg.tzOffsetMin = 0;
  if (g_cfg.ntpServer[0] == '\0') safeStr(g_cfg.ntpServer, sizeof(g_cfg.ntpServer), "pool.ntp.org");

  g_cfg.relayActiveHighMask &= ((1u << RELAY_COUNT) - 1u);

  char gpioError[96];
  if (!gpioConfig::validate(g_gpioPins, gpioError, sizeof(gpioError))) {
    gpioConfig::defaults();
  }

  if (g_cfg.zoneCount > MAX_ZONES) g_cfg.zoneCount = MAX_ZONES;
  for (uint8_t i = 0; i < g_cfg.zoneCount; i++) {
    ZoneConfig &z = g_cfg.zones[i];
    if (z.address < 1 || z.address > 247) z.address = 1;
    if (z.name[0] == '\0') snprintf(z.name, sizeof(z.name), "Zone %u", i + 1);
    if (!isfinite(z.setpoint))  z.setpoint = 0;
    if (z.setpoint < -100) z.setpoint = -100;
    if (z.setpoint > 200)  z.setpoint = 200;
    if (!isfinite(z.hysteresis)) z.hysteresis = 0.5f;
    if (z.hysteresis < 0)   z.hysteresis = 0;
    if (z.hysteresis > 50)  z.hysteresis = 50;
    // Drop bits for relays that do not exist on this build.
    z.relayMask &= (uint8_t)((1u << RELAY_COUNT) - 1u);
  }
  // ---- LED panels --------------------------------------------------------
  if (g_cfg.displayCount > MAX_DISPLAYS) g_cfg.displayCount = MAX_DISPLAYS;
  if (g_cfg.displayRefreshSec < 1)   g_cfg.displayRefreshSec = DISPLAY_REFRESH_SEC;
  if (g_cfg.displayRefreshSec > 600) g_cfg.displayRefreshSec = 600;
  if (g_cfg.setpointZone >= MAX_ZONES) g_cfg.setpointZone = 0;
  for (uint8_t i = 0; i < MAX_DISPLAYS; i++) {
    if (g_displayZones[i] != DISPLAY_ZONE_AUTO &&
        g_displayZones[i] >= g_cfg.zoneCount) {
      g_displayZones[i] = DISPLAY_ZONE_AUTO;
    }
  }

  for (uint8_t i = 0; i < g_cfg.displayCount; i++) {
    DisplayConfig &d = g_cfg.displays[i];
    if (d.address < 1 || d.address > 247) d.address = (uint8_t)(DEFAULT_DISPLAY_ADDR_BASE + i);
    if (d.content > DISPLAY_RELAY_COUNT)  d.content = DISPLAY_NONE;
    // Two panels on one address would answer each other and garble the bus.
    for (uint8_t j = 0; j < i; j++) {
      if (g_cfg.displays[j].enabled && g_cfg.displays[j].address == d.address) {
        d.address = (uint8_t)((d.address % 247) + 1);
      }
    }
  }

  // no duplicate addresses among enabled zones -> keep the first, mute the rest
  for (uint8_t i = 0; i < g_cfg.zoneCount; i++) {
    if (!g_cfg.zones[i].enabled) continue;
    for (uint8_t j = i + 1; j < g_cfg.zoneCount; j++) {
      if (g_cfg.zones[j].address == g_cfg.zones[i].address) g_cfg.zones[j].enabled = false;
    }
  }
}

// v1 stored one relay number per zone (1..6, 0 = none). v2 stores a bitmask.
// The struct is the same size, so the blob loads unchanged - only the meaning
// of that one byte differs, and it is converted here.
static void migrateV1ToV2() {
  for (uint8_t i = 0; i < g_cfg.zoneCount; i++) {
    ZoneConfig &z = g_cfg.zones[i];
    uint8_t legacy = z.relayMask;              // still holds the v1 relay number
    z.relayMask = (legacy >= 1 && legacy <= RELAY_COUNT) ? (uint8_t)(1u << (legacy - 1)) : 0;
  }
}

bool settingsLoad() {
  s_migrated = false;
  s_preserveOnLoadFailure = false;
  displayZoneDefaults();
  gpioConfig::defaults();
  if (!g_prefs.begin(NVS_NAMESPACE, true)) {
    // A read-only open fails when the namespace has never been created. Open
    // read/write once to distinguish a genuinely empty namespace from an NVS
    // error or an existing record that must not be overwritten.
    if (!g_prefs.begin(NVS_NAMESPACE, false)) {
      s_preserveOnLoadFailure = true;
      Serial.println(F("[cfg] load: NVS could not be opened; preserving existing data"));
      return false;
    }
    bool empty = g_prefs.getUInt("magic", 0) == 0 &&
                 g_prefs.getBytesLength("cfg") == 0 &&
                 g_prefs.getBytesLength(DISPLAY_ZONE_KEY) == 0 &&
                 g_prefs.getBytesLength(GPIO_MAP_KEY) == 0;
    g_prefs.end();
    s_preserveOnLoadFailure = !empty;
    Serial.println(empty ? F("[cfg] load: NVS namespace is empty (first boot)")
                         : F("[cfg] load: existing NVS data is not readable; preserving it"));
    return false;
  }

  uint32_t magic = g_prefs.getUInt("magic", 0);
  uint16_t ver   = g_prefs.getUShort("ver", 0);
  size_t   sz    = g_prefs.getBytesLength("cfg");

  Serial.printf("[cfg] load: magic=0x%08lX ver=%u size=%u (want magic=0x%08lX ver=%u size=%u)\n",
                (unsigned long)magic, (unsigned)ver, (unsigned)sz,
                (unsigned long)CFG_MAGIC, (unsigned)CFG_VERSION, (unsigned)sizeof(Settings));

  bool ok = false;
  if (magic != CFG_MAGIC) {
    s_preserveOnLoadFailure = true;
    g_prefs.end();
    return false;
  }

  // Schemas v1 and v2 are both 708 bytes - the relay field only changed meaning,
  // never width - so they take the same migration path. v1 additionally needs
  // its single relay number converted to a bitmask.
  const bool legacy = (ver == 1 || ver == 2) && (sz == SETTINGS_SIZE_V2);

  if (sz == sizeof(Settings) && ver == CFG_VERSION) {
    // Current schema: read straight in.
    ok = (g_prefs.getBytes("cfg", &g_cfg, sizeof(Settings)) == sizeof(Settings));
  } else if (legacy) {
    // Older schema: copy its bytes over a zeroed Settings so the prefix is
    // preserved verbatim and the appended display block stays off.
    memset(&g_cfg, 0, sizeof(g_cfg));
    ok = (g_prefs.getBytes("cfg", &g_cfg, SETTINGS_SIZE_V2) == SETTINGS_SIZE_V2);
    if (ok) {
      if (ver == 1) {
        migrateV1ToV2();
        Serial.println(F("[cfg] migrated settings v1 -> v2 (single relay -> relay mask)"));
      }
      s_migrated = true;
      Serial.println(F("[cfg] migrated settings -> v3 (LED panel block added)"));
    }
  }
  if (!ok) s_preserveOnLoadFailure = true;
  if (ok) {
    int8_t zoneStatus = loadDisplayZones();
    if (zoneStatus < 0) {
      Serial.println(F("[cfg] panel zone record invalid; using Automatic selections"));
      // Do not rewrite the main cfg blob because of this optional record. A
      // subsequent normal Save will replace the invalid record.
    } else if (zoneStatus == 0) {
      Serial.println(F("[cfg] no panel zone record; using Automatic selections"));
    }
    int8_t gpioStatus = loadGpioMap();
    if (gpioStatus < 0) {
      Serial.println(F("[cfg] GPIO record invalid; using factory pin assignments"));
    } else if (gpioStatus == 0) {
      Serial.println(F("[cfg] no GPIO record; using factory pin assignments"));
    }
  }
  g_prefs.end();
  if (ok) { s_saveOk = true; s_saveError = ""; }   // loaded fine: nothing to save
  return ok;
}

void settingsSave() {
  settingsSanitize();
  s_saveError = "";

  if (!g_prefs.begin(NVS_NAMESPACE, false)) {
    // begin() also returns false when this same Preferences object is already
    // open, which would mean a caller forgot g_prefs.end(). Say so out loud.
    s_saveOk = false;
    s_saveError = "could not open the NVS namespace for writing";
    Serial.println(F("[cfg] SAVE FAILED: could not open NVS namespace for writing"));
    return;
  }

  size_t wMagic = g_prefs.putUInt("magic", CFG_MAGIC);
  size_t wVer   = g_prefs.putUShort("ver", CFG_VERSION);
  size_t wCfg   = g_prefs.putBytes("cfg", &g_cfg, sizeof(Settings));
  bool    wZones = saveDisplayZones();
  bool    wGpio  = saveGpioMap();

  // Read the values straight back before closing the handle. putBytes()
  // commits, but a short write or a full NVS partition would otherwise look
  // exactly like a successful save until the next reboot wipes the settings.
  uint32_t magic = g_prefs.getUInt("magic", 0);
  uint16_t ver   = g_prefs.getUShort("ver", 0);
  size_t   sz    = g_prefs.getBytesLength("cfg");
  DisplayZoneRecord zoneRead{};
  size_t zoneSz = g_prefs.getBytes(DISPLAY_ZONE_KEY, &zoneRead, sizeof(zoneRead));
  bool zonesOk = wZones && zoneSz == sizeof(zoneRead) &&
                 zoneRead.magic == DISPLAY_ZONE_MAGIC &&
                 zoneRead.version == DISPLAY_ZONE_VERSION &&
                 memcmp(zoneRead.zones, g_displayZones, MAX_DISPLAYS) == 0;
  GpioMapRecord gpioRead{};
  size_t gpioSz = g_prefs.getBytes(GPIO_MAP_KEY, &gpioRead, sizeof(gpioRead));
  bool gpioOk = wGpio && gpioSz == sizeof(gpioRead) &&
                gpioRead.magic == GPIO_MAP_MAGIC &&
                gpioRead.version == GPIO_MAP_VERSION &&
                gpioConfig::equal(gpioRead.pins, g_gpioPins);
  g_prefs.end();

  bool ok = (wMagic == sizeof(uint32_t)) && (wVer == sizeof(uint16_t)) &&
            (wCfg == sizeof(Settings)) && zonesOk && gpioOk &&
            (magic == CFG_MAGIC) && (ver == CFG_VERSION) && (sz == sizeof(Settings));

  s_saveOk = ok;
  if (!ok) {
    s_saveError = "NVS write did not verify";
    Serial.printf("[cfg] SAVE FAILED: wrote magic=%u ver=%u cfg=%u B, read back magic=0x%08lX ver=%u size=%u (want %u B)\n",
                  (unsigned)wMagic, (unsigned)wVer, (unsigned)wCfg,
                  (unsigned long)magic, (unsigned)ver, (unsigned)sz,
                  (unsigned)sizeof(Settings));
  } else {
    Serial.printf("[cfg] saved %u B, schema v%u\n", (unsigned)sz, (unsigned)ver);
  }
}

bool        settingsLastSaveOk()    { return s_saveOk; }
const char *settingsLastSaveError() { return s_saveError.c_str(); }

void settingsBegin() {
  if (!settingsLoad()) {
    settingsDefaults();
    settingsSanitize();
    if (s_preserveOnLoadFailure) {
      s_saveOk = false;
      s_saveError = "unrecognized settings preserved; explicit save required";
      Serial.println(F("[cfg] unrecognized settings preserved - no defaults written"));
    } else {
      settingsSave();
      Serial.println(F("[cfg] NVS empty - wrote factory defaults"));
    }
  } else {
    settingsSanitize();
    // A v1 blob was just migrated in memory; write it back as v2 straight away
    // so a crash before the next user-initiated save cannot lose the upgrade.
    if (s_migrated) settingsSave();
    Serial.printf("[cfg] loaded %u zone(s), mode=%s\n", g_cfg.zoneCount,
                  g_cfg.controlMode == CONTROL_TEMPERATURE ? "Temperature" : "Humidity");
  }
  // Hardware starts only after this point. Later pin saves change g_gpioPins
  // (the stored map) but leave g_gpioPinsActive untouched until the restart.
  gpioConfig::activate();
}

void settingsFactoryReset() {
  settingsDefaults();
  settingsSanitize();
  settingsSave();
}

// ---------------------------------------------------------------------------

int8_t zoneAdd(const ZoneConfig &z) {
  if (g_cfg.zoneCount >= MAX_ZONES) return -1;
  ZoneConfig &dst = g_cfg.zones[g_cfg.zoneCount];
  dst = z;
  g_cfg.zoneCount++;
  settingsSanitize();
  settingsSave();
  return g_cfg.zoneCount - 1;
}

bool zoneRemove(uint8_t index) {
  if (index >= g_cfg.zoneCount) return false;

  // Removing a zone shifts every later index. Keep explicit panel selections
  // attached to the same physical zone, and do not leave a selection pointing
  // at the deleted zone (which could otherwise read a different sensor).
  for (uint8_t i = 0; i < MAX_DISPLAYS; i++) {
    uint8_t configured = g_displayZones[i];
    if (configured == DISPLAY_ZONE_AUTO) continue;
    if (configured == index) g_displayZones[i] = DISPLAY_ZONE_AUTO;
    else if (configured > index) g_displayZones[i] = configured - 1;
  }
  if (g_cfg.setpointZone == index) g_cfg.setpointZone = 0;
  else if (g_cfg.setpointZone > index) g_cfg.setpointZone--;

  for (uint8_t i = index; i + 1 < g_cfg.zoneCount; i++) g_cfg.zones[i] = g_cfg.zones[i + 1];
  g_cfg.zoneCount--;
  memset(&g_cfg.zones[g_cfg.zoneCount], 0, sizeof(ZoneConfig));
  settingsSave();
  return true;
}

bool zoneUpdate(uint8_t index, const ZoneConfig &z) {
  if (index >= g_cfg.zoneCount) return false;
  g_cfg.zones[index] = z;
  settingsSanitize();
  settingsSave();
  return true;
}

ZoneConfig *zoneFind(uint8_t address) {
  for (uint8_t i = 0; i < g_cfg.zoneCount; i++) {
    if (g_cfg.zones[i].address == address) return &g_cfg.zones[i];
  }
  return nullptr;
}

// ---------------------------------------------------------------------------

int8_t displayAddressConflict() {
  for (uint8_t i = 0; i < g_cfg.displayCount; i++) {
    if (!g_cfg.displays[i].enabled) continue;
    uint8_t addr = g_cfg.displays[i].address;
    for (uint8_t z = 0; z < g_cfg.zoneCount; z++) {
      if (g_cfg.zones[z].enabled && g_cfg.zones[z].address == addr) return (int8_t)i;
    }
    for (uint8_t j = 0; j < i; j++) {
      if (g_cfg.displays[j].enabled && g_cfg.displays[j].address == addr) return (int8_t)i;
    }
  }
  return -1;
}
