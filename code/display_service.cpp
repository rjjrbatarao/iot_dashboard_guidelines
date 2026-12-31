#include "display_service.h"
#include "app_config.h"
#include "app_settings.h"
#include "modbus_sensor.h"
#include "control_engine.h"
#include "relay_driver.h"

// ===========================================================================
//  REGISTER MAP  (LED-485-034R manual, sections 8 and 9)
// ===========================================================================
//
//  The panel is a Modbus RTU slave. Registers that matter here:
//
//    0x00  signed 16-bit value      written with 0x06; 0x04 sets the point
//    0x02  slave address            1..254, saved permanently   <- DO NOT WRITE
//    0x03  baud code                0x00..0x07, saved permanently <- DO NOT WRITE
//    0x04  decimal-point count      0..3, LOST on power cycle
//    0x70  ASCII string             written with 0x10  <-- used here
//    0x90  sign / point / value     written with 0x10  (alternative)
//
//  This module uses 0x70. One 0x10 transaction carries the whole reading, and
//  the '.' character in the string lights the decimal-point LED of the digit
//  before it - so the point travels with the value instead of living in the
//  volatile 0x04 register that the manual says is lost on power failure.
//
//  Worked examples from the manual:
//    01 10 0070 0003 06 "P2.0  "      -> shows P2.0
//    01 10 0070 0002 04 "----"        -> shows ----
//    01 10 0070 0004 08 "8.8.8.8"     -> all four digits, all four points lit
//
//  The payload is space padded to an even byte count because Modbus registers
//  are 16-bit wide.
//
//  Panels ship at address 0x01, which is the sensor's default, so a fresh panel
//  never answers the configured 0x02/0x03/0x04 and just shows its power-on "0".
//  Re-address them from the front-panel buttons (hold SW2, cycle to Address),
//  one panel at a time, or with POST /api/displays/address while only one panel
//  is powered. Use POST /api/displays/probe to confirm a panel answers before
//  writing to it. Never write 0x03 (baud) blindly: a wrong value takes the
//  panel off the bus until it is reset from its buttons.
// ===========================================================================
#define REG_ASCII        0x0070   // 0x10 target: ASCII display string
#define REG_SIGN_DOT     0x0090   // 0x10 alternative: sign / point / value
#define REG_ADDR         0x0002   // slave address, saved permanently
#define REG_BAUD         0x0003   // baud code, saved permanently
#define REG_MODEL        0x0006   // read-only: product model
#define REG_HW_VER       0x0007   // read-only: hardware version
#define REG_SW_VER       0x0008   // read-only: software version

