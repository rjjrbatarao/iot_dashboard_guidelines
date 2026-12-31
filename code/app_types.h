#ifndef APP_TYPES_H
#define APP_TYPES_H

#include <Arduino.h>
#include "app_config.h"

// ---------------------------------------------------------------------------
//  Shared enums / structs
// ---------------------------------------------------------------------------

enum WifiMode : uint8_t {
  WIFI_AP_ONLY          = 0,   // soft-AP only, never touches the LAN
  WIFI_STA_FALLBACK_AP  = 1,   // try STA, keep AP up as the fallback (default)
  WIFI_STA_ONLY         = 2    // STA only, no AP
};

// Only one of these is active at a time.
enum ControlMode : uint8_t {
  CONTROL_TEMPERATURE = 0,     // "Heat / Temperature"  (default)
  CONTROL_HUMIDITY    = 1      // "Humidity"
};

enum RelayManual : int8_t {
  RELAY_AUTO = -1,             // driven by the control engine
  RELAY_OFF  = 0,
  RELAY_ON   = 1
};

enum SensorStatus : uint8_t {
  SENSOR_OK = 0,
  SENSOR_NO_REPLY = 1,
  SENSOR_BAD_CRC = 2,
  SENSOR_EXCEPTION = 3,
  SENSOR_NOT_CONFIGURED = 4
};

// --- persistent configuration ---------------------------------------------

// A zone can drive several fans at once, so the relay assignment is a bitmask:
// bit (n-1) set => relay n belongs to this zone. A zone with relayMask == 0 has
// no fan and only reports readings.
//
// The mask is deliberately a single byte, the same width as the old `relay`
// field, so a Settings blob written by firmware 1.0 still loads: the only thing
// that changes is how the byte is *read* (see the v1 -> v2 migration in
// app_settings.cpp).
struct ZoneConfig {
  bool    enabled;
  uint8_t address;               // Modbus slave address (1..247)
  char    name[MAX_NAME_LEN + 1];// zone label
  float   setpoint;              // threshold in the active control unit
  float   hysteresis;            // dead-band around the setpoint
  uint8_t relayMask;             // bit (n-1) => relay n, 0 = no relay assigned
};

static_assert(RELAY_COUNT <= 8, "relayMask is one byte: raise its type to support more relays");

// What a given LED panel is showing.
enum DisplayContent : uint8_t {
  DISPLAY_NONE        = 0,
  DISPLAY_TEMPERATURE = 1,
  DISPLAY_HUMIDITY    = 2,
  DISPLAY_SETPOINT    = 3,
  DISPLAY_RELAY_COUNT = 4,
};

// One RS485 LED digit panel on the shared sensor bus.
struct DisplayConfig {
  bool    enabled;
  uint8_t address;    // Modbus slave address, 1..247 - must not clash with a zone
  uint8_t content;    // DisplayContent
};

struct Settings {
  // network
  WifiMode wifiMode;
  char     staSsid[MAX_SSID_LEN + 1];
  char     staPass[MAX_PASS_LEN + 1];
  char     apSsid[MAX_SSID_LEN + 1];
  char     apPass[MAX_PASS_LEN + 1];      // "" = open AP, otherwise >= 8 chars
  uint16_t staRetryMin;                   // STA re-connect interval (default 5)
  uint16_t staTimeoutSec;                 // give-up window before falling back

  // credentials
  char     adminUser[32];
  char     adminPass[64];

  // control
  ControlMode controlMode;
  uint32_t relayRunSec;                   // how long the fan relay stays on
  uint32_t relayRearmSec;                 // rest before it may re-trigger
  bool     scheduleEnabled;               // only run inside the day window
  uint16_t scheduleFromMin;               // local minutes from midnight
  uint16_t scheduleToMin;

  // buzzer
  bool     buzzerEnabled;
  bool     buzzerPassive;                 // true = piezo + LEDC tone
  uint16_t buzzerBeepMs;
  uint16_t buzzerGapMs;
  uint8_t  buzzerRepeats;

  // modbus
  uint32_t modbusBaud;
  uint8_t  modbusParity;                  // 0 none, 1 even, 2 odd
  uint8_t  modbusDataBits;
  uint8_t  modbusStopBits;
  uint16_t modbusPollMs;
  uint16_t modbusTimeoutMs;
  uint8_t  modbusRetries;

  // time
  int16_t  tzOffsetMin;                   // minutes east of UTC
  bool     autoSyncRtc;                   // push NTP time into the DS3231
  char     ntpServer[MAX_NTP_LEN + 1];

  // relays: bit i set => relay (i+1) is active HIGH
  uint8_t  relayActiveHighMask;

  // zones
  uint8_t    zoneCount;
  ZoneConfig zones[MAX_ZONES];

  // ---- LED panels (schema v3) --------------------------------------------
  // Keep this layout unchanged: per-panel source selections are stored in a
  // separate versioned NVS record so existing v3 configuration blobs retain
  // their exact meaning.
  uint8_t       displayCount;
  uint8_t       setpointZone;      // legacy fallback zone for older configurations
  uint16_t      displayRefreshSec; // rewrite interval for every panel
  DisplayConfig displays[MAX_DISPLAYS];
};

// --- live runtime state (never persisted) ----------------------------------

struct ZoneState {
  float      temperature;
  float      humidity;
  bool       valid;
  uint32_t   lastOkMs;
  uint32_t   lastAttemptMs;
  SensorStatus status;
  uint32_t   readsOk;
  uint32_t   readsFail;
  bool       alarm;          // threshold breached right now
  bool       fanOn;          // relay currently energised for this zone
  uint32_t   fanUntilMs;     // millis() when the run window expires
  uint32_t   fanRearmMs;     // millis() when it may re-trigger
};

struct SystemState {
  bool     staConnected;
  bool     apActive;
  bool     rtcPresent;
  bool     timeSynced;       // DS3231 holds a valid epoch
  bool     ntpOk;
  uint32_t epoch;            // UTC seconds, from the DS3231
  int32_t  rssi;
  uint32_t uptimeSec;
  uint32_t freeHeap;
  uint32_t freePsram;
  uint32_t lastControlMs;
};

#endif  // APP_TYPES_H
