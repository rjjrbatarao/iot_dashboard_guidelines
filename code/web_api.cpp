#include "web_api.h"
#include "app_config.h"
#include "app_settings.h"
#include "gpio_config.h"
#include "modbus_sensor.h"
#include "rtc_clock.h"
#include "time_service.h"
#include "relay_driver.h"
#include "buzzer.h"
#include "control_engine.h"
#include "display_service.h"
#include "wifi_manager.h"
#include "frontend_data.h"
// ArduinoJson 7 marks containsKey() deprecated in favour of is<T>(). We use it
// deliberately: "was this key present in the request?" is a different question
// from "is this value of type T?", and the partial-patch settings endpoint
// needs the former. Silence the advisory for this translation unit only.
#if defined(__GNUC__)
#pragma GCC diagnostic ignored "-Wdeprecated-declarations"
#endif
#include <ArduinoJson.h>
#include <Update.h>
#include <StreamString.h>
#include <esp_ota_ops.h>
#include <esp_system.h>
#include <nvs.h>
#include <math.h>

WebServer  g_server(HTTP_PORT);
DNSServer  g_dns;

// Deferred actions. A handler must not restart the radio, reboot or reset NVS
// while the response is still being written, so handlers only arm a timer and
// webapi::loop() carries the work out afterwards.
static bool     s_rebootPending = false;
static uint32_t s_rebootAtMs = 0;
static bool     s_factoryPending = false;
static uint32_t s_factoryAtMs = 0;
static bool     s_wifiApplyPending = false;
static uint32_t s_wifiApplyAtMs = 0;

// ===========================================================================
//  Sessions
// ===========================================================================

