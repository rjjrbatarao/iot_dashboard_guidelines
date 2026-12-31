#include "wifi_manager.h"
#include "app_config.h"
#include "app_settings.h"
#include <ESPmDNS.h>

namespace wifi {

Info info;

static bool     s_apStarted   = false;
static bool     s_staWasUp    = false;
static bool     s_ntpPending  = false;
static uint32_t s_nextRetryMs = 0;
static uint32_t s_attemptStart= 0;
static bool     s_bootAttempt = true;

static const IPAddress AP_IP(192, 168, 4, 1);
static const IPAddress AP_GW(192, 168, 4, 1);
static const IPAddress AP_MASK(255, 255, 255, 0);

// Calling WiFi.mode() again while the soft-AP is live can tear the AP down, so
// every transition goes through here and is a no-op when nothing changed.
static wifi_mode_t s_curMode = WIFI_MODE_NULL;

static void ensureMode(wifi_mode_t m) {
  if (s_curMode == m) return;
  WiFi.mode(m);
  s_curMode = m;
}

uint32_t retryIntervalMs() { return (uint32_t)g_cfg.staRetryMin * 60000UL; }

static void setStatus(const char *s) {
  strncpy(info.status, s, sizeof(info.status) - 1);
  info.status[sizeof(info.status) - 1] = '\0';
}

static void startAp() {
  if (s_apStarted) return;
  const char *pass = g_cfg.apPass[0] ? g_cfg.apPass : nullptr;
  WiFi.softAPConfig(AP_IP, AP_GW, AP_MASK);
  bool ok = WiFi.softAP(g_cfg.apSsid, pass, 1, 0);   // ch 1, no max-connection limit
  s_apStarted = ok;
  info.apActive = ok;
  strncpy(info.apSsid, g_cfg.apSsid, sizeof(info.apSsid) - 1);
  strncpy(info.apIp, "192.168.4.1", sizeof(info.apIp) - 1);
  Serial.printf("[wifi] AP %s \"%s\" %s\n", ok ? "up" : "FAILED", g_cfg.apSsid,
                pass ? "(WPA2)" : "(open)");
  if (ok) {
    MDNS.end();
    if (MDNS.begin("greenhouse-fan")) {
      MDNS.addService("http", "tcp", HTTP_PORT);
    }
  }
}

static void stopAp() {
  if (!s_apStarted) return;
  WiFi.softAPdisconnect(true);
  s_apStarted = false;
  info.apActive = false;
  Serial.println(F("[wifi] AP stopped"));
}

static void startSta() {
  if (g_cfg.staSsid[0] == '\0') {
    setStatus("no SSID configured");
    return;
  }
  WiFi.disconnect(false, true);
  ensureMode(s_apStarted ? WIFI_AP_STA : WIFI_STA);
  WiFi.config(INADDR_NONE, INADDR_NONE, INADDR_NONE);   // DHCP
  WiFi.setAutoReconnect(false);
  WiFi.setHostname("greenhouse-fan");
  WiFi.begin(g_cfg.staSsid, g_cfg.staPass);
  s_attemptStart = millis();
  s_nextRetryMs  = millis() + retryIntervalMs();
  info.staConnecting = true;
  setStatus("connecting...");
  Serial.printf("[wifi] STA connecting to \"%s\" (retry every %u min)\n",
                g_cfg.staSsid, g_cfg.staRetryMin);
}

static void abortStaAttempt() {
  info.staConnecting = false;
  info.staFailures++;
  WiFi.disconnect(true);
  setStatus("STA failed - AP fallback");
  Serial.println(F("[wifi] STA attempt timed out"));
}

void begin() {
  memset(&info, 0, sizeof(info));
  info.mode = g_cfg.wifiMode;
  WiFi.persistent(false);
  WiFi.disconnect(true, true);
  s_curMode = WIFI_MODE_NULL;   // forget what we think the mode is, force a clean slate
  ensureMode(WIFI_OFF);
  delay(50);

  switch (g_cfg.wifiMode) {
    case WIFI_AP_ONLY:
      ensureMode(WIFI_AP);
      info.staEnabled = false;
      break;
    case WIFI_STA_ONLY:
      ensureMode(WIFI_STA);
      info.staEnabled = true;
      break;
    default:  // WIFI_STA_FALLBACK_AP
      ensureMode(WIFI_AP_STA);
      info.staEnabled = true;
      break;
  }

  if (g_cfg.wifiMode != WIFI_STA_ONLY) startAp();

  if (info.staEnabled) {
    s_bootAttempt = true;
    s_nextRetryMs = 0;
  } else {
    setStatus("AP only");
  }
  info.lastChangeMs = millis();
}

void applyConfig() {
  s_bootAttempt = true;
  s_nextRetryMs = 0;
  s_staWasUp = false;
  info.staConnecting = false;
  WiFi.disconnect(true, true);
  if (s_apStarted) stopAp();
  s_curMode = WIFI_MODE_NULL;
  delay(50);
  begin();
}

void forceReconnect() {
  s_bootAttempt = true;
  s_nextRetryMs = 0;
  abortStaAttempt();
}

void loop() {
  if (millis() - info.lastChangeMs < 250) return;   // 4 Hz is plenty
  info.lastChangeMs = millis();

  info.staConnected = (WiFi.status() == WL_CONNECTED);
  info.apActive     = s_apStarted;

  if (!info.staEnabled) {
    if (!s_apStarted) startAp();
    if (info.staConnected) { WiFi.disconnect(true); info.staConnected = false; }
    return;
  }

  if (info.staConnected) {
    if (!s_staWasUp) {
      s_staWasUp = true;
      info.staConnecting = false;
      info.staSuccesses++;
      info.ntpPending = true;
      s_ntpPending = true;
      strncpy(info.staIp, WiFi.localIP().toString().c_str(), sizeof(info.staIp) - 1);
      strncpy(info.staSsid, WiFi.SSID().c_str(), sizeof(info.staSsid) - 1);
      info.rssi = WiFi.RSSI();
      setStatus("STA connected");
      Serial.printf("[wifi] STA connected, IP %s, RSSI %ld dBm\n", info.staIp, (long)info.rssi);
      if (MDNS.begin("greenhouse-fan")) MDNS.addService("http", "tcp", HTTP_PORT);
    }
    return;
  }

  // ---- not connected -------------------------------------------------------
  if (s_staWasUp) {
    s_staWasUp = false;
    info.staFailures++;
    setStatus("STA lost - retrying");
    Serial.println(F("[wifi] STA link lost"));
  }

  if (g_cfg.wifiMode == WIFI_STA_FALLBACK_AP && !s_apStarted) startAp();

  if (info.staConnecting) {
    if (millis() - s_attemptStart >= (uint32_t)g_cfg.staTimeoutSec * 1000UL) abortStaAttempt();
    return;
  }

  bool due = s_bootAttempt || ((int32_t)(millis() - s_nextRetryMs) >= 0);
  if (due) {
    s_bootAttempt = false;
    startSta();
  } else {
    uint32_t left = (s_nextRetryMs - millis()) / 1000;
    snprintf(info.status, sizeof(info.status), "retry in %lum %lus", left / 60, left % 60);
  }
}

// ---------------------------------------------------------------------------

bool staConnected()  { return info.staConnected; }
bool apActive()      { return info.apActive; }
const char *staIp()  { return info.staIp; }
const char *apIp()   { return info.apIp; }
int32_t rssi()       { return info.staConnected ? WiFi.RSSI() : 0; }
// Returns the SSID cached in `info` - WiFi.SSID() hands back a temporary
// String, so calling .c_str() on it here would return a dangling pointer.
const char *ssid()   { return info.staSsid[0] ? info.staSsid : g_cfg.apSsid; }
uint8_t channel()    { return WiFi.channel(); }
const char *macAddress() { static char m[18]; strncpy(m, WiFi.macAddress().c_str(), 17); m[17]=0; return m; }

bool consumeNtpRequest() {
  if (!s_ntpPending) return false;
  s_ntpPending = false;
  return true;
}

}  // namespace wifi
