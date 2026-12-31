#include "rtc_clock.h"
#include "app_config.h"
#include "gpio_config.h"

namespace rtc {

RTC_DS3231 module;
bool       present = false;

bool begin() {
  Wire.begin(g_gpioPinsActive.i2cSda, g_gpioPinsActive.i2cScl, I2C_CLOCK_HZ);
  present = module.begin();
  if (!present) {
    Serial.printf("[rtc] DS3231 not found on SDA=%d SCL=%d\n", g_gpioPinsActive.i2cSda, g_gpioPinsActive.i2cScl);
    return false;
  }
  // The DS3231 oscillator runs whenever the chip has power, so there is no
  // start/stop to manage - `lostPower()` (the OSF flag) is the health signal.
  // The square-wave output and ageing trim are left at their defaults.
  Serial.printf("[rtc] DS3231 OK, die temp %.2f C, lostPower=%d\n",
                module.getTemperature(), (int)module.lostPower());
  return true;
}

bool lostPower() { return present && module.lostPower(); }
bool running()   { return present && !module.lostPower(); }

bool readEpoch(uint32_t &epochOut) {
  if (!present) return false;
  DateTime now = module.now();
  if (now.year() < 2020 || now.year() > 2139) return false;   // uninitialised backup
  epochOut = (uint32_t)now.unixtime();
  return true;
}

bool writeEpoch(uint32_t epoch) {
  if (!present) return false;
  module.adjust(DateTime(epoch));
  module.clearAlarm(1);
  module.clearAlarm(2);
  return true;
}

float temperatureC() { return present ? module.getTemperature() : NAN; }

const char *statusText() {
  if (!present) return "not detected";
  if (lostPower()) return "no backup power - needs sync";
  return "running";
}

}  // namespace rtc
