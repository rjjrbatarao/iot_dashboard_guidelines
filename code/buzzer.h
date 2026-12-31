#ifndef BUZZER_H
#define BUZZER_H

#include <Arduino.h>

// Signal on GPIO 2, negative terminal on GPIO 1 (held LOW). Fully non-blocking
// pattern player so the Modbus poll and the web server are never stalled while
// the alarm chirps.

namespace buzzer {

void begin();
void loop();

void alarm();                 // play the configured threshold-breach pattern
void beep(uint16_t ms);       // one short tone
void beepPattern(uint8_t repeats, uint16_t onMs, uint16_t gapMs);
void restarting();            // two descending tones before a restart
void bootComplete();          // three ascending tones after startup
void stop();
bool busy();

// Logic level on the negative/return pin. It should read LOW whenever the
// driver has been initialised; exposed so the dashboard can verify the wiring.
int negativeLevel();

}  // namespace buzzer

#endif  // BUZZER_H
