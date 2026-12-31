#ifndef GPIO_CONFIG_H
#define GPIO_CONFIG_H

#include <Arduino.h>
#include "app_config.h"

// Runtime hardware map. These values are persisted separately from Settings so
// adding a pin assignment does not change the existing main settings schema.
struct GpioConfig {
  uint8_t relay[RELAY_COUNT];
  uint8_t buzzer;
  uint8_t buzzerNegative;
  uint8_t rs485Tx;
  uint8_t rs485Rx;
  int8_t  rs485De;       // -1 = direction control not used
  uint8_t i2cSda;
  uint8_t i2cScl;
};

// g_gpioPins is the saved/requested map used by settings and the API.
// g_gpioPinsActive is the map currently driving hardware; it changes only at
// boot so a pending restart cannot switch live outputs underneath the old wiring.
extern GpioConfig g_gpioPins;
extern GpioConfig g_gpioPinsActive;

namespace gpioConfig {

void defaults();
void activate();
bool supported(uint8_t pin);
uint8_t optionCount();
uint8_t optionAt(uint8_t index);
bool validate(const GpioConfig &pins, char *error, size_t errorSize);
bool equal(const GpioConfig &a, const GpioConfig &b);

}  // namespace gpioConfig

#endif  // GPIO_CONFIG_H
