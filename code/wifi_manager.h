#ifndef WIFI_MANAGER_H
#define WIFI_MANAGER_H

#include <Arduino.h>
#include <WiFi.h>
#include "app_types.h"

// ---------------------------------------------------------------------------
//  Network role management
//
//    AP only        -> soft-AP, never scans for a network. Time comes from the
//                      DS3231 (which was last written by NTP while online).
//    STA + fallback -> connect to the LAN; the soft-AP stays up so the panel is
//                      always reachable, and STA is retried every
//                      `staRetryMin` minutes (default 5) after a failed attempt.
//    STA only       -> LAN only, no AP.
// ---------------------------------------------------------------------------

namespace wifi {

struct Info {
  WifiMode mode;
  bool     staEnabled;
  bool     staConnected;
  bool     staConnecting;
  bool     apActive;
  bool     ntpPending;          // set when a link just came up
  uint32_t staAttemptStart;
  uint32_t staNextRetry;        // millis() of the next attempt
  uint32_t staFailures;
  uint32_t staSuccesses;
  int32_t  rssi;
  uint32_t lastChangeMs;
  char     staSsid[33];
  char     staIp[16];
  char     apIp[16];
  char     apSsid[33];
  char     status[48];
};

extern Info info;

void     begin();
void     loop();
void     applyConfig();          // restart the radio with new settings
void     forceReconnect();

bool     staConnected();
bool     apActive();
const char *staIp();
const char *apIp();
int32_t  rssi();
bool     consumeNtpRequest();    // true once after a fresh STA association
const char *ssid();
uint8_t  channel();
const char *macAddress();

}  // namespace wifi

#endif  // WIFI_MANAGER_H
