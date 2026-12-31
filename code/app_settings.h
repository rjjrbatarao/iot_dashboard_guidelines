#ifndef APP_SETTINGS_H
#define APP_SETTINGS_H

#include <Arduino.h>
#include <Preferences.h>
#include "app_types.h"

// Global configuration, persisted in NVS.
extern Settings g_cfg;
extern Preferences g_prefs;

// Per-panel configured source zones. DISPLAY_ZONE_AUTO preserves the legacy
// fallback behavior; other values are zero-based indices into g_cfg.zones.
// Stored separately from Settings so existing NVS blobs need no reinterpretation.
extern uint8_t g_displayZones[MAX_DISPLAYS];

void  settingsBegin();                 // load (or create defaults) + sanitize
void  settingsDefaults();
bool  settingsLoad();                  // false when NVS had no usable blob
void  settingsSave();
void  settingsSanitize();
void  settingsFactoryReset();

// Outcome of the last settingsSave(). The dashboard shows this next to every
// save so a failed NVS write cannot look like a successful one.
bool        settingsLastSaveOk();
const char *settingsLastSaveError();

// zone helpers
int8_t zoneAdd(const ZoneConfig &z);   // returns index or -1
bool   zoneRemove(uint8_t index);
bool   zoneUpdate(uint8_t index, const ZoneConfig &z);
ZoneConfig *zoneFind(uint8_t address);

// Every device on the shared RS485 bus needs its own address. A panel sitting
// on a sensor's address would answer the sensor's poll and corrupt both
// conversations, so this is checked and surfaced rather than silently allowed.
// Returns the index of the first offending panel, or -1 when the bus is clean.
int8_t displayAddressConflict();

#endif  // APP_SETTINGS_H
