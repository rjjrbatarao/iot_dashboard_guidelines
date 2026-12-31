#include "control_engine.h"
#include "app_config.h"
#include "app_settings.h"
#include "modbus_sensor.h"
#include "relay_driver.h"
#include "buzzer.h"
#include "time_service.h"
#include "wifi_manager.h"
#include "rtc_clock.h"

ZoneState   g_zoneState[MAX_ZONES];
SystemState g_sys;

namespace control {

static uint8_t  s_pollCursor = 0;
static bool     s_demand[RELAY_COUNT];

// ---------------------------------------------------------------------------

float controlValue(const ZoneState &z) {
  return (g_cfg.controlMode == CONTROL_TEMPERATURE) ? z.temperature : z.humidity;
}
float controlValueOf(uint8_t i) { return (i < MAX_ZONES) ? controlValue(g_zoneState[i]) : NAN; }

const char *controlUnit()  { return g_cfg.controlMode == CONTROL_TEMPERATURE ? "\xC2\xB0""C" : "%RH"; }
const char *controlLabel() { return g_cfg.controlMode == CONTROL_TEMPERATURE ? "Heat / Temperature" : "Humidity"; }

bool zoneAlarmActive(uint8_t i) { return (i < MAX_ZONES) ? g_zoneState[i].alarm : false; }

bool relayDemanded(uint8_t relayIndex) {
  return (relayIndex < RELAY_COUNT) ? s_demand[relayIndex] : false;
}

uint8_t alarmZoneCount() {
  uint8_t n = 0;
  for (uint8_t i = 0; i < g_cfg.zoneCount; i++) if (g_zoneState[i].alarm) n++;
  return n;
}

// ---------------------------------------------------------------------------

static void pollZone(uint8_t i) {
  ZoneConfig &c = g_cfg.zones[i];
  ZoneState  &s = g_zoneState[i];
  s.lastAttemptMs = millis();

  if (!c.enabled) { s.status = SENSOR_NOT_CONFIGURED; return; }

  modbus::ReadResult r = modbus::readEnv(c.address, g_cfg.modbusTimeoutMs, g_cfg.modbusRetries);
  s.status = r.status;

  if (r.ok) {
    s.temperature = r.temperature;
    s.humidity    = r.humidity;
    s.valid       = true;
    s.lastOkMs    = millis();
    s.readsOk++;
  } else {
    s.readsFail++;
    // Hold the last good value briefly so the dashboard does not flicker, then
    // mark it stale so the engine refuses to act on it.
    if (millis() - s.lastOkMs > (uint32_t)g_cfg.modbusPollMs * 4UL) s.valid = false;
  }
}

void forcePollAll() {
  for (uint8_t i = 0; i < g_cfg.zoneCount; i++) pollZone(i);
  s_pollCursor = 0;
}

// ---------------------------------------------------------------------------

static void evaluateZone(uint8_t i, uint32_t now) {
  ZoneConfig &c = g_cfg.zones[i];
  ZoneState  &s = g_zoneState[i];

  if (!c.enabled || !s.valid) {
    s.alarm = false;
    s.fanOn = false;
    return;
  }

  float v    = controlValue(s);
  float hyst = c.hysteresis;
  bool  prev = s.alarm;

  if (hyst > 0.001f) {
    if (v >= c.setpoint + hyst)      s.alarm = true;
    else if (v <= c.setpoint - hyst) s.alarm = false;
  } else {
    if (v > c.setpoint) s.alarm = true;
    else                s.alarm = false;
  }

  if (s.alarm && !prev) {
    // Rising edge -> chirp the buzzer once per breach.
    buzzer::alarm();
  }
  if (!s.alarm && prev) {
    s.fanOn = false;
    s.fanUntilMs = 0;
  }

  // ---- fan relay timing ---------------------------------------------------
  // A zone with no relay assigned still reports readings but drives nothing.
  bool allowed = s.alarm && timeclk::inScheduleWindow() && c.relayMask != 0;

  if (!allowed) {
    s.fanOn = false;
    s.fanUntilMs = 0;
    if (s.alarm) s.fanRearmMs = 0;      // re-arm immediately once back in window
    return;
  }

  if (!s.fanOn) {
    if (s.fanRearmMs != 0 && (int32_t)(now - s.fanRearmMs) < 0) return;   // still resting
    s.fanOn      = true;
    s.fanUntilMs = now + (uint32_t)g_cfg.relayRunSec * 1000UL;
  } else {
    if (s.fanUntilMs != 0 && (int32_t)(now - s.fanUntilMs) >= 0) {
      s.fanOn      = false;
      s.fanUntilMs = 0;
      s.fanRearmMs = now + (uint32_t)g_cfg.relayRearmSec * 1000UL;
    }
  }
}

// ---------------------------------------------------------------------------

void begin() {
  memset(g_zoneState, 0, sizeof(g_zoneState));
  memset(&g_sys, 0, sizeof(g_sys));
  memset(s_demand, 0, sizeof(s_demand));
  s_pollCursor = 0;
  for (uint8_t i = 0; i < RELAY_COUNT; i++) relay::setAuto(i, false);
}

void loop() {
  uint32_t now = millis();

  // 1. Round-robin one Modbus read per pass so a dead sensor cannot stall the
  //    HTTP server for more than a single timeout window.
  if (g_cfg.zoneCount > 0) {
    uint8_t i = s_pollCursor;
    if (i >= g_cfg.zoneCount) { s_pollCursor = 0; i = 0; }
    if (now - g_zoneState[i].lastAttemptMs >= g_cfg.modbusPollMs) {
      pollZone(i);
      s_pollCursor = (i + 1) % g_cfg.zoneCount;
    }
  }

  // 2. Alarm evaluation + fan run/rest timers.
  memset(s_demand, 0, sizeof(s_demand));
  for (uint8_t i = 0; i < g_cfg.zoneCount; i++) {
    evaluateZone(i, now);
    if (g_zoneState[i].fanOn) {
      // One zone may drive several fans; a relay shared by two zones is OR-ed,
      // so either zone alone is enough to keep it running.
      uint8_t mask = g_cfg.zones[i].relayMask;
      for (uint8_t r = 0; r < RELAY_COUNT; r++) {
        if (mask & (1u << r)) s_demand[r] = true;
      }
    }
  }

  // 3. Push the resolved demand into the relay driver.
  for (uint8_t r = 0; r < RELAY_COUNT; r++) relay::setAuto(r, s_demand[r]);

  // 4. Mirror the subsystem state into g_sys so it is a usable snapshot rather
  //    than dead weight (the web layer reads the modules directly).
  g_sys.staConnected = wifi::info.staConnected;
  g_sys.apActive     = wifi::info.apActive;
  g_sys.rtcPresent   = rtc::present;
  g_sys.timeSynced   = timeclk::synced;
  g_sys.ntpOk        = timeclk::ntpOk;
  g_sys.epoch        = timeclk::epochUtc;
  g_sys.rssi         = wifi::rssi();
  g_sys.uptimeSec    = now / 1000;
  g_sys.freeHeap     = ESP.getFreeHeap();
  g_sys.freePsram    = ESP.getFreePsram();
  g_sys.lastControlMs = now;
}

}  // namespace control
