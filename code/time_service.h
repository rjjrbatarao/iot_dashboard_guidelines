#ifndef TIME_SERVICE_H
#define TIME_SERVICE_H

#include <Arduino.h>
#include "app_types.h"

// Single source of truth for wall-clock time.
//
//   * The DS3231 always wins when it holds a valid epoch - that is what keeps
//     the schedule running in AP-only mode with no internet.
//   * NTP is only consulted when the STA link is up (or when the operator
//     presses "Sync now"), and the result is pushed back into the DS3231 so the
//     next AP-only boot inherits it.

namespace timeclk {

extern uint32_t epochUtc;        // current UTC epoch seconds
extern bool     synced;          // a trusted source has set the clock
extern bool     ntpOk;           // last NTP attempt succeeded
extern uint32_t lastSyncMs;

bool     begin();                // seed from the DS3231
void     loop();                 // re-read the RTC every second
bool     syncNow(bool writeRtc = true);   // NTP -> epoch (-> DS3231)
void     setEpoch(uint32_t e);    // manual set from the dashboard

// --- local time helpers (timezone offset comes from g_cfg.tzOffsetMin) ------
uint32_t localEpoch();
int      localHour();
int      localMinute();
int      localSecond();
int      localDayMinutes();      // minutes since local midnight
bool     inScheduleWindow();     // respects g_cfg.scheduleFromMin / To
bool     scheduleWrapsMidnight();

void     formatLocal(char *buf, size_t len, const char *fmt);  // e.g. "%Y-%m-%d %H:%M:%S"
const char *sourceText();

}  // namespace timeclk

#endif  // TIME_SERVICE_H