namespace display {

namespace {

uint32_t s_lastPassMs  = 0;
uint8_t  s_cursor      = 0;      // which panel to write next (round robin)
bool     s_forceAll    = false;
uint32_t s_writes      = 0;
uint32_t s_fails       = 0;
String   s_lastError;

bool zoneUsable(uint8_t zone) {
  return zone < g_cfg.zoneCount && g_cfg.zones[zone].enabled;
}

uint8_t firstEnabledZone() {
  for (uint8_t zone = 0; zone < g_cfg.zoneCount; zone++) {
    if (g_cfg.zones[zone].enabled) return zone;
  }
  return 0;  // renderFor() will mark this invalid when no zone exists
}

}  // namespace

// ---------------------------------------------------------------------------
//  Rendering
// ---------------------------------------------------------------------------

// Four digit positions. A negative sign and a decimal point each consume a
// position, so one decimal place only fits while |v| < 100:
//     "24.5"   4 positions
//     "-5.3"   4 positions (sign + 2 digits + point)
//     "-99.9"  4 positions
//     "100"    3 positions, no point
static DisplayValue renderScaled(float v, bool allowNegative) {
  DisplayValue out{0, 0, false};
  if (!isfinite(v)) return out;

  if (!allowNegative && v < 0) v = 0;

  if (fabsf(v) < 100.0f) {
    long scaled = lroundf(v * 10.0f);
    if (scaled >  9999) scaled =  9999;
    if (scaled < -999)  scaled = -999;
    out.raw = scaled;
    out.dp  = 1;
  } else {
    long scaled = lroundf(v);
    if (scaled >  9999) scaled =  9999;
    if (scaled < -999)  scaled = -999;
    out.raw = scaled;
    out.dp  = 0;
  }
  out.valid = true;
  return out;
}

DisplayValue renderTemperature(float celsius) { return renderScaled(celsius, true); }
DisplayValue renderSetpoint(float setpoint)   { return renderScaled(setpoint, true); }

DisplayValue renderHumidity(float rh) {
  // %RH is a percentage: clamp to the physical range instead of showing 140.
  if (!isfinite(rh)) return DisplayValue{0, 0, false};
  if (rh < 0)   rh = 0;
  if (rh > 100) rh = 100;
  return renderScaled(rh, false);
}

DisplayValue renderRelayCount(uint8_t count) {
  // A bare count, no decimal point, right aligned in the four positions.
  // count is a uint8_t so it can never exceed 255 - four positions always fit.
  DisplayValue out{0, 0, true};
  out.raw = count;
  out.dp  = 0;
  return out;
}

uint8_t sourceZone(uint8_t content, uint8_t panelIndex) {
  const bool zoneDriven = content == DISPLAY_TEMPERATURE ||
                          content == DISPLAY_HUMIDITY ||
                          content == DISPLAY_SETPOINT;

  // An explicit per-panel choice takes precedence over the legacy automatic
  // mapping. If that zone was disabled or removed, retain the safe fallback
  // behavior rather than leaving a panel showing dashes unexpectedly.
  if (zoneDriven && panelIndex < MAX_DISPLAYS) {
    uint8_t configured = g_displayZones[panelIndex];
    if (configured != DISPLAY_ZONE_AUTO && zoneUsable(configured)) return configured;
  }

  if (content == DISPLAY_SETPOINT) {
    return zoneUsable(g_cfg.setpointZone) ? g_cfg.setpointZone : firstEnabledZone();
  }

  if (content == DISPLAY_TEMPERATURE || content == DISPLAY_HUMIDITY) {
    // Keep the original one-panel-per-zone behaviour when that zone exists.
    // The default three-panel layout has only one zone, however: panel 2 must
    // not ask for a nonexistent zone 2 and render "----" instead of humidity.
    if (zoneUsable(panelIndex)) return panelIndex;
    if (zoneUsable(g_cfg.setpointZone)) return g_cfg.setpointZone;
    return firstEnabledZone();
  }

  // Relay count and blank panels do not need a zone.
  return 0;
}

DisplayValue renderFor(uint8_t content, uint8_t zoneIndex) {
  if (content == DISPLAY_RELAY_COUNT) {
    uint8_t n = 0;
    for (uint8_t i = 0; i < RELAY_COUNT; i++) if (relay::isActive(i)) n++;
    return renderRelayCount(n);
  }

  if (content == DISPLAY_NONE || zoneIndex >= g_cfg.zoneCount ||
      !g_cfg.zones[zoneIndex].enabled) {
    return DisplayValue{0, 0, false};
  }

  if (content == DISPLAY_SETPOINT) {
    // A setpoint is configuration, not a live measurement, so it remains
    // visible even while the sensor is temporarily stale or disconnected.
    return renderSetpoint(g_cfg.zones[zoneIndex].setpoint);
  }

  const ZoneState &s = g_zoneState[zoneIndex];
  if (!s.valid) return DisplayValue{0, 0, false};

  switch (content) {
    case DISPLAY_TEMPERATURE:
      // Read the temperature field directly. controlValueOf() follows the
      // controller mode and would incorrectly show humidity in humidity mode.
      return renderTemperature(s.temperature);
    case DISPLAY_HUMIDITY:
      return renderHumidity(s.humidity);
    default:
      return DisplayValue{0, 0, false};
  }
}

// ---------------------------------------------------------------------------
//  ASCII rendering
// ---------------------------------------------------------------------------

void formatAscii(const DisplayValue &v, char *out, size_t outLen) {
  if (outLen == 0) return;
  out[0] = '\0';
  if (outLen < 2) return;

  if (!v.valid) {
    // The manual's own fault pattern: four dashes.
    snprintf(out, outLen, "----");
    return;
  }

  // Split the scaled integer into integer and fractional digits. Note that
  // v.raw < 0 with a small magnitude (e.g. -0.1 -> raw -1) truncates to zero
  // in C, so the sign must be taken from the raw value, not from ip.
  int32_t ip = v.raw;
  int32_t fp = 0;
  if (v.dp == 1)      { fp = (int32_t)labs((long)(v.raw % 10));  ip = v.raw / 10; }
  else if (v.dp == 2) { fp = (int32_t)labs((long)(v.raw % 100)); ip = v.raw / 100; }

  bool    neg = v.raw < 0;
  int32_t aip = labs((long)ip);

  // Integer digits, most significant first.
  char    ipart[8];
  uint8_t in = 0;
  if (aip == 0) ipart[in++] = '0';
  while (aip > 0 && in < sizeof(ipart)) { ipart[in++] = (char)('0' + (aip % 10)); aip /= 10; }
  for (uint8_t i = 0; i < in / 2; i++) {
    char t = ipart[i]; ipart[i] = ipart[in - 1 - i]; ipart[in - 1 - i] = t;
  }

  // Fraction digits, most significant first.
  char    fpart[4];
  uint8_t fn = 0;
  if (v.dp >= 1) {
    int32_t f = fp;
    for (uint8_t i = 0; i < v.dp && fn < sizeof(fpart); i++) {
      fpart[fn++] = (char)('0' + (f % 10));
      f /= 10;
    }
    for (uint8_t i = 0; i < fn / 2; i++) {
      char t = fpart[i]; fpart[i] = fpart[fn - 1 - i]; fpart[fn - 1 - i] = t;
    }
  }

  // Assemble. The '.' does not take a digit position - it lights the point LED
  // of the digit in front of it.
  size_t n = 0;
  if (neg && n + 1 < outLen) out[n++] = '-';
  for (uint8_t i = 0; i < in && n + 1 < outLen; i++) out[n++] = ipart[i];
  if (fn && n + 1 < outLen) {
    out[n++] = '.';
    for (uint8_t i = 0; i < fn && n + 1 < outLen; i++) out[n++] = fpart[i];
  }
  out[n] = '\0';
}

uint8_t formatAsciiPadded(const DisplayValue &v, uint8_t *out, size_t outLen) {
  char text[DISPLAY_TEXT_MAX];
  formatAscii(v, text, sizeof(text));
  uint8_t len = (uint8_t)strlen(text);
  if (len > outLen) len = (uint8_t)outLen;

  memcpy(out, text, len);
  // Modbus registers are 16-bit, so pad to an even byte count with spaces
  // (0x20), which the panel renders as a blank digit.
  uint8_t bytes = (uint8_t)(len + (len & 1));
  for (uint8_t i = len; i < bytes && i < outLen; i++) out[i] = ' ';
  return bytes;
}

// ---------------------------------------------------------------------------
//  Transport
// ---------------------------------------------------------------------------

// One 0x10 transaction carries the whole reading. Returns false and records
// why when the panel does not answer, so the caller can count the failure
// without blocking the rest of the sweep.
static bool writePanel(uint8_t address, const DisplayValue &v) {
  uint8_t payload[DISPLAY_TEXT_MAX];
  uint8_t bytes = formatAsciiPadded(v, payload, sizeof(payload));
  uint8_t regs  = (uint8_t)(bytes / 2);
  if (regs == 0) return false;

  if (!modbus::writeMultiple(address, REG_ASCII, regs, payload, g_cfg.modbusTimeoutMs)) {
    s_lastError = "panel 0x" + String(address, HEX) + " did not acknowledge";
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
//  Lifecycle
// ---------------------------------------------------------------------------

void begin() {
  s_cursor = 0;
  s_forceAll = true;
  s_lastError = "";

  int8_t clash = displayAddressConflict();
  if (clash >= 0) {
    Serial.printf("[disp] WARNING panel %d shares an address with a sensor or another panel\n",
                  clash + 1);
  }
  Serial.printf("[disp] %u panel(s) at 0x%02X/0x%02X/0x%02X via 0x%04X ASCII\n",
                g_cfg.displayCount,
                g_cfg.displays[0].address, g_cfg.displays[1].address, g_cfg.displays[2].address,
                REG_ASCII);
}

void applyConfig() {
  s_forceAll = true;
}

void requestRefresh() {
  s_forceAll = true;
}

void loop() {
  if (g_cfg.displayCount == 0) return;

  uint32_t now = millis();
  uint32_t interval = (uint32_t)g_cfg.displayRefreshSec * 1000UL;
  if (!s_forceAll && (now - s_lastPassMs < interval)) return;

  // One panel per pass keeps the main loop responsive.
  uint8_t tries = 0;
  while (tries++ <= g_cfg.displayCount) {
    uint8_t i = s_cursor;
    s_cursor = (uint8_t)((s_cursor + 1) % g_cfg.displayCount);
    if (!g_cfg.displays[i].enabled) continue;

    DisplayConfig &d = g_cfg.displays[i];
    uint8_t zone = sourceZone(d.content, i);
    DisplayValue v = renderFor(d.content, zone);

    if (writePanel(d.address, v)) s_writes++;
    else                         s_fails++;
    break;
  }

  // The interval governs a whole sweep, not a single panel. Stamp the clock only
  // when the cursor has wrapped back to panel 0, otherwise three panels would
  // each wait displayRefreshSec and the real period would be 3x longer than the
  // user asked for.
  if (s_cursor == 0) {
    s_lastPassMs = now;
    s_forceAll = false;
  }
}

bool testPanel(uint8_t index, const char *pattern) {
  if (index >= g_cfg.displayCount) return false;
  if (!g_cfg.displays[index].enabled) return false;

  // Pad the caller's pattern to an even byte count, exactly like a reading.
  char text[DISPLAY_TEXT_MAX];
  strncpy(text, pattern ? pattern : "8888", sizeof(text) - 1);
  text[sizeof(text) - 1] = '\0';
  uint8_t len = (uint8_t)strlen(text);
  uint8_t bytes = (uint8_t)(len + (len & 1));
  uint8_t payload[DISPLAY_TEXT_MAX];
  memcpy(payload, text, len);
  for (uint8_t i = len; i < bytes; i++) payload[i] = ' ';

  bool ok = modbus::writeMultiple(g_cfg.displays[index].address, REG_ASCII,
                                  (uint8_t)(bytes / 2), payload, g_cfg.modbusTimeoutMs);
  if (!ok) {
    s_lastError = "panel 0x" + String(g_cfg.displays[index].address, HEX) + " did not acknowledge";
    s_fails++;
  } else {
    s_writes++;
  }
  return ok;
}

// ---------------------------------------------------------------------------
//  Panel provisioning
// ---------------------------------------------------------------------------

bool probe(uint8_t address, uint16_t &model, uint16_t &hwVer, uint16_t &swVer) {
  uint16_t regs[3] = {0, 0, 0};
  if (!modbus::readHolding(address, REG_MODEL, 3, regs, g_cfg.modbusTimeoutMs)) {
    s_lastError = "no panel answered at 0x" + String(address, HEX);
    return false;
  }
  model  = regs[0];
  hwVer  = regs[1];
  swVer  = regs[2];
  s_lastError = "";
  return true;
}

bool setAddress(uint8_t from, uint8_t to) {
  if (from < 1 || from > 254 || to < 1 || to > 254) return false;
  if (from == to) return true;

  // Function 0x06, register 0x0002 = slave address. Manual section 8: "Save
  // after writing", so the panel keeps the new address across a power cycle.
  bool ok = modbus::writeRegister(from, REG_ADDR, to, g_cfg.modbusTimeoutMs);
  if (ok) {
    Serial.printf("[disp] panel 0x%02X re-addressed to 0x%02X (saved)\n", from, to);
    s_lastError = "";
  } else {
    s_lastError = "no acknowledge from panel 0x" + String(from, HEX) +
                  " - is it the only panel powered at that address?";
    Serial.printf("[disp] re-address 0x%02X -> 0x%02X FAILED: %s\n", from, to, s_lastError.c_str());
  }
  return ok;
}

// ---------------------------------------------------------------------------

bool        enabled()    { return true; }
uint8_t     panelCount() { return g_cfg.displayCount; }
const char *lastError()  { return s_lastError.c_str(); }
uint32_t    writeCount() { return s_writes; }
uint32_t    failCount()  { return s_fails; }

}  // namespace display