namespace {

// Play the restart cue when the action is requested, then leave enough time
// for the HTTP response and the complete two-tone pattern before restarting.
void armReboot(uint32_t delayMs) {
  buzzer::restarting();
  s_rebootPending = true;
  s_rebootAtMs = millis() + delayMs;
}

void armFactoryReset(uint32_t delayMs) {
  buzzer::restarting();
  s_factoryPending = true;
  s_factoryAtMs = millis() + delayMs;
}

struct Session {
  char     token[33];
  uint32_t expiresAt;
  bool     used;
};

Session s_sessions[MAX_SESSIONS];

void sessionsInit() {
  for (uint8_t i = 0; i < MAX_SESSIONS; i++) {
    s_sessions[i].token[0] = '\0';
    s_sessions[i].expiresAt = 0;
    s_sessions[i].used = false;
  }
}

void newToken(char *out) {
  static const char kHexChars[] = "0123456789abcdef";
  for (int i = 0; i < 32; i++) out[i] = kHexChars[esp_random() & 0x0F];
  out[32] = '\0';
}

// constant-time-ish comparison so a wrong password cannot be timed out
bool ctEqual(const char *a, const char *b) {
  size_t la = strlen(a), lb = strlen(b);
  uint8_t diff = (uint8_t)(la ^ lb);
  size_t n = (la < lb) ? la : lb;
  for (size_t i = 0; i < n; i++) diff |= (uint8_t)(a[i] ^ b[i]);
  return diff == 0;
}

const char *createSession() {
  uint32_t now = timeclk::synced ? timeclk::epochUtc : (uint32_t)time(nullptr);
  // reuse a free or expired slot
  for (uint8_t i = 0; i < MAX_SESSIONS; i++) {
    if (!s_sessions[i].used || (int32_t)(now - s_sessions[i].expiresAt) >= 0) {
      newToken(s_sessions[i].token);
      s_sessions[i].expiresAt = now + SESSION_TTL_SEC;
      s_sessions[i].used = true;
      return s_sessions[i].token;
    }
  }
  // all busy -> evict the oldest
  newToken(s_sessions[0].token);
  s_sessions[0].expiresAt = now + SESSION_TTL_SEC;
  s_sessions[0].used = true;
  return s_sessions[0].token;
}

bool sessionValid(const char *token) {
  if (!token || token[0] == '\0') return false;
  uint32_t now = timeclk::synced ? timeclk::epochUtc : (uint32_t)time(nullptr);
  for (uint8_t i = 0; i < MAX_SESSIONS; i++) {
    if (s_sessions[i].used && ctEqual(s_sessions[i].token, token) &&
        (int32_t)(now - s_sessions[i].expiresAt) < 0) return true;
  }
  return false;
}

void dropSession(const char *token) {
  for (uint8_t i = 0; i < MAX_SESSIONS; i++) {
    if (s_sessions[i].used && ctEqual(s_sessions[i].token, token)) {
      s_sessions[i].used = false;
      s_sessions[i].token[0] = '\0';
    }
  }
}

// ===========================================================================
//  JSON helpers
// ===========================================================================

void sendJson(int code, JsonDocument &doc) {
  String out;
  serializeJson(doc, out);
  g_server.send(code, "application/json", out);
}

void sendError(int code, const char *msg) {
  JsonDocument doc;
  doc["ok"] = false;
  doc["error"] = msg;
  sendJson(code, doc);
}

void sendOk() {
  JsonDocument doc;
  doc["ok"] = true;
  sendJson(200, doc);
}

const char *wifiModeName(WifiMode m) {
  switch (m) {
    case WIFI_AP_ONLY:         return "ap_only";
    case WIFI_STA_ONLY:        return "sta_only";
    default:                   return "sta_fallback_ap";
  }
}
WifiMode wifiModeFromName(const char *s) {
  if (!s) return WIFI_STA_FALLBACK_AP;
  if (!strcmp(s, "ap_only"))  return WIFI_AP_ONLY;
  if (!strcmp(s, "sta_only")) return WIFI_STA_ONLY;
  return WIFI_STA_FALLBACK_AP;
}

const char *parityName(uint8_t p) { return p == 1 ? "even" : p == 2 ? "odd" : "none"; }
uint8_t parityFromName(const char *s) {
  if (!s) return 0;
  if (!strcmp(s, "even")) return 1;
  if (!strcmp(s, "odd"))  return 2;
  return 0;
}

void minutesToHhMm(uint16_t m, char *buf, size_t len) {
  snprintf(buf, len, "%02u:%02u", m / 60, m % 60);
}

void localIso(char *buf, size_t len) {
  char base[32];
  timeclk::formatLocal(base, sizeof(base), "%Y-%m-%dT%H:%M:%S");
  int16_t tz = g_cfg.tzOffsetMin;
  char sign = tz < 0 ? '-' : '+';
  int16_t a = tz < 0 ? -tz : tz;
  snprintf(buf, len, "%s%c%02d:%02d", base, sign, a / 60, a % 60);
}

// ===========================================================================
//  Settings <-> JSON
// ===========================================================================

static void gpioToJson(JsonObject o) {
  JsonArray relays = o["relayPins"].to<JsonArray>();
  for (uint8_t i = 0; i < RELAY_COUNT; i++) relays.add(g_gpioPins.relay[i]);
  o["buzzerPin"]         = g_gpioPins.buzzer;
  o["buzzerNegativePin"] = g_gpioPins.buzzerNegative;
  o["rs485TxPin"]        = g_gpioPins.rs485Tx;
  o["rs485RxPin"]        = g_gpioPins.rs485Rx;
  o["rs485DePin"]        = (int)g_gpioPins.rs485De;
  o["i2cSdaPin"]         = g_gpioPins.i2cSda;
  o["i2cSclPin"]         = g_gpioPins.i2cScl;
  JsonArray options = o["availablePins"].to<JsonArray>();
  for (uint8_t i = 0; i < gpioConfig::optionCount(); i++) {
    options.add(gpioConfig::optionAt(i));
  }
}

// deferred radio re-apply, defined with the other deferred actions below
void scheduleWifiApply();

enum : uint16_t {
  DIRTY_NONE   = 0,
  DIRTY_WIFI   = 1,
  DIRTY_MODBUS = 2,
  DIRTY_BUZZER = 4,
  DIRTY_RELAY  = 8,
  DIRTY_TIME   = 16,
  DIRTY_AUTH   = 32,
  DIRTY_ZONES  = 64,
  DIRTY_GPIO   = 128
};

void settingsToJson(JsonObject o) {
  gpioToJson(o["gpio"].to<JsonObject>());
  JsonObject w = o["wifi"].to<JsonObject>();
  w["mode"]         = wifiModeName(g_cfg.wifiMode);
  w["staSsid"]      = g_cfg.staSsid;
  w["staPass"]      = g_cfg.staPass;
  w["apSsid"]       = g_cfg.apSsid;
  w["apPass"]       = g_cfg.apPass;
  w["staRetryMin"]  = g_cfg.staRetryMin;
  w["staTimeoutSec"]= g_cfg.staTimeoutSec;

  JsonObject a = o["auth"].to<JsonObject>();
  a["username"] = g_cfg.adminUser;
  a["password"] = g_cfg.adminPass;

  JsonObject c = o["control"].to<JsonObject>();
  c["mode"]            = (g_cfg.controlMode == CONTROL_TEMPERATURE) ? "temperature" : "humidity";
  c["label"]           = control::controlLabel();
  c["unit"]            = control::controlUnit();
  c["runSec"]          = g_cfg.relayRunSec;
  c["rearmSec"]        = g_cfg.relayRearmSec;
  c["scheduleEnabled"] = g_cfg.scheduleEnabled;
  c["fromMin"]         = g_cfg.scheduleFromMin;
  c["toMin"]           = g_cfg.scheduleToMin;
  char buf[8];
  minutesToHhMm(g_cfg.scheduleFromMin, buf, sizeof(buf)); c["fromHhMm"] = buf;
  minutesToHhMm(g_cfg.scheduleToMin,   buf, sizeof(buf)); c["toHhMm"]   = buf;

  JsonObject b = o["buzzer"].to<JsonObject>();
  b["enabled"] = g_cfg.buzzerEnabled;
  b["passive"] = g_cfg.buzzerPassive;
  b["beepMs"]  = g_cfg.buzzerBeepMs;
  b["gapMs"]   = g_cfg.buzzerGapMs;
  b["repeats"] = g_cfg.buzzerRepeats;
  b["pin"]     = g_gpioPins.buzzer;
  b["negativePin"]   = g_gpioPins.buzzerNegative;
  b["negativeLevel"] = buzzer::negativeLevel() ? "HIGH" : "LOW";

  JsonObject m = o["modbus"].to<JsonObject>();
  m["baud"]       = g_cfg.modbusBaud;
  m["parity"]     = parityName(g_cfg.modbusParity);
  m["dataBits"]   = g_cfg.modbusDataBits;
  m["stopBits"]   = g_cfg.modbusStopBits;
  m["pollMs"]     = g_cfg.modbusPollMs;
  m["timeoutMs"]  = g_cfg.modbusTimeoutMs;
  m["retries"]    = g_cfg.modbusRetries;
  m["txPin"]      = g_gpioPins.rs485Tx;
  m["rxPin"]      = g_gpioPins.rs485Rx;
  m["lastFrame"]  = modbus::lastFrameText();

  JsonObject t = o["time"].to<JsonObject>();
  t["tzOffsetMin"] = g_cfg.tzOffsetMin;
  t["autoSyncRtc"] = g_cfg.autoSyncRtc;
  t["ntpServer"]   = g_cfg.ntpServer;

  JsonArray r = o["relays"].to<JsonArray>();
  for (uint8_t i = 0; i < RELAY_COUNT; i++) {
    JsonObject ro = r.add<JsonObject>();
    ro["index"]      = i + 1;
    ro["pin"]        = relay::pinOf(i);
    ro["activeHigh"] = relay::activeHigh(i);
    ro["manual"]     = relay::manualText(relay::states[i].manual);
    ro["pinLevel"]   = relay::pinLevel(i) ? "HIGH" : "LOW";
  }
}

static bool jsonPinValue(JsonVariantConst value, int &pin, const char *name, String &error) {
  if (!value.is<long>()) {
    error = String(name) + " must be a GPIO number";
    return false;
  }
  long parsed = value.as<long>();
  if (parsed < -1 || parsed > 48) {
    error = String(name) + " must be between 0 and 48 (or -1 for not used)";
    return false;
  }
  pin = (int)parsed;
  return true;
}

static bool jsonPinField(JsonObjectConst object, const char *name, uint8_t &destination,
                         String &error) {
  if (!object.containsKey(name)) return true;
  int pin = 0;
  if (!jsonPinValue(object[name], pin, name, error)) return false;
  if (pin < 0) {
    error = String(name) + " cannot be -1";
    return false;
  }
  destination = (uint8_t)pin;
  return true;
}

static bool jsonPinField(JsonObjectConst object, const char *name, int8_t &destination,
                         String &error) {
  if (!object.containsKey(name)) return true;
  int pin = 0;
  if (!jsonPinValue(object[name], pin, name, error)) return false;
  destination = (int8_t)pin;
  return true;
}

uint16_t settingsFromJson(JsonObjectConst o, String &error) {
  uint16_t dirty = DIRTY_NONE;
  error = "";

  // Parse and validate the complete candidate map before changing any other
  // setting. This prevents a bad pin assignment from being partly applied.
  if (o.containsKey("gpio")) {
    JsonObjectConst j = o["gpio"];
    GpioConfig next = g_gpioPins;
    if (j.containsKey("relayPins")) {
      JsonArrayConst values = j["relayPins"];
      if (values.size() != RELAY_COUNT) {
        error = "relayPins must contain exactly six GPIO numbers";
        return DIRTY_NONE;
      }
      uint8_t i = 0;
      for (JsonVariantConst value : values) {
        int pin = 0;
        if (!jsonPinValue(value, pin, "relayPins", error) || pin < 0) {
          if (!error.length()) error = "relayPins cannot contain -1";
          return DIRTY_NONE;
        }
        next.relay[i++] = (uint8_t)pin;
      }
    }
    if (!jsonPinField(j, "buzzerPin", next.buzzer, error) ||
        !jsonPinField(j, "buzzerNegativePin", next.buzzerNegative, error) ||
        !jsonPinField(j, "rs485TxPin", next.rs485Tx, error) ||
        !jsonPinField(j, "rs485RxPin", next.rs485Rx, error) ||
        !jsonPinField(j, "rs485DePin", next.rs485De, error) ||
        !jsonPinField(j, "i2cSdaPin", next.i2cSda, error) ||
        !jsonPinField(j, "i2cSclPin", next.i2cScl, error)) {
      return DIRTY_NONE;
    }
    char gpioError[96];
    if (!gpioConfig::validate(next, gpioError, sizeof(gpioError))) {
      error = gpioError;
      return DIRTY_NONE;
    }
    if (!gpioConfig::equal(next, g_gpioPins)) {
      g_gpioPins = next;
      dirty |= DIRTY_GPIO;
    }
  }

  if (o.containsKey("wifi")) {
    JsonObjectConst w = o["wifi"];
    if (w.containsKey("mode"))        g_cfg.wifiMode = wifiModeFromName(w["mode"] | "");
    if (w.containsKey("staSsid"))     strncpy(g_cfg.staSsid, w["staSsid"] | "", MAX_SSID_LEN);
    if (w.containsKey("staPass"))     strncpy(g_cfg.staPass, w["staPass"] | "", MAX_PASS_LEN);
    if (w.containsKey("apSsid"))      strncpy(g_cfg.apSsid,  w["apSsid"]  | "", MAX_SSID_LEN);
    if (w.containsKey("apPass"))      strncpy(g_cfg.apPass,  w["apPass"]  | "", MAX_PASS_LEN);
    if (w.containsKey("staRetryMin"))   g_cfg.staRetryMin   = (uint16_t)(w["staRetryMin"]   | (int)DEFAULT_STA_RETRY_MIN);
    if (w.containsKey("staTimeoutSec")) g_cfg.staTimeoutSec = (uint16_t)(w["staTimeoutSec"] | 20);
    dirty |= DIRTY_WIFI;
  }
  g_cfg.staSsid[MAX_SSID_LEN] = 0; g_cfg.staPass[MAX_PASS_LEN] = 0;
  g_cfg.apSsid[MAX_SSID_LEN]  = 0; g_cfg.apPass[MAX_PASS_LEN]  = 0;

  if (o.containsKey("auth")) {
    JsonObjectConst a = o["auth"];
    if (a.containsKey("username")) strncpy(g_cfg.adminUser, a["username"] | "admin", 31);
    if (a.containsKey("password")) strncpy(g_cfg.adminPass, a["password"] | "admin", 63);
    g_cfg.adminUser[31] = 0; g_cfg.adminPass[63] = 0;
    dirty |= DIRTY_AUTH;
  }

  if (o.containsKey("control")) {
    JsonObjectConst c = o["control"];
    if (c.containsKey("mode")) {
      const char *m = c["mode"] | "temperature";
      g_cfg.controlMode = (!strcmp(m, "humidity")) ? CONTROL_HUMIDITY : CONTROL_TEMPERATURE;
    }
    if (c.containsKey("runSec"))   g_cfg.relayRunSec   = (uint32_t)(c["runSec"]   | 300);
    if (c.containsKey("rearmSec")) g_cfg.relayRearmSec = (uint32_t)(c["rearmSec"] | 10);
    if (c.containsKey("scheduleEnabled")) g_cfg.scheduleEnabled = c["scheduleEnabled"] | true;
    if (c.containsKey("fromMin")) g_cfg.scheduleFromMin = (uint16_t)(c["fromMin"] | 360);
    if (c.containsKey("toMin"))   g_cfg.scheduleToMin   = (uint16_t)(c["toMin"]   | 1200);
    if (c.containsKey("fromHhMm")) {
      int h = 0, mm = 0; if (sscanf(c["fromHhMm"] | "", "%d:%d", &h, &mm) == 2)
        g_cfg.scheduleFromMin = (uint16_t)constrain(h * 60 + mm, 0, 1439);
    }
    if (c.containsKey("toHhMm")) {
      int h = 0, mm = 0; if (sscanf(c["toHhMm"] | "", "%d:%d", &h, &mm) == 2)
        g_cfg.scheduleToMin = (uint16_t)constrain(h * 60 + mm, 0, 1439);
    }
  }

  if (o.containsKey("buzzer")) {
    JsonObjectConst b = o["buzzer"];
    if (b.containsKey("enabled")) g_cfg.buzzerEnabled = b["enabled"] | true;
    if (b.containsKey("passive")) g_cfg.buzzerPassive = b["passive"] | true;
    if (b.containsKey("beepMs"))  g_cfg.buzzerBeepMs  = (uint16_t)(b["beepMs"]  | 120);
    if (b.containsKey("gapMs"))   g_cfg.buzzerGapMs   = (uint16_t)(b["gapMs"]   | 80);
    if (b.containsKey("repeats")) g_cfg.buzzerRepeats = (uint8_t)(b["repeats"]  | 3);
    dirty |= DIRTY_BUZZER;
  }

  if (o.containsKey("modbus")) {
    JsonObjectConst m = o["modbus"];
    if (m.containsKey("baud"))      g_cfg.modbusBaud      = (uint32_t)(m["baud"] | 9600);
    if (m.containsKey("parity"))    g_cfg.modbusParity    = parityFromName(m["parity"] | "none");
    if (m.containsKey("dataBits"))  g_cfg.modbusDataBits  = (uint8_t)(m["dataBits"] | 8);
    if (m.containsKey("stopBits"))  g_cfg.modbusStopBits  = (uint8_t)(m["stopBits"] | 1);
    if (m.containsKey("pollMs"))    g_cfg.modbusPollMs    = (uint16_t)(m["pollMs"] | 2000);
    if (m.containsKey("timeoutMs")) g_cfg.modbusTimeoutMs = (uint16_t)(m["timeoutMs"] | 200);
    if (m.containsKey("retries"))   g_cfg.modbusRetries   = (uint8_t)(m["retries"] | 2);
    dirty |= DIRTY_MODBUS;
  }

  if (o.containsKey("time")) {
    JsonObjectConst t = o["time"];
    if (t.containsKey("tzOffsetMin")) g_cfg.tzOffsetMin = (int16_t)(t["tzOffsetMin"] | 480);
    if (t.containsKey("autoSyncRtc")) g_cfg.autoSyncRtc = t["autoSyncRtc"] | true;
    if (t.containsKey("ntpServer"))   strncpy(g_cfg.ntpServer, t["ntpServer"] | "pool.ntp.org", MAX_NTP_LEN);
    g_cfg.ntpServer[MAX_NTP_LEN] = 0;
    dirty |= DIRTY_TIME;
  }

  if (o.containsKey("relays")) {
    JsonArrayConst ra = o["relays"];
    for (JsonObjectConst ro : ra) {
      int idx = ro["index"] | 0;
      if (idx < 1 || idx > RELAY_COUNT) continue;
      if (ro.containsKey("activeHigh")) {
        bool ah = ro["activeHigh"] | true;
        if (ah) g_cfg.relayActiveHighMask |=  (1u << (idx - 1));
        else    g_cfg.relayActiveHighMask &= ~(1u << (idx - 1));
        dirty |= DIRTY_RELAY;
      }
    }
  }

  return dirty;
}

// ===========================================================================
//  Status snapshot
// ===========================================================================

// A zone's relay assignment travels as a bitmask plus a decoded list, so the
// dashboard never has to know which bit means which relay.
static void relayMaskToJson(JsonObject o, uint8_t mask) {
  o["relayMask"]    = mask;
  o["relayEnabled"] = mask != 0;
  JsonArray rl = o["relays"].to<JsonArray>();
  uint8_t first = 0;
  for (uint8_t i = 0; i < RELAY_COUNT; i++) {
    if (mask & (1u << i)) {
      rl.add(i + 1);
      if (!first) first = i + 1;
    }
  }
  o["relay"] = first;   // legacy single-relay field, lowest assigned relay
}

// Accept either the new mask or the legacy single-relay number.
static uint8_t relayMaskFromJson(JsonObjectConst o) {
  if (o.containsKey("relayMask")) {
    long m = o["relayMask"] | 0;
    if (m < 0) m = 0;
    if (m > 255) m = 255;
    return (uint8_t)m;
  }
  if (o.containsKey("relays")) {
    JsonArrayConst a = o["relays"];
    uint8_t mask = 0;
    for (JsonVariantConst v : a) {
      long n = v | 0;
      if (n >= 1 && n <= RELAY_COUNT) mask |= (uint8_t)(1u << (n - 1));
    }
    return mask;
  }
  long r = o["relay"] | 0;                 // legacy: one relay number
  return (r >= 1 && r <= RELAY_COUNT) ? (uint8_t)(1u << (r - 1)) : 0;
}

void buildStatus(JsonDocument &doc) {
  // ---- device -------------------------------------------------------------
  JsonObject d = doc["device"].to<JsonObject>();
  d["name"]        = FW_NAME;
  d["version"]     = FW_VERSION;
  d["build"]       = FW_BUILD;
  d["chip"]        = "Controller";
  d["chipRevision"]= ESP.getChipRevision();
  d["cores"]       = ESP.getChipCores();
  d["cpuMhz"]      = ESP.getCpuFreqMHz();
  d["mac"]         = wifi::macAddress();
  d["uptimeSec"]   = millis() / 1000;
  d["freeHeap"]    = ESP.getFreeHeap();
  d["minFreeHeap"] = ESP.getMinFreeHeap();
  d["freePsram"]   = ESP.getFreePsram();
  d["totalPsram"]  = ESP.getPsramSize();
  d["flashSize"]   = ESP.getFlashChipSize();
  d["flashSpeed"]  = ESP.getFlashChipSpeed();
  d["sketchSize"]  = ESP.getSketchSize();
  d["freeSketchSpace"] = ESP.getFreeSketchSpace();
  d["settingsBytes"]   = (uint32_t)sizeof(Settings);
  d["resetReason"] = esp_reset_reason();

  nvs_stats_t ns;
  memset(&ns, 0, sizeof(ns));
  if (nvs_get_stats(NVS_NAMESPACE, &ns) == ESP_OK) {
    d["nvsUsed"]      = (uint32_t)ns.used_entries;
    d["nvsFree"]      = (uint32_t)ns.free_entries;
    d["nvsTotal"]     = (uint32_t)ns.total_entries;
  }

  // ---- time ---------------------------------------------------------------
  JsonObject t = doc["time"].to<JsonObject>();
  t["epoch"]       = timeclk::epochUtc;
  t["source"]      = timeclk::sourceText();
  t["synced"]      = timeclk::synced;
  t["ntpOk"]       = timeclk::ntpOk;
  t["rtcPresent"]  = rtc::present;
  t["rtcLostPower"]= rtc::lostPower();
  t["rtcRunning"]  = rtc::running();
  t["rtcStatus"]   = rtc::statusText();
  t["rtcTemp"]     = rtc::present ? rtc::temperatureC() : NAN;
  t["tzOffsetMin"] = g_cfg.tzOffsetMin;
  char iso[40], human[24];
  localIso(iso, sizeof(iso));
  timeclk::formatLocal(human, sizeof(human), "%Y-%m-%d %H:%M:%S");
  t["iso"]   = iso;
  t["local"] = human;
  JsonObject sc = t["schedule"].to<JsonObject>();
  sc["enabled"]  = g_cfg.scheduleEnabled;
  sc["fromMin"]  = g_cfg.scheduleFromMin;
  sc["toMin"]    = g_cfg.scheduleToMin;
  char hb[8];
  minutesToHhMm(g_cfg.scheduleFromMin, hb, sizeof(hb)); sc["from"] = hb;
  minutesToHhMm(g_cfg.scheduleToMin,   hb, sizeof(hb)); sc["to"]   = hb;
  sc["inWindow"] = timeclk::inScheduleWindow();

  // ---- network ------------------------------------------------------------
  JsonObject n = doc["network"].to<JsonObject>();
  n["mode"]         = wifiModeName(g_cfg.wifiMode);
  n["staEnabled"]   = wifi::info.staEnabled;
  n["staConnected"] = wifi::info.staConnected;
  n["staConnecting"]= wifi::info.staConnecting;
  n["apActive"]     = wifi::info.apActive;
  n["ssid"]         = wifi::info.staSsid;
  n["ip"]           = wifi::info.staIp;
  n["rssi"]         = wifi::info.staConnected ? wifi::rssi() : 0;
  n["apSsid"]       = wifi::info.apSsid;
  n["apIp"]         = wifi::info.apIp;
  n["status"]       = wifi::info.status;
  n["retryMin"]     = g_cfg.staRetryMin;
  n["timeoutSec"]   = g_cfg.staTimeoutSec;
  n["failures"]     = wifi::info.staFailures;
  n["successes"]    = wifi::info.staSuccesses;
  n["channel"]      = wifi::channel();
  if (wifi::info.staEnabled && !wifi::info.staConnected && !wifi::info.staConnecting) {
    int32_t left = (int32_t)(wifi::info.staNextRetry - millis());
    n["nextRetryInSec"] = left > 0 ? (uint32_t)(left / 1000) : 0;
  } else {
    n["nextRetryInSec"] = 0;
  }

  // ---- control ------------------------------------------------------------
  JsonObject c = doc["control"].to<JsonObject>();
  c["mode"]            = (g_cfg.controlMode == CONTROL_TEMPERATURE) ? "temperature" : "humidity";
  c["label"]           = control::controlLabel();
  c["unit"]            = control::controlUnit();
  c["runSec"]          = g_cfg.relayRunSec;
  c["rearmSec"]        = g_cfg.relayRearmSec;
  c["scheduleEnabled"] = g_cfg.scheduleEnabled;
  c["inWindow"]        = timeclk::inScheduleWindow();
  c["fromMin"]         = g_cfg.scheduleFromMin;
  c["toMin"]           = g_cfg.scheduleToMin;
  minutesToHhMm(g_cfg.scheduleFromMin, hb, sizeof(hb)); c["from"] = hb;
  minutesToHhMm(g_cfg.scheduleToMin,   hb, sizeof(hb)); c["to"]   = hb;
  c["alarmZones"]      = control::alarmZoneCount();

  // ---- relays -------------------------------------------------------------
  JsonArray rl = doc["relays"].to<JsonArray>();
  uint8_t activeRelays = 0;
  for (uint8_t i = 0; i < RELAY_COUNT; i++) {
    JsonObject ro = rl.add<JsonObject>();
    ro["index"]      = i + 1;
    ro["pin"]        = relay::pinOf(i);
    ro["activeHigh"] = relay::activeHigh(i);
    ro["manual"]     = relay::manualText(relay::states[i].manual);
    ro["pinLevel"]   = relay::pinLevel(i) ? "HIGH" : "LOW";
    ro["autoOn"]     = relay::states[i].autoOn;
    ro["active"]     = relay::states[i].active;
    ro["onSec"]      = relay::onSeconds(i);
    ro["toggles"]    = relay::states[i].toggles;
    ro["demanded"]   = control::relayDemanded(i);
    if (relay::states[i].active) activeRelays++;
  }

  // ---- zones --------------------------------------------------------------
  JsonArray zs = doc["zones"].to<JsonArray>();
  uint8_t online = 0;
  uint32_t now = millis();
  for (uint8_t i = 0; i < g_cfg.zoneCount; i++) {
    ZoneConfig &c = g_cfg.zones[i];
    ZoneState  &s = g_zoneState[i];
    JsonObject zo = zs.add<JsonObject>();
    zo["index"]       = i;
    zo["enabled"]     = c.enabled;
    zo["address"]     = c.address;
    zo["name"]        = c.name;
    zo["setpoint"]    = c.setpoint;
    zo["hysteresis"]  = c.hysteresis;
    relayMaskToJson(zo, c.relayMask);
    zo["temperature"] = s.valid ? s.temperature : NAN;
    zo["humidity"]    = s.valid ? s.humidity    : NAN;
    zo["controlValue"]= s.valid ? control::controlValue(s) : NAN;
    zo["valid"]       = s.valid;
    zo["alarm"]       = s.alarm;
    zo["fanOn"]       = s.fanOn;
    zo["readsOk"]     = s.readsOk;
    zo["readsFail"]   = s.readsFail;
    zo["status"]      = s.status;
    zo["lastOkAgeSec"]= s.lastOkMs ? (now - s.lastOkMs) / 1000 : 0;
    zo["fanRemainingSec"] = (s.fanOn && s.fanUntilMs > now) ? (s.fanUntilMs - now) / 1000 : 0;
    if (s.valid) online++;
  }

  // ---- buzzer / modbus ----------------------------------------------------
  JsonObject bz = doc["buzzer"].to<JsonObject>();
  bz["enabled"] = g_cfg.buzzerEnabled;
  bz["passive"] = g_cfg.buzzerPassive;
  bz["busy"]    = buzzer::busy();
  bz["pin"]     = g_gpioPinsActive.buzzer;
  bz["negativePin"] = g_gpioPinsActive.buzzerNegative;
  bz["negativeLevel"] = buzzer::negativeLevel() ? "HIGH" : "LOW";

  JsonObject mb = doc["modbus"].to<JsonObject>();
  mb["baud"]      = g_cfg.modbusBaud;
  mb["parity"]    = parityName(g_cfg.modbusParity);
  mb["dataBits"]  = g_cfg.modbusDataBits;
  mb["stopBits"]  = g_cfg.modbusStopBits;
  mb["pollMs"]    = g_cfg.modbusPollMs;
  mb["timeoutMs"] = g_cfg.modbusTimeoutMs;
  mb["retries"]   = g_cfg.modbusRetries;
  mb["txPin"]     = g_gpioPinsActive.rs485Tx;
  mb["rxPin"]     = g_gpioPinsActive.rs485Rx;
  mb["lastFrame"] = modbus::lastFrameText();

  JsonObject sm = doc["summary"].to<JsonObject>();
  sm["alarmZones"]   = control::alarmZoneCount();
  sm["activeRelays"] = activeRelays;
  sm["sensorsOnline"]= online;
  sm["zonesConfigured"] = g_cfg.zoneCount;
  sm["inWindow"]     = timeclk::inScheduleWindow();
}

// ===========================================================================
//  Zone JSON
// ===========================================================================

void zoneToJson(JsonObject o, uint8_t i) {
  ZoneConfig &c = g_cfg.zones[i];
  o["index"]      = i;
  o["enabled"]    = c.enabled;
  o["address"]    = c.address;
  o["name"]       = c.name;
  o["zone"]       = c.name;
  o["setpoint"]   = c.setpoint;
  o["hysteresis"] = c.hysteresis;
  relayMaskToJson(o, c.relayMask);
}

bool zoneFromJson(JsonObjectConst o, ZoneConfig &z) {
  z.enabled    = o["enabled"] | true;
  long addr    = o["address"] | 1;
  z.address    = (uint8_t)constrain(addr, 1, 247);
  const char *nm = o["name"] | o["zone"] | "";
  strncpy(z.name, nm, MAX_NAME_LEN);
  z.name[MAX_NAME_LEN] = 0;
  z.setpoint   = (float)(o["setpoint"] | 0.0);
  z.hysteresis = (float)(o["hysteresis"] | 0.5);
  z.relayMask  = relayMaskFromJson(o);
  if (z.name[0] == '\0') snprintf(z.name, sizeof(z.name), "Zone %u", (unsigned)(o["index"] | 0) + 1);
  return true;
}

// ===========================================================================
//  Handlers
// ===========================================================================

void hLogin() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  const char *u = doc["username"] | "";
  const char *p = doc["password"] | "";
  if (ctEqual(g_cfg.adminUser, u) && ctEqual(g_cfg.adminPass, p)) {
    const char *tok = createSession();
    JsonDocument out;
    out["ok"] = true;
    out["token"] = tok;
    out["username"] = g_cfg.adminUser;
    out["expiresInSec"] = SESSION_TTL_SEC;
    sendJson(200, out);
    Serial.printf("[auth] login ok for \"%s\"\n", u);
  } else {
    Serial.printf("[auth] login DENIED for \"%s\"\n", u);
    delay(300);   // blunt-force slowdown
    sendError(401, "Invalid username or password");
  }
}

