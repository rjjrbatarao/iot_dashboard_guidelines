#ifndef RELAY_DRIVER_H
#define RELAY_DRIVER_H

#include <Arduino.h>
#include "app_types.h"

// Six relay outputs driving the ventilation fans.
//
// Each channel can be wired active-HIGH or active-LOW (bit mask in
// g_cfg.relayActiveHighMask) and can be held in AUTO / forced ON / forced OFF
// from the dashboard. In AUTO the control engine owns the output.

namespace relay {

struct RelayState {
  RelayManual manual;        // operator override
  bool         autoOn;       // requested by the control engine
  bool         active;       // resolved physical state
  uint32_t     onSinceMs;    // 0 when off
  uint32_t     lastChangeMs;
  uint32_t     toggles;
};

extern RelayState states[RELAY_COUNT];

void begin();
void loop();                 // re-apply outputs (cheap, also refreshes timings)
void applyConfig();          // call after the active-high mask changes

void setManual(uint8_t index, RelayManual m);
void setAuto(uint8_t index, bool on);       // control-engine request
bool isActive(uint8_t index);
uint32_t onSeconds(uint8_t index);
void allOff();

const char *manualText(RelayManual m);
uint8_t pinOf(uint8_t index);
bool    activeHigh(uint8_t index);

// Logic level actually present on the GPIO right now (HIGH/LOW). Reported next
// to the resolved state so a command that "succeeded" in software can be told
// apart from a pin that is not wired to the relay board.
int     pinLevel(uint8_t index);

}  // namespace relay

#endif  // RELAY_DRIVER_H
