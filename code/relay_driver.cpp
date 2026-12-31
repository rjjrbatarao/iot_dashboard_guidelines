#include "relay_driver.h"
#include "app_config.h"
#include "app_settings.h"
#include "gpio_config.h"

namespace relay {

RelayState states[RELAY_COUNT];

uint8_t pinOf(uint8_t i)       { return (i < RELAY_COUNT) ? g_gpioPinsActive.relay[i] : 255; }
bool    activeHigh(uint8_t i)  { return (g_cfg.relayActiveHighMask & (1u << i)) != 0; }

static void drive(uint8_t i) {
  if (i >= RELAY_COUNT) return;
  bool want = states[i].active;
  bool level = activeHigh(i) ? want : !want;    // energise = active level
  digitalWrite(pinOf(i), level ? HIGH : LOW);
}

static void resolve(uint8_t i) {
  RelayState &s = states[i];
  bool want;
  switch (s.manual) {
    case RELAY_ON:  want = true;  break;
    case RELAY_OFF: want = false; break;
    default:        want = s.autoOn; break;
  }
  if (want != s.active) {
    s.active       = want;
    s.lastChangeMs = millis();
    s.toggles++;
    s.onSinceMs    = want ? millis() : 0;
    drive(i);            // touch the pin only on a real transition
  }
}

void begin() {
  for (uint8_t i = 0; i < RELAY_COUNT; i++) {
    states[i].manual       = RELAY_AUTO;
    states[i].autoOn       = false;
    states[i].active       = false;
    states[i].onSinceMs    = 0;
    states[i].lastChangeMs = 0;
    states[i].toggles      = 0;
    pinMode(pinOf(i), OUTPUT);
    // Write the *safe* level first so the fan never kicks in during boot.
    digitalWrite(pinOf(i), activeHigh(i) ? LOW : HIGH);
    drive(i);
  }
  Serial.print(F("[relay] pins:"));
  for (uint8_t i = 0; i < RELAY_COUNT; i++) Serial.printf(" R%u=%u%s", i + 1, pinOf(i), activeHigh(i) ? "(H)" : "(L)");
  Serial.println();
}

void loop() {
  for (uint8_t i = 0; i < RELAY_COUNT; i++) resolve(i);
}

void applyConfig() {
  for (uint8_t i = 0; i < RELAY_COUNT; i++) {
    pinMode(pinOf(i), OUTPUT);
    drive(i);
  }
}

// Logic level on the pin itself, read back from the GPIO. `active` only says
// what the firmware asked for; this says what is actually on the wire.
int pinLevel(uint8_t i) {
  if (i >= RELAY_COUNT) return LOW;
  return digitalRead(pinOf(i));
}

void setManual(uint8_t i, RelayManual m) {
  if (i >= RELAY_COUNT) return;
  states[i].manual = m;
  resolve(i);
  Serial.printf("[relay] R%u manual=%s active=%d pin=%u level=%s (active-%s)\n",
                i + 1, manualText(m), states[i].active ? 1 : 0, pinOf(i),
                pinLevel(i) ? "HIGH" : "LOW",
                activeHigh(i) ? "HIGH" : "LOW");
}
void setAuto(uint8_t i, bool on)         { if (i < RELAY_COUNT) { states[i].autoOn = on; resolve(i); } }
bool isActive(uint8_t i)                 { return (i < RELAY_COUNT) ? states[i].active : false; }

uint32_t onSeconds(uint8_t i) {
  if (i >= RELAY_COUNT || !states[i].active || states[i].onSinceMs == 0) return 0;
  return (millis() - states[i].onSinceMs) / 1000;
}

void allOff() {
  for (uint8_t i = 0; i < RELAY_COUNT; i++) {
    states[i].manual = RELAY_OFF;
    states[i].autoOn = false;
    resolve(i);
  }
}

const char *manualText(RelayManual m) {
  switch (m) {
    case RELAY_ON:  return "on";
    case RELAY_OFF: return "off";
    default:        return "auto";
  }
}

}  // namespace relay