void hLogout() {
  String a = g_server.header("Authorization");
  if (a.startsWith("Bearer ")) dropSession(a.substring(7).c_str());
  sendOk();
}

void hSession() {
  JsonDocument doc;
  doc["ok"] = true;
  doc["authenticated"] = webapi::authorized();
  doc["username"] = g_cfg.adminUser;
  sendJson(200, doc);
}

void hStatus() {
  JsonDocument doc;
  buildStatus(doc);
  sendJson(200, doc);
}

void hSettings() {
  JsonDocument doc;
  doc["ok"] = true;
  doc["persisted"] = settingsLastSaveOk();
  if (!settingsLastSaveOk() && settingsLastSaveError()[0]) doc["saveError"] = settingsLastSaveError();
  settingsToJson(doc.to<JsonObject>());
  JsonArray zs = doc["zones"].to<JsonArray>();
  for (uint8_t i = 0; i < g_cfg.zoneCount; i++) zoneToJson(zs.add<JsonObject>(), i);
  sendJson(200, doc);
}

void hSettingsPost() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  String settingsError;
  uint16_t dirty = settingsFromJson(doc.as<JsonObject>(), settingsError);
  if (settingsError.length()) {
    sendError(400, settingsError.c_str());
    return;
  }
  settingsSave();
  bool saved = settingsLastSaveOk();
  bool restartForPins = (dirty & DIRTY_GPIO) && saved;

  // A pin change needs a clean restart: old outputs must be released before
  // any module starts using the new UART, I2C, buzzer, or relay mapping.
  if (saved && !restartForPins) {
    if (dirty & DIRTY_MODBUS) modbus::applyConfig();
    if (dirty & DIRTY_BUZZER) buzzer::begin();
    if (dirty & DIRTY_RELAY)  relay::applyConfig();
  }

  JsonDocument out;
  out["ok"] = true;
  out["saved"] = saved;
  out["persisted"] = saved;
  if (!saved) out["error"] = settingsLastSaveError();
  out["wifiRestartPending"] = (dirty & DIRTY_WIFI) && !restartForPins;
  out["restartPending"] = restartForPins;
  sendJson(saved ? 200 : 500, out);

  if (restartForPins) webapi::requestReboot();
  else if (dirty & DIRTY_WIFI) scheduleWifiApply();   // response flushes first
}

