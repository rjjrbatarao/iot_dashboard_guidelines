#ifndef MODBUS_SENSOR_H
#define MODBUS_SENSOR_H

#include <Arduino.h>
#include "app_types.h"

// ---------------------------------------------------------------------------
//  Minimal Modbus-RTU master for the RS485 air temperature / humidity sensor.
//
//  Frame taken straight from the vendor manual (EN.pdf, section 5):
//
//    request  : 01 03 00 00 00 02 C4 0B
//               |  |  |     |     CRClo CRChi
//               |  |  start  qty = 2 registers
//               |  function 0x03 (read holding registers)
//               slave address
//
//    response : 01 03 04 00 92 FF 9B 5B 85
//               |  |  |  humidity  temperature  CRC
//               |  |  byte count = 4
//               |  function 0x03
//               slave address
//
//    humidity    = 0x0092 = 146   -> 14.6 %RH
//    temperature = 0xFF9B = -101  -> -10.1 degC  (two's complement, /10)
//
//    Address change : 01 06 01 00 00 02 09 F7   (register 0x0100)
//    Baud change    : 01 06 01 01 00 02 58 37   (register 0x0101, 0=2400 1=4800 2=9600)
// ---------------------------------------------------------------------------

namespace modbus {

struct ReadResult {
  bool        ok;
  SensorStatus status;
  float       temperature;
  float       humidity;
  uint8_t     rawHumHi, rawHumLo, rawTmpHi, rawTmpLo;
  uint16_t    crcReceived, crcComputed;
};

void     begin(uint32_t baud, uint8_t parity, uint8_t dataBits, uint8_t stopBits);
void     applyConfig();                       // re-init when settings change
uint32_t crc16(const uint8_t *buf, size_t len);

// Blocking read of humidity (0x0000) + temperature (0x0001) from one slave.
ReadResult readEnv(uint8_t address, uint16_t timeoutMs, uint8_t retries);

// Function 0x06 - preset single register. Used to re-address / re-baud a sensor.
bool writeRegister(uint8_t address, uint16_t reg, uint16_t value, uint16_t timeoutMs);

// Function 0x10 - preset multiple registers, big-endian, as [hi,lo] pairs.
// One transaction instead of N, which matters on a bus shared with the sensor
// poll: the LED panels are written with a single 0x10 of four digit registers.
bool writeMultiple(uint8_t address, uint16_t reg, uint8_t count,
                   const uint8_t *data, uint16_t timeoutMs);

// Function 0x03 - read `count` holding registers into `out` (big endian).
// Used to identify a panel on the bus before writing to it.
bool readHolding(uint8_t address, uint16_t reg, uint8_t count, uint16_t *out,
                 uint16_t timeoutMs);

// Human readable dump of the last exchange (diagnostics page).
const char *lastFrameText();

}  // namespace modbus

#endif  // MODBUS_SENSOR_H
