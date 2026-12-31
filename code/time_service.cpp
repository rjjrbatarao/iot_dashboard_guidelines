#include "time_service.h"
#include "app_config.h"
#include "app_settings.h"
#include "rtc_clock.h"
#include <time.h>
#include <sys/time.h>

namespace timeclk {

uint32_t epochUtc   = 0;
bool     synced     = false;
bool     ntpOk      = false;
uint32_t lastSyncMs = 0;

static uint32_t s_lastRtcRead = 0;

static int32_t tzSeconds() { return (int32_t)g_cfg.tzOffsetMin * 60; }

bool begin() {
  uint32_t e = 0;
  if (rtc::readEpoch(e)) {
    epochUtc = e;
    synced   = true;
    Serial.printf("[time] seeded from DS3231: %lu\n", (unsigned long)e);
    return true;
  }
  Serial.println(F("[time] DS3231 has no valid time - waiting for NTP or manual set"));
  return false;
}

void loop() {
  // Re-read the DS3231 once a second; it is the authoritative source.
  if (millis() - s_lastRtcRead < 1000) return;
  s_lastRtcRead = millis();

  uint32_t e = 0;
  if (rtc::readEpoch(e)) {
    epochUtc = e;
    synced   = true;
  }
}

bool syncNow(bool writeRtc) {
  long tz = tzSeconds();
  // configTime(gmtOffset_sec, daylightOffset_sec, server1, ...)
  configTime(tz, 0, g_cfg.ntpServer, "time.nist.gov", "time.google.com");

  // CLOCK_REALTIME is always UTC, so time(nullptr) is the epoch we want - no
  // timezone arithmetic (the tz is only used for *display*). The sanity check
  // doubles as the "has SNTP actually answered yet" test, because nothing in
  // this sketch ever calls settimeofday() itself.
  bool ok = false;
  for (int i = 0; i < 40; i++) {          // up to ~8 s
    time_t t = time(nullptr);
    if (t > 1600000000) { epochUtc = (uint32_t)t; ok = true; break; }
    delay(200);
  }

  ntpOk = ok;
  if (ok) {
    synced     = true;
    lastSyncMs = millis();
    if (writeRtc && g_cfg.autoSyncRtc) {
      if (rtc::writeEpoch(epochUtc)) Serial.println(F("[time] NTP -> DS3231 written"));
      else Serial.println(F("[time] NTP ok but DS3231 write failed"));
    }
    Serial.printf("[time] NTP sync ok, epoch=%lu\n", (unsigned long)epochUtc);
  } else {
    Serial.println(F("[time] NTP sync failed"));
  }
  return ok;
}

void setEpoch(uint32_t e) {
  epochUtc = e;
  synced   = true;
  if (rtc::present) rtc::writeEpoch(e);
}

// ---------------------------------------------------------------------------

uint32_t localEpoch()      { return epochUtc + (uint32_t)tzSeconds(); }
int      localHour()       { return (int)((localEpoch() % 86400UL) / 3600UL); }
int      localMinute()     { return (int)((localEpoch() % 3600UL) / 60UL); }
int      localSecond()     { return (int)(localEpoch() % 60UL); }
int      localDayMinutes() { return localHour() * 60 + localMinute(); }

bool scheduleWrapsMidnight() { return g_cfg.scheduleToMin <= g_cfg.scheduleFromMin; }

bool inScheduleWindow() {
  if (!g_cfg.scheduleEnabled) return true;      // 24/7 operation
  int nowMin = localDayMinutes();
  int from   = g_cfg.scheduleFromMin;
  int to     = g_cfg.scheduleToMin;
  if (from == to) return true;                  // zero-length window == always on
  if (to > from) return (nowMin >= from && nowMin < to);
  return (nowMin >= from || nowMin < to);       // crosses midnight
}

void formatLocal(char *buf, size_t len, const char *fmt) {
  time_t t = (time_t)localEpoch();
  struct tm tmv;
  gmtime_r(&t, &tmv);
  strftime(buf, len, fmt, &tmv);
}

const char *sourceText() {
  if (ntpOk && (millis() - lastSyncMs) < 600000) return "NTP";
  if (synced) return rtc::present ? "DS3231" : "device";
  return "unsynced";
}

}  // namespace timeclk