void hZones() {
  JsonDocument doc;
  doc["ok"] = true;
  JsonArray zs = doc["zones"].to<JsonArray>();
  for (uint8_t i = 0; i < g_cfg.zoneCount; i++) {
    JsonObject o = zs.add<JsonObject>();
    zoneToJson(o, i);
    o["temperature"] = g_zoneState[i].valid ? g_zoneState[i].temperature : NAN;
    o["humidity"]    = g_zoneState[i].valid ? g_zoneState[i].humidity    : NAN;
    o["valid"]       = g_zoneState[i].valid;
    o["alarm"]       = g_zoneState[i].alarm;
    o["status"]      = g_zoneState[i].status;
  }
  sendJson(200, doc);
}

void hZoneAdd() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  if (g_cfg.zoneCount >= MAX_ZONES) { sendError(409, "zone limit reached"); return; }

  ZoneConfig z{};
  z.enabled = true;
  zoneFromJson(doc.as<JsonObject>(), z);
  if (z.name[0] == '\0') snprintf(z.name, sizeof(z.name), "Zone %u", g_cfg.zoneCount + 1);

  int8_t idx = zoneAdd(z);
  if (idx < 0) { sendError(500, "could not add zone"); return; }

  JsonDocument out;
  out["ok"] = true;
  out["index"] = idx;
  sendJson(200, out);
  Serial.printf("[zones] added #%d addr=%u relayMask=0x%02X setpoint=%.1f\n",
                idx, z.address, z.relayMask, z.setpoint);
}

