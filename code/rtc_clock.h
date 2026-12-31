#ifndef RTC_CLOCK_H
#define RTC_CLOCK_H

#include <Arduino.h>
#include <Wire.h>
#include <RTClib.h>

// DS3231 on I2C SDA=8 / SCL=9. Keeps wall-clock time alive across reboots and
// while the ESP32 is running in AP-only mode (no NTP reachable).

namespace rtc {

extern RTC_DS3231 module;
extern bool       present;

bool     begin();                 // Wire + DS3231 probe
bool     lostPower();             // OSF set: oscillator stopped / no backup
bool     running();               // present and holding valid time
bool     readEpoch(uint32_t &epochOut);
bool     writeEpoch(uint32_t epoch);
float    temperatureC();          // DS3231 die temperature (handy sanity check)
const char *statusText();

}  // namespace rtc

#endif  // RTC_CLOCK_H
