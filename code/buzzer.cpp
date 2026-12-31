#include "buzzer.h"
#include "app_config.h"
#include "app_settings.h"
#include "gpio_config.h"

namespace buzzer {

static const uint8_t LEDC_RES = 12;

struct ToneStep {
  uint16_t frequency;
  uint16_t durationMs;
};

static bool     s_passive   = true;
static bool     s_on        = false;
static bool     s_busy      = false;
static uint8_t  s_repeats   = 0;
static uint8_t  s_done      = 0;
static uint16_t s_onMs      = 0;
static uint16_t s_gapMs     = 0;
static uint32_t s_phaseEnd  = 0;

// Optional pitch sequence used by the restart and boot cues. A nullptr means
// the original fixed-frequency repeat pattern is active.
static const ToneStep *s_sequence       = nullptr;
static uint8_t          s_sequenceLength = 0;
static uint8_t          s_sequenceIndex  = 0;
static bool             s_bootCueActive  = false;
static bool             s_alarmPending   = false;

static void toneOn(uint16_t frequency) {
  if (!s_passive) { digitalWrite(g_gpioPinsActive.buzzer, HIGH); return; }
  ledcWriteTone(g_gpioPinsActive.buzzer, frequency);
}

static void toneOff() {
  if (!s_passive) { digitalWrite(g_gpioPinsActive.buzzer, LOW); return; }
  ledcWriteTone(g_gpioPinsActive.buzzer, 0);
}

void begin() {
  s_passive = g_cfg.buzzerPassive;

  // Set both output latches LOW before enabling the drivers. In particular,
  // the negative terminal on GPIO 1 must never be left floating: it is the
  // return path without which a two-wire buzzer cannot sound.
  digitalWrite(g_gpioPinsActive.buzzer, LOW);
  pinMode(g_gpioPinsActive.buzzer, OUTPUT);
  digitalWrite(g_gpioPinsActive.buzzerNegative, LOW);
  pinMode(g_gpioPinsActive.buzzerNegative, OUTPUT);

  if (s_passive) {
    ledcAttach(g_gpioPinsActive.buzzer, BUZZER_DEFAULT_FREQ, LEDC_RES);
    ledcWriteTone(g_gpioPinsActive.buzzer, 0);
  } else {
    digitalWrite(g_gpioPinsActive.buzzer, LOW);
  }
  // Keep the return asserted on every reinitialisation as well as at boot.
  digitalWrite(g_gpioPinsActive.buzzerNegative, LOW);
  Serial.printf("[buzzer] signal GPIO %u, negative GPIO %u held LOW (%s), return=%s\n",
                g_gpioPinsActive.buzzer, g_gpioPinsActive.buzzerNegative,
                s_passive ? "passive/tone" : "active/level",
                negativeLevel() ? "HIGH" : "LOW");
}

void loop() {
  if (!s_busy || s_phaseEnd == 0) return;
  if ((int32_t)(millis() - s_phaseEnd) < 0) return;

  if (s_on) {
    toneOff();
    s_on = false;

    if (s_sequence) {
      s_sequenceIndex++;
      if (s_sequenceIndex >= s_sequenceLength) {
        bool queuedAlarm = s_bootCueActive && s_alarmPending;
        s_busy = false;
        s_phaseEnd = 0;
        s_sequence = nullptr;
        s_sequenceLength = 0;
        s_bootCueActive = false;
        s_alarmPending = false;
        if (queuedAlarm) alarm();
        return;
      }
      s_phaseEnd = millis() + s_gapMs;
      return;
    }

    s_done++;
    if (s_done >= s_repeats) { s_busy = false; s_phaseEnd = 0; return; }
    s_phaseEnd = millis() + s_gapMs;
  } else {
    if (s_sequence) {
      toneOn(s_sequence[s_sequenceIndex].frequency);
      s_phaseEnd = millis() + s_sequence[s_sequenceIndex].durationMs;
    } else {
      toneOn(BUZZER_DEFAULT_FREQ);
      s_phaseEnd = millis() + s_onMs;
    }
    s_on = true;
  }
}

static void playSequence(const ToneStep *steps, uint8_t count, uint16_t gapMs,
                         bool bootCue = false) {
  if (!g_cfg.buzzerEnabled || steps == nullptr || count == 0) return;
  stop();
  s_passive = g_cfg.buzzerPassive;
  if (s_passive) ledcAttach(g_gpioPinsActive.buzzer, BUZZER_DEFAULT_FREQ, LEDC_RES);

  s_sequence        = steps;
  s_sequenceLength  = count;
  s_sequenceIndex   = 0;
  s_bootCueActive   = bootCue;
  s_gapMs           = gapMs;
  s_repeats         = 0;
  s_done            = 0;
  s_on              = true;
  s_busy            = true;
  toneOn(steps[0].frequency);
  s_phaseEnd        = millis() + steps[0].durationMs;
}

void beepPattern(uint8_t repeats, uint16_t onMs, uint16_t gapMs) {
  if (!g_cfg.buzzerEnabled || repeats == 0) return;
  // Do not let a test chirp or a new alarm cut off the boot announcement.
  if (s_busy && s_bootCueActive) return;
  stop();
  s_passive = g_cfg.buzzerPassive;
  if (s_passive) ledcAttach(g_gpioPinsActive.buzzer, BUZZER_DEFAULT_FREQ, LEDC_RES);
  s_repeats = repeats;
  s_onMs    = onMs;
  s_gapMs   = gapMs;
  s_done    = 0;
  s_on      = true;
  s_busy    = true;
  toneOn(BUZZER_DEFAULT_FREQ);
  s_phaseEnd = millis() + s_onMs;
}

void alarm() {
  if (s_busy && s_bootCueActive) {
    // The control engine latches the rising edge, so queue one chirp rather
    // than losing the alarm when the boot melody finishes.
    s_alarmPending = true;
    return;
  }
  beepPattern(g_cfg.buzzerRepeats, g_cfg.buzzerBeepMs, g_cfg.buzzerGapMs);
}

void beep(uint16_t ms) { beepPattern(1, ms, 0); }

// Restarting: two descending tones. Active buzzers still hear two short beeps.
void restarting() {
  static const ToneStep notes[] = {
    { 1200, 140 },
    {  800, 140 },
  };
  playSequence(notes, 2, 80, false);
}

// Boot complete: three ascending tones, distinct from the restart cue.
void bootComplete() {
  static const ToneStep notes[] = {
    {  660, 120 },
    {  880, 120 },
    { 1320, 120 },
  };
  playSequence(notes, 3, 70, true);
}

void stop() {
  s_busy = false;
  s_on = false;
  s_phaseEnd = 0;
  s_done = 0;
  s_sequence = nullptr;
  s_sequenceLength = 0;
  s_sequenceIndex = 0;
  s_bootCueActive = false;
  s_alarmPending = false;
  toneOff();
}

bool busy() { return s_busy; }

int negativeLevel() { return digitalRead(g_gpioPinsActive.buzzerNegative); }

}  // namespace buzzer