void hZoneUpdate() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  long idx = doc["index"] | -1;
  if (idx < 0 || idx >= g_cfg.zoneCount) { sendError(404, "zone not found"); return; }

  ZoneConfig z = g_cfg.zones[idx];
  zoneFromJson(doc.as<JsonObject>(), z);
  zoneUpdate((uint8_t)idx, z);
  sendOk();
}

void hZoneDelete() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  long idx = doc["index"] | -1;
  if (idx < 0 || idx >= g_cfg.zoneCount) { sendError(404, "zone not found"); return; }
  if (!zoneRemove((uint8_t)idx)) { sendError(500, "delete failed"); return; }
  sendOk();
}

void hZoneSetAddress() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  long idx = doc["index"] | -1;
  long newAddr = doc["address"] | 0;
  if (idx < 0 || idx >= g_cfg.zoneCount) { sendError(404, "zone not found"); return; }
  if (newAddr < 1 || newAddr > 247)      { sendError(400, "address must be 1..247"); return; }

  uint8_t oldAddr = g_cfg.zones[idx].address;
  if (oldAddr == (uint8_t)newAddr) { sendOk(); return; }

  // Manual 5.6: function 0x06, register 0x0100 holds the sensor address.
  bool ok = modbus::writeRegister(oldAddr, 0x0100, (uint16_t)newAddr, g_cfg.modbusTimeoutMs);
  JsonDocument out;
  out["ok"] = ok;
  out["written"] = ok;
  out["note"] = ok ? "power-cycle the sensor to apply" : "sensor did not acknowledge";
  if (ok) {
    ZoneConfig z = g_cfg.zones[idx];
    z.address = (uint8_t)newAddr;
    zoneUpdate((uint8_t)idx, z);
  }
  sendJson(ok ? 200 : 502, out);
}

void hRelays() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  long idx = doc["index"] | 0;
  if (idx < 1 || idx > RELAY_COUNT) { sendError(400, "index must be 1..6"); return; }
  uint8_t i = (uint8_t)(idx - 1);

  if (doc.containsKey("mode")) {
    const char *m = doc["mode"] | "auto";
    if (!strcmp(m, "on"))       relay::setManual(i, RELAY_ON);
    else if (!strcmp(m, "off")) relay::setManual(i, RELAY_OFF);
    else                        relay::setManual(i, RELAY_AUTO);
  } else if (doc.containsKey("auto")) {
    relay::setManual(i, RELAY_AUTO);
    relay::setAuto(i, doc["auto"] | false);
  } else if (doc.containsKey("activeHigh")) {
    bool ah = doc["activeHigh"] | true;
    if (ah) g_cfg.relayActiveHighMask |=  (1u << i);
    else    g_cfg.relayActiveHighMask &= ~(1u << i);
    settingsSave();
    relay::applyConfig();
  } else {
    sendError(400, "nothing to do");
    return;
  }

  JsonDocument out;
  out["ok"] = true;
  out["index"] = idx;
  out["manual"] = relay::manualText(relay::states[i].manual);
  out["active"] = relay::states[i].active;
  sendJson(200, out);
}

void hTimeSync() {
  if (!wifi::staConnected()) {
    JsonDocument out;
    out["ok"] = false;
    out["error"] = "not connected to a network";
    sendJson(409, out);
    return;
  }
  bool ok = timeclk::syncNow(true);
  JsonDocument out;
  out["ok"] = ok;
  out["epoch"] = timeclk::epochUtc;
  char iso[40]; localIso(iso, sizeof(iso));
  out["iso"] = iso;
  out["writtenToRtc"] = ok && g_cfg.autoSyncRtc;
  sendJson(ok ? 200 : 502, out);
}

