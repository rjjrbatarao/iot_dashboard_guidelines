#include "gpio_config.h"

#include <stdio.h>
#include <string.h>

GpioConfig g_gpioPins{};
GpioConfig g_gpioPinsActive{};

namespace gpioConfig {

// ESP32-S3 general-purpose output pins used by this firmware. Exclude pins
// needed by boot strapping, flash/PSRAM, USB, or the default console UART.
// The factory map remains valid on boards using linear flash; boards with
// octal flash/PSRAM need a board-specific map review before changing pins.
static const uint8_t kOptions[] = {
   1,  2,
   4,  5,  6,  7,  8,  9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
  21,
  38, 39, 40, 41, 42,
  47, 48,
};

void defaults() {
  for (uint8_t i = 0; i < RELAY_COUNT; i++) g_gpioPins.relay[i] = PIN_RELAY[i];
  g_gpioPins.buzzer         = PIN_BUZZER;
  g_gpioPins.buzzerNegative = PIN_BUZZER_NEG;
  g_gpioPins.rs485Tx        = PIN_RS485_TX;
  g_gpioPins.rs485Rx        = PIN_RS485_RX;
  g_gpioPins.rs485De        = (int8_t)PIN_RS485_DE;
  g_gpioPins.i2cSda         = PIN_I2C_SDA;
  g_gpioPins.i2cScl         = PIN_I2C_SCL;
}

void activate() { g_gpioPinsActive = g_gpioPins; }

bool supported(uint8_t pin) {
  for (uint8_t option : kOptions) {
    if (option == pin) return true;
  }
  return false;
}

uint8_t optionCount() { return (uint8_t)(sizeof(kOptions) / sizeof(kOptions[0])); }

uint8_t optionAt(uint8_t index) {
  return index < optionCount() ? kOptions[index] : 255;
}

bool validate(const GpioConfig &pins, char *error, size_t errorSize) {
  if (error && errorSize) error[0] = '\0';
  if (pins.rs485De < -1) {
    if (error && errorSize) snprintf(error, errorSize, "RS485 direction pin must be -1 or a GPIO number");
    return false;
  }
  uint8_t assigned[RELAY_COUNT + 7];
  uint8_t count = 0;
  for (uint8_t i = 0; i < RELAY_COUNT; i++) assigned[count++] = pins.relay[i];
  assigned[count++] = pins.buzzer;
  assigned[count++] = pins.buzzerNegative;
  assigned[count++] = pins.rs485Tx;
  assigned[count++] = pins.rs485Rx;
  if (pins.rs485De >= 0) assigned[count++] = (uint8_t)pins.rs485De;
  assigned[count++] = pins.i2cSda;
  assigned[count++] = pins.i2cScl;

  for (uint8_t i = 0; i < count; i++) {
    if (!supported(assigned[i])) {
      if (error && errorSize) {
        snprintf(error, errorSize,
                 "GPIO %u is not available for a general-purpose assignment", assigned[i]);
      }
      return false;
    }
    for (uint8_t j = 0; j < i; j++) {
      if (assigned[i] == assigned[j]) {
        if (error && errorSize) {
          snprintf(error, errorSize, "GPIO %u is assigned more than once", assigned[i]);
        }
        return false;
      }
    }
  }
  return true;
}

bool equal(const GpioConfig &a, const GpioConfig &b) {
  for (uint8_t i = 0; i < RELAY_COUNT; i++) {
    if (a.relay[i] != b.relay[i]) return false;
  }
  return a.buzzer == b.buzzer &&
         a.buzzerNegative == b.buzzerNegative &&
         a.rs485Tx == b.rs485Tx && a.rs485Rx == b.rs485Rx &&
         a.rs485De == b.rs485De && a.i2cSda == b.i2cSda && a.i2cScl == b.i2cScl;
}

}  // namespace gpioConfig
