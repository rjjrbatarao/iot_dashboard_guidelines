#ifndef CONTROL_ENGINE_H
#define CONTROL_ENGINE_H

#include <Arduino.h>
#include "app_types.h"

// Live (non-persisted) state shared with the web API.
extern ZoneState  g_zoneState[MAX_ZONES];
extern SystemState g_sys;

// ---------------------------------------------------------------------------
//  Threshold -> buzzer -> fan relay pipeline
//
//  For every enabled zone, in the configured control unit (temperature OR
//  humidity - never both):
//
//     value >= setpoint + hysteresis   -> alarm
//     value <= setpoint - hysteresis   -> alarm cleared
//
//  While the alarm is latched AND the local time is inside the day window,
//  the zone's assigned relay is energised for `relayRunSec`, then released for
//  `relayRearmSec` before it may fire again.  The buzzer chirps on every rising
//  edge of the alarm.
// ---------------------------------------------------------------------------

namespace control {

void     begin();
void     loop();                       // poll schedule + fan timers + relay resolve
void     forcePollAll();               // "Refresh now" from the dashboard

float    controlValue(const ZoneState &z);       // temp or humidity per g_cfg
float    controlValueOf(uint8_t i);
const char *controlUnit();             // "degC" or "%RH"
const char *controlLabel();            // "Heat / Temperature" or "Humidity"

bool     zoneAlarmActive(uint8_t i);
bool     relayDemanded(uint8_t relayIndex);      // 0-based
uint8_t  alarmZoneCount();

}  // namespace control

#endif  // CONTROL_ENGINE_H