void hTimeSet() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  long e = doc["epoch"] | 0;
  if (e <= 1600000000L) { sendError(400, "epoch out of range"); return; }
  timeclk::setEpoch((uint32_t)e);

  JsonDocument out;
  out["ok"] = true;
  out["epoch"] = timeclk::epochUtc;
  char iso[40]; localIso(iso, sizeof(iso));
  out["iso"] = iso;
  sendJson(200, out);
}

void hBuzzerTest() {
  JsonDocument doc;
  deserializeJson(doc, g_server.arg("plain"));
  uint8_t reps = (uint8_t)(doc["repeats"] | g_cfg.buzzerRepeats);
  buzzer::beepPattern(reps, g_cfg.buzzerBeepMs, g_cfg.buzzerGapMs);
  sendOk();
}

void hRefresh() {
  control::forcePollAll();
  sendOk();
}

void hReboot() {
  sendOk();
  webapi::requestReboot();
}

void hFactoryReset() {
  sendOk();
  webapi::requestFactoryReset();
}

// ===========================================================================
//  OTA firmware update
// ===========================================================================
//
//  The image arrives as multipart/form-data and is streamed straight into the
//  flash writer. Nothing is buffered: the upload callback is invoked once per
//  received chunk, so a 1.1 MB firmware costs a few KB of RAM instead of 1.1 MB.
//
//    POST /api/ota        multipart, field "firmware" = the .ino.bin image
//    GET  /api/ota/info   slot sizes and the running partition, for the UI
//
//  A successful write marks the new image bootable and reboots; the bootloader
//  rolls back automatically if the new image fails to come up, because the
//  otadata sector still points at the previous slot until then.

static String   s_otaError;
static uint32_t s_otaBytes = 0;
static uint32_t s_otaTotal = 0;
static bool     s_otaOk    = false;
static bool     s_otaRun   = false;

static String updaterErrorText() {
  StreamString s;
  Update.printError(s);
  return String(s.c_str());
}

// ===========================================================================
//  LED panels
// ===========================================================================

static const char *contentLabel(uint8_t c) {
  switch (c) {
    case DISPLAY_TEMPERATURE: return "temperature";
    case DISPLAY_HUMIDITY:    return "humidity";
    case DISPLAY_SETPOINT:    return "setpoint";
    case DISPLAY_RELAY_COUNT: return "relay count";
    default:                  return "none";
  }
}

static uint8_t contentFromName(const char *n) {
  if (!n) return DISPLAY_NONE;
  if (!strcmp(n, "temperature")) return DISPLAY_TEMPERATURE;
  if (!strcmp(n, "humidity"))    return DISPLAY_HUMIDITY;
  if (!strcmp(n, "setpoint"))    return DISPLAY_SETPOINT;
  if (!strcmp(n, "relays"))      return DISPLAY_RELAY_COUNT;
  return DISPLAY_NONE;
}

// What each panel is currently being told to show. Rendering happens here so
// the dashboard can preview the exact string that goes out on the wire,
// including the '.' character that lights a decimal-point LED.
static void displayToJson(JsonObject o, uint8_t i) {
  DisplayConfig &d = g_cfg.displays[i];
  o["index"]   = i;
  o["enabled"] = d.enabled;
  o["address"] = d.address;
  o["content"] = d.content;
  o["contentLabel"] = contentLabel(d.content);

  uint8_t configured = i < MAX_DISPLAYS ? g_displayZones[i] : DISPLAY_ZONE_AUTO;
  o["configuredZone"] = configured == DISPLAY_ZONE_AUTO ? -1 : (int)configured;
  o["zoneAutomatic"] = configured == DISPLAY_ZONE_AUTO;

  uint8_t zone = display::sourceZone(d.content, i);
  display::DisplayValue v = display::renderFor(d.content, zone);
  o["zone"] = zone;

  char text[DISPLAY_TEXT_MAX];
  display::formatAscii(v, text, sizeof(text));

  o["text"]  = text;
  o["raw"]   = v.raw;
  o["dp"]    = v.dp;
  o["valid"] = v.valid;

  // Exact bytes that will be written to register 0x70 (space-padded).
  uint8_t payload[DISPLAY_TEXT_MAX];
  uint8_t bytes = display::formatAsciiPadded(v, payload, sizeof(payload));
  char hex[DISPLAY_TEXT_MAX * 2 + 1];
  for (uint8_t k = 0; k < bytes; k++) sprintf(hex + k * 2, "%02X", payload[k]);
  hex[bytes * 2] = '\0';
  o["payload"] = hex;
}

void hDisplays() {
  JsonDocument out;
  out["ok"]           = true;
  out["enabled"]      = display::enabled();
  out["count"]        = g_cfg.displayCount;
  out["zoneCount"]    = g_cfg.zoneCount;
  out["setpointZone"] = g_cfg.setpointZone;
  out["refreshSec"]   = g_cfg.displayRefreshSec;
  JsonArray zoneList = out["zones"].to<JsonArray>();
  for (uint8_t z = 0; z < g_cfg.zoneCount; z++) {
    JsonObject zo = zoneList.add<JsonObject>();
    zo["index"] = z;
    zo["name"] = g_cfg.zones[z].name;
    zo["enabled"] = g_cfg.zones[z].enabled;
    zo["address"] = g_cfg.zones[z].address;
  }
  out["conflict"]     = displayAddressConflict();
  out["writes"]       = display::writeCount();
  out["fails"]        = display::failCount();
  out["lastError"]    = display::lastError();

  JsonArray arr = out["displays"].to<JsonArray>();
  for (uint8_t i = 0; i < g_cfg.displayCount; i++) {
    displayToJson(arr.add<JsonObject>(), i);
  }
  sendJson(200, out);
}

void hDisplaysPost() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  // Validate every requested zone before changing any in-memory settings. A
  // bad item must not leave a half-applied panel update behind.
  if (doc.containsKey("displays")) {
    JsonArrayConst a = doc["displays"];
    for (JsonObjectConst o : a) {
      if (!o.containsKey("configuredZone")) continue;
      long z = o["configuredZone"] | -1;
      if (z < -1 || z >= g_cfg.zoneCount) {
        sendError(400, "configuredZone must be -1 (Automatic) or an existing zone index");
        return;
      }
    }
  }

  if (doc.containsKey("count")) {
    long c = doc["count"] | g_cfg.displayCount;
    g_cfg.displayCount = (uint8_t)constrain(c, 0, MAX_DISPLAYS);
  }
  if (doc.containsKey("setpointZone")) {
    long z = doc["setpointZone"] | g_cfg.setpointZone;
    g_cfg.setpointZone = (uint8_t)constrain(z, 0, MAX_ZONES - 1);
  }
  if (doc.containsKey("refreshSec")) {
    long r = doc["refreshSec"] | g_cfg.displayRefreshSec;
    g_cfg.displayRefreshSec = (uint16_t)constrain(r, 1, 600);
  }
  if (doc.containsKey("displays")) {
    JsonArrayConst a = doc["displays"];
    for (JsonObjectConst o : a) {
      long i = o["index"] | -1;
      if (i < 0 || i >= MAX_DISPLAYS) continue;
      DisplayConfig &d = g_cfg.displays[i];
      if (o.containsKey("enabled")) d.enabled = o["enabled"] | false;
      if (o.containsKey("address")) {
        long ad = o["address"] | 0;
        d.address = (uint8_t)constrain(ad, 1, 247);
      }
      if (o.containsKey("content")) {
        const char *nm = o["content"] | "";
        d.content = nm[0] ? contentFromName(nm) : (uint8_t)(o["content"] | 0);
      }
      if (o.containsKey("configuredZone")) {
        long z = o["configuredZone"] | -1;
        g_displayZones[i] = z < 0 ? DISPLAY_ZONE_AUTO : (uint8_t)z;
      }
    }
  }

  settingsSanitize();
  settingsSave();
  display::applyConfig();

  bool saved = settingsLastSaveOk();
  JsonDocument out;
  out["ok"]       = saved;
  out["saved"]    = saved;
  out["persisted"] = saved;
  if (!saved) out["error"] = settingsLastSaveError();
  int8_t clash    = displayAddressConflict();
  out["conflict"] = clash;
  if (clash >= 0) {
    out["warning"] = "a panel shares an address with a sensor or another panel";
  }
  sendJson(saved ? 200 : 500, out);
}

// Prove that a panel answers at `address` by reading its read-only
// model / hardware / software registers (0x0006..0x0008).
void hDisplayProbe() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  long a = doc["address"] | -1;
  if (a < 1 || a > 254) { sendError(400, "address must be 1..254"); return; }

  uint16_t model = 0, hw = 0, sw = 0;
  bool ok = display::probe((uint8_t)a, model, hw, sw);

  JsonDocument out;
  out["ok"] = ok;
  out["address"] = (uint8_t)a;
  if (ok) {
    out["model"] = model;
    out["hardware"] = hw;
    out["software"] = sw;
  } else {
    out["error"] = display::lastError();
  }
  sendJson(ok ? 200 : 404, out);
}

// Re-address the panel currently answering at `from` to `to`.
// Function 0x06 to register 0x0002; the panel stores it permanently.
// Every panel sitting on the bus at `from` changes address at once, so this
// only works with a single panel powered at that address.
void hDisplaySetAddress() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  long from = doc["from"] | -1;
  long to   = doc["to"]   | -1;
  if (from < 1 || from > 254 || to < 1 || to > 254) {
    sendError(400, "from and to must be 1..254"); return;
  }

  bool ok = display::setAddress((uint8_t)from, (uint8_t)to);
  JsonDocument out;
  out["ok"] = ok;
  out["from"] = (uint8_t)from;
  out["to"] = (uint8_t)to;
  if (!ok) out["error"] = display::lastError();
  sendJson(ok ? 200 : 500, out);
}

void hDisplayTest() {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, g_server.arg("plain"));
  if (err) { sendError(400, "invalid JSON body"); return; }

  long i = doc["index"] | -1;
  const char *pattern = doc["pattern"] | "8888";
  if (i < 0 || i >= MAX_DISPLAYS) { sendError(400, "bad panel index"); return; }

  JsonDocument out;
  out["ok"] = display::testPanel((uint8_t)i, pattern);
  if (!out["ok"]) out["error"] = display::lastError();
  sendJson(out["ok"] ? 200 : 500, out);
}

void hOtaUpload() {
  HTTPUpload &up = g_server.upload();

  if (up.status == UPLOAD_FILE_START) {
    s_otaError = "";
    s_otaBytes = 0;
    s_otaTotal = 0;
    s_otaOk    = false;
    s_otaRun   = true;

    // The upload callback runs before the request handler, so authentication
    // has to be checked here - not in hOtaPost().
    if (!webapi::authorized()) { s_otaError = "authentication required"; return; }

    // IMPORTANT: up.totalSize is 0 here. The core only accumulates it as chunks
    // arrive (Parsing.cpp resets it at START and adds the last chunk before
    // END), so the file size is known solely at UPLOAD_FILE_END. Use the
    // request's Content-Length for the early sanity check instead.
    long declared = g_server.header("Content-Length").toInt();
    size_t freeSlot = ESP.getFreeSketchSpace();
    // +4 KB of slack for the multipart preamble and boundary lines.
    if (declared > 0 && (size_t)declared > freeSlot + 4096) {
      s_otaError = "request is " + String(declared) + " B but the free OTA slot is only " +
                   String((unsigned)freeSlot) + " B";
      return;
    }

    // Unknown size: the writer falls back to the whole OTA partition, and
    // Update.end(true) accepts whatever was actually written.
    if (!Update.begin(UPDATE_SIZE_UNKNOWN, U_FLASH)) {
      s_otaError = "cannot start the flash writer: " + updaterErrorText();
      return;
    }
    g_server.client().setNoDelay(true);
    Serial.printf("[ota] receiving %s (%s)\n", up.filename.c_str(), up.type.c_str());
    return;
  }

  // Any earlier failure leaves the writer untouched for the rest of the stream.
  if (!s_otaRun || s_otaError.length()) return;

  if (up.status == UPLOAD_FILE_WRITE) {
    if (Update.write(up.buf, up.currentSize) != up.currentSize) {
      s_otaError = "flash write failed: " + updaterErrorText();
      Update.abort();
      return;
    }
    s_otaBytes += up.currentSize;
  } else if (up.status == UPLOAD_FILE_END) {
    s_otaTotal = up.totalSize;              // only valid from here on
    if (Update.end(true)) {
      s_otaOk = true;
      Serial.printf("[ota] wrote %u bytes - rebooting into the new image\n", (unsigned)s_otaBytes);
    } else {
      s_otaError = "verification failed: " + updaterErrorText();
    }
  } else if (up.status == UPLOAD_FILE_ABORTED) {
    Update.abort();
    s_otaError = "upload aborted";
  }
}

void hOtaPost() {
  JsonDocument out;

  if (!s_otaRun) {
    out["ok"] = false;
    out["error"] = "no upload in progress";
    sendJson(400, out);
    return;
  }
  if (s_otaError.length()) {
    out["ok"]    = false;
    out["error"] = s_otaError;
    out["bytes"] = s_otaBytes;
    sendJson(400, out);
    return;
  }
  if (!s_otaOk) {
    out["ok"]    = false;
    out["error"] = "update did not complete";
    sendJson(500, out);
    return;
  }

  out["ok"]        = true;
  out["bytes"]     = s_otaBytes;
  out["version"]   = FW_VERSION;
  out["rebooting"] = true;
  sendJson(200, out);

  // Give the response and restart cue time to reach the user, then swap in
  // the new image.
  s_otaRun = false;
  armReboot(1500);
}

void hOtaInfo() {
  JsonDocument out;
  const esp_partition_t *running = esp_ota_get_running_partition();
  const esp_partition_t *next    = esp_ota_get_next_update_partition(running);

  out["ok"] = true;
  JsonObject dev = out["device"].to<JsonObject>();
  dev["version"]       = FW_VERSION;
  dev["freeSketchSpace"]= ESP.getFreeSketchSpace();
  dev["sketchSize"]    = ESP.getSketchSize();

  if (running) {
    JsonObject r = out["running"].to<JsonObject>();
    r["label"] = running->label;
    r["offset"]= (uint32_t)running->address;
    r["size"]  = running->size;
  }
  if (next) {
    JsonObject n = out["next"].to<JsonObject>();
    n["label"] = next->label;
    n["offset"]= (uint32_t)next->address;
    n["size"]  = next->size;
  }
  out["otaSupported"] = (next != nullptr);
  sendJson(200, out);
}

void hDiagnostics() {
  JsonDocument doc;
  doc["ok"] = true;
  doc["modbusLastFrame"] = modbus::lastFrameText();
  doc["rtcStatus"] = rtc::statusText();
  doc["rtcPresent"] = rtc::present;
  doc["rtcLostPower"] = rtc::lostPower();
  doc["rtcTemp"] = rtc::present ? rtc::temperatureC() : NAN;
  doc["timeSource"] = timeclk::sourceText();
  doc["ntpOk"] = timeclk::ntpOk;
  doc["wifiStatus"] = wifi::info.status;
  doc["wifiStaConnected"] = wifi::info.staConnected;
  doc["wifiApActive"] = wifi::info.apActive;
  doc["wifiFailures"] = wifi::info.staFailures;
  doc["wifiSuccesses"] = wifi::info.staSuccesses;
  doc["freeHeap"] = ESP.getFreeHeap();
  doc["uptimeSec"] = millis() / 1000;

  JsonArray z = doc["zones"].to<JsonArray>();
  for (uint8_t i = 0; i < g_cfg.zoneCount; i++) {
    JsonObject o = z.add<JsonObject>();
    o["index"] = i;
    o["address"] = g_cfg.zones[i].address;
    o["name"] = g_cfg.zones[i].name;
    o["enabled"] = g_cfg.zones[i].enabled;
    o["status"] = g_zoneState[i].status;
    o["readsOk"] = g_zoneState[i].readsOk;
    o["readsFail"] = g_zoneState[i].readsFail;
    o["lastOkAgeSec"] = g_zoneState[i].lastOkMs ? (millis() - g_zoneState[i].lastOkMs) / 1000 : 0;
  }
  sendJson(200, doc);
}

// ---- static assets --------------------------------------------------------

static const char *kBase64 =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

static inline int8_t b64Value(char c) {
  const char *p = strchr(kBase64, c);
  return p ? (int8_t)(p - kBase64) : -1;
}

// Decode base64 straight out of flash and stream it to the client in fixed
// frames. Peak RAM is one frame no matter how big the asset is - the whole
// bundle is never materialised in memory.
static void streamBase64(const char *b64, uint32_t len) {
  char out[768];
  uint32_t o = 0;
  uint32_t acc = 0;
  int bits = 0;

  for (uint32_t i = 0; i < len; i++) {
    char c = b64[i];
    if (c == '=') break;              // padding - nothing left to decode
    int8_t v = b64Value(c);
    if (v < 0) continue;              // tolerate stray whitespace
    acc = (acc << 6) | (uint32_t)v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (char)((acc >> bits) & 0xFF);
      if (o == sizeof(out)) {
        g_server.sendContent(out, o);
        o = 0;
      }
    }
  }
  if (o) g_server.sendContent(out, o);
}

const WebAsset *findAsset(const String &uri) {
  size_t n = webAssetCount();
  const WebAsset *list = webAssets();
  String want = uri;
  if (want == "/" || want.length() == 0) want = "/index.html";

  for (size_t i = 0; i < n; i++) {
    if (want == list[i].path) return &list[i];
  }
  // SPA fallback: unknown non-API paths get the shell so client-side routing works
  if (!want.startsWith("/api/")) {
    for (size_t i = 0; i < n; i++) {
      if (!strcmp(list[i].path, "/index.html")) return &list[i];
    }
  }
  return nullptr;
}

// Bundle filenames are stable (app.js / app.css), so `immutable` would pin a
// stale build in the browser cache after a reflash. One hour plus must-revalidate
// keeps repeat visits off the network while still letting a new firmware land.
static const char *kCachePolicy = "public, max-age=3600, must-revalidate";

void hStatic() {
  const WebAsset *a = findAsset(g_server.uri());
  if (!a) {
    sendError(404, "not found");
    return;
  }

  char etag[16];
  snprintf(etag, sizeof(etag), "\"%08x\"", (unsigned)a->etag);

  // Conditional request: the bundle is unchanged, so answer with headers only.
  // This is the single biggest saving on a Wi-Fi link - a repeat visit costs
  // ~200 bytes instead of the whole gzip payload.
  String inm = g_server.header("If-None-Match");
  if (inm.length() && (inm == etag || inm == "*")) {
    g_server.sendHeader("ETag", etag);
    g_server.sendHeader("Cache-Control", kCachePolicy);
    g_server.send(304);
    return;
  }

  g_server.sendHeader("ETag", etag);
  g_server.sendHeader("Cache-Control", kCachePolicy);
  g_server.sendHeader("X-Content-Type-Options", "nosniff");
  if (a->gz) g_server.sendHeader("Content-Encoding", "gzip");

  // Declare the *decoded* length up front so WebServer emits a plain
  // Content-Length instead of switching to chunked transfer, then stream.
  g_server.setContentLength(a->rawLen);
  g_server.send(200, a->type);
  streamBase64(a->b64, a->b64Len);
}

void hNotFound() {
  if (g_server.uri().startsWith("/api/")) { sendError(404, "unknown endpoint"); return; }
  hStatic();
}

// ===========================================================================
//  Deferred actions (radio restart / reboot must not run inside a handler)
// ===========================================================================

void scheduleWifiApply() {
  s_wifiApplyPending = true;
  s_wifiApplyAtMs = millis() + 600;
}

}  // namespace

// ===========================================================================
//  Public entry points
// ===========================================================================

bool webapi::authorized() {
  String a = g_server.header("Authorization");
  if (a.startsWith("Bearer ")) return sessionValid(a.substring(7).c_str());
  if (g_server.hasArg("token")) return sessionValid(g_server.arg("token").c_str());
  return false;
}

void webapi::invalidateAllSessions() { sessionsInit(); }

void webapi::requestReboot() {
  armReboot(1000);
}

void webapi::requestFactoryReset() {
  armFactoryReset(1000);
}

// guard wrapper: every /api route except login/session needs a valid token
static bool requireAuth() {
  if (webapi::authorized()) return true;
  sendError(401, "authentication required");
  return false;
}

void webapi::begin() {
  sessionsInit();

  g_server.on("/",                          HTTP_GET,  hStatic);
  g_server.on("/index.html",                HTTP_GET,  hStatic);
  g_server.on("/api/login",                 HTTP_POST, hLogin);
  g_server.on("/api/logout",                HTTP_POST, hLogout);
  g_server.on("/api/session",               HTTP_GET,  hSession);
  g_server.on("/api/status",                HTTP_GET,  [] { if (requireAuth()) hStatus(); });
  g_server.on("/api/settings",              HTTP_GET,  [] { if (requireAuth()) hSettings(); });
  g_server.on("/api/settings",              HTTP_POST, [] { if (requireAuth()) hSettingsPost(); });
  g_server.on("/api/zones",                 HTTP_GET,  [] { if (requireAuth()) hZones(); });
  g_server.on("/api/zones/add",             HTTP_POST, [] { if (requireAuth()) hZoneAdd(); });
  g_server.on("/api/zones/update",          HTTP_POST, [] { if (requireAuth()) hZoneUpdate(); });
  g_server.on("/api/zones/delete",          HTTP_POST, [] { if (requireAuth()) hZoneDelete(); });
  g_server.on("/api/zones/address",         HTTP_POST, [] { if (requireAuth()) hZoneSetAddress(); });
  g_server.on("/api/relays",                HTTP_POST, [] { if (requireAuth()) hRelays(); });
  g_server.on("/api/time/sync",             HTTP_POST, [] { if (requireAuth()) hTimeSync(); });
  g_server.on("/api/time/set",              HTTP_POST, [] { if (requireAuth()) hTimeSet(); });
  g_server.on("/api/buzzer/test",           HTTP_POST, [] { if (requireAuth()) hBuzzerTest(); });
  g_server.on("/api/refresh",               HTTP_POST, [] { if (requireAuth()) hRefresh(); });
  g_server.on("/api/reboot",                HTTP_POST, [] { if (requireAuth()) hReboot(); });
  g_server.on("/api/factory-reset",         HTTP_POST, [] { if (requireAuth()) hFactoryReset(); });
  g_server.on("/api/displays",              HTTP_GET,  [] { if (requireAuth()) hDisplays(); });
  g_server.on("/api/displays",              HTTP_POST, [] { if (requireAuth()) hDisplaysPost(); });
  g_server.on("/api/displays/test",         HTTP_POST, [] { if (requireAuth()) hDisplayTest(); });
  g_server.on("/api/displays/probe",        HTTP_POST, [] { if (requireAuth()) hDisplayProbe(); });
  g_server.on("/api/displays/address",      HTTP_POST, [] { if (requireAuth()) hDisplaySetAddress(); });
  g_server.on("/api/ota",                   HTTP_POST, [] { if (requireAuth()) hOtaPost(); }, hOtaUpload);
  g_server.on("/api/ota/info",              HTTP_GET,  [] { if (requireAuth()) hOtaInfo(); });
  g_server.on("/api/diagnostics",           HTTP_GET,  [] { if (requireAuth()) hDiagnostics(); });
  g_server.onNotFound(hNotFound);

  g_server.begin();

  // captive-portal DNS: every name resolves to the AP address
  g_dns.setErrorReplyCode(DNSReplyCode::NoError);
  g_dns.start(DNS_PORT, "*", IPAddress(192, 168, 4, 1));

  Serial.printf("[web] HTTP on :%u, %u embedded asset(s)\n", HTTP_PORT, (unsigned)webAssetCount());
}

void webapi::loop() {
  g_server.handleClient();
  g_dns.processNextRequest();

  if (s_rebootPending && (int32_t)(millis() - s_rebootAtMs) >= 0) {
    Serial.println(F("[sys] rebooting on request"));
    delay(50);
    ESP.restart();
  }
  if (s_factoryPending && (int32_t)(millis() - s_factoryAtMs) >= 0) {
    Serial.println(F("[sys] factory reset on request"));
    settingsFactoryReset();
    delay(50);
    ESP.restart();
  }
  if (s_wifiApplyPending && (int32_t)(millis() - s_wifiApplyAtMs) >= 0) {
    s_wifiApplyPending = false;
    wifi::applyConfig();
  }
}
