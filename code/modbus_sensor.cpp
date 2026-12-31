#include "modbus_sensor.h"
#include "app_config.h"
#include "app_settings.h"
#include "gpio_config.h"
#include <HardwareSerial.h>

namespace modbus {

static HardwareSerial Port(RS485_UART_NUM);
static char  s_frameText[160];
static uint32_t s_baud = 0;
static uint8_t  s_parity = 0xFF, s_dataBits = 0, s_stopBits = 0;
static bool s_ready = false;

static uint32_t serialConfigFor(uint8_t dataBits, uint8_t parity, uint8_t stopBits) {
  // ESP32 arduino-esp32: SERIAL_<data><parity><stop>, parity N/E/O
  switch (dataBits) {
    case 5: return (parity == 1) ? SERIAL_5E1 : (parity == 2) ? SERIAL_5O1 : (stopBits == 2 ? SERIAL_5N2 : SERIAL_5N1);
    case 6: return (parity == 1) ? SERIAL_6E1 : (parity == 2) ? SERIAL_6O1 : (stopBits == 2 ? SERIAL_6N2 : SERIAL_6N1);
    case 7: return (parity == 1) ? SERIAL_7E1 : (parity == 2) ? SERIAL_7O1 : (stopBits == 2 ? SERIAL_7N2 : SERIAL_7N1);
    default: return (parity == 1) ? SERIAL_8E1 : (parity == 2) ? SERIAL_8O1 : (stopBits == 2 ? SERIAL_8N2 : SERIAL_8N1);
  }
}

uint32_t crc16(const uint8_t *buf, size_t len) {
  uint16_t crc = 0xFFFF;
  for (size_t i = 0; i < len; i++) {
    crc ^= buf[i];
    for (uint8_t b = 0; b < 8; b++) {
      if (crc & 0x0001) crc = (crc >> 1) ^ 0xA001;
      else              crc >>= 1;
    }
  }
  return crc;   // low byte first on the wire
}

static void flushInput() {
  uint32_t t0 = millis();
  while (Port.available() && (millis() - t0) < 50) Port.read();
}

static void deHigh() { if (g_gpioPinsActive.rs485De >= 0) digitalWrite(g_gpioPinsActive.rs485De, HIGH); }
static void deLow()  { if (g_gpioPinsActive.rs485De >= 0) digitalWrite(g_gpioPinsActive.rs485De, LOW);  }

void begin(uint32_t baud, uint8_t parity, uint8_t dataBits, uint8_t stopBits) {
  if (g_gpioPinsActive.rs485De >= 0) {
    pinMode(g_gpioPinsActive.rs485De, OUTPUT);
    deLow();
  }
  Port.setRxBufferSize(512);
  Port.begin(baud, serialConfigFor(dataBits, parity, stopBits), g_gpioPinsActive.rs485Rx, g_gpioPinsActive.rs485Tx);
  s_baud = baud; s_parity = parity; s_dataBits = dataBits; s_stopBits = stopBits;
  s_ready = true;
  s_frameText[0] = '\0';
  Serial.printf("[modbus] UART%d %lu %u%c%u  TX=%d RX=%d\n", RS485_UART_NUM,
                (unsigned long)baud, dataBits,
                parity == 0 ? 'N' : parity == 1 ? 'E' : 'O', stopBits,
                g_gpioPinsActive.rs485Tx, g_gpioPinsActive.rs485Rx);
}

void applyConfig() {
  if (!s_ready ||
      s_baud    != g_cfg.modbusBaud     ||
      s_parity  != g_cfg.modbusParity   ||
      s_dataBits!= g_cfg.modbusDataBits ||
      s_stopBits!= g_cfg.modbusStopBits) {
    if (s_ready) Port.end();
    begin(g_cfg.modbusBaud, g_cfg.modbusParity, g_cfg.modbusDataBits, g_cfg.modbusStopBits);
  }
}

static void describeFrame(const char *dir, const uint8_t *buf, size_t len) {
  size_t n = strlen(s_frameText);
  int w = snprintf(s_frameText + n, sizeof(s_frameText) - n, "%s[", dir);
  for (size_t i = 0; i < len && i < 12; i++) w += snprintf(s_frameText + n + w, sizeof(s_frameText) - n - w, "%02X ", buf[i]);
  snprintf(s_frameText + n + w, sizeof(s_frameText) - n - w, "] ");
}

// How many bytes a complete reply frame must have, given the bytes received so
// far. Returns 0 while there is not enough information to decide yet.
//
// The three reply shapes on this bus are:
//   exception  addr, fn|0x80, code, crcLo, crcHi          -> fixed 5
//   read 0x03/0x04  addr, fn, byteCount, data[n], crc     -> byteCount + 5
//   write 0x06/0x10 addr, fn, regHi, regLo, ... , crc     -> fixed 8 (echo)
//
// Treating resp[2] as a byte count for every function is wrong: in a 0x06/0x10
// echo resp[2] is the high byte of the register address. For any register below
// 0x0100 that byte is 0x00, so the old test fired after 5 bytes, truncated the
// echo and made every panel write report "did not acknowledge" even though the
// panel had already accepted it. Sensor reads were unaffected because a 0x03
// reply really does carry a byte count in resp[2].
static size_t expectedResponseLen(const uint8_t *resp, size_t respLen) {
  if (respLen < 2) return 0;
  const uint8_t fn = resp[1];
  if (fn & 0x80) return 5;                       // exception frame
  if (fn == 0x03 || fn == 0x04) {
    if (respLen < 3) return 0;
    return (size_t)resp[2] + 5;                  // byte count + header + CRC
  }
  return 8;                                      // 0x06 / 0x10 echo
}

// Send a request and collect the reply inside `timeoutMs`.
static bool transact(const uint8_t *req, size_t reqLen, uint8_t *resp, size_t respMax,
                     size_t &respLen, uint16_t timeoutMs) {
  flushInput();
  deHigh();
  Port.write(req, reqLen);
  Port.flush();                       // wait until the last bit left the shift register
  deLow();

  respLen = 0;
  uint32_t start = millis();
  while ((millis() - start) < timeoutMs) {
    while (Port.available()) {
      if (respLen < respMax) resp[respLen++] = (uint8_t)Port.read();
      else Port.read();
      start = millis();               // extend the window while bytes keep arriving
    }
    size_t want = expectedResponseLen(resp, respLen);
    if (want && respLen >= want) break;
    delay(1);
  }
  return respLen >= 5;
}

ReadResult readEnv(uint8_t address, uint16_t timeoutMs, uint8_t retries) {
  ReadResult r{};
  r.status = SENSOR_NO_REPLY;

  uint8_t req[8];
  req[0] = address;
  req[1] = 0x03;            // read holding registers
  req[2] = 0x00; req[3] = 0x00;   // start register 0x0000 (humidity)
  req[4] = 0x00; req[5] = 0x02;   // quantity = 2 (humidity + temperature)
  uint16_t crc = (uint16_t)crc16(req, 6);
  req[6] = crc & 0xFF;      // Modbus sends CRC low byte first
  req[7] = (crc >> 8) & 0xFF;

  uint8_t resp[64];
  size_t  len = 0;
  s_frameText[0] = '\0';
  describeFrame("TX ", req, 8);

  bool got = false;
  for (uint8_t attempt = 0; attempt <= retries; attempt++) {
    if (transact(req, sizeof(req), resp, sizeof(resp), len, timeoutMs)) { got = true; break; }
    delay(20);
  }
  if (!got) {
    describeFrame("RX <timeout>", nullptr, 0);
    return r;
  }
  describeFrame("RX ", resp, len);

  // ---- validate -----------------------------------------------------------
  if (len < 5)                     { r.status = SENSOR_NO_REPLY;   return r; }
  if (resp[0] != address)          { r.status = SENSOR_NO_REPLY;   return r; }
  if (resp[1] & 0x80)              { r.status = SENSOR_EXCEPTION;  return r; }  // exception frame
  if (resp[1] != 0x03)             { r.status = SENSOR_NO_REPLY;   return r; }
  if (resp[2] < 4 || len < (size_t)(resp[2] + 5)) { r.status = SENSOR_NO_REPLY; return r; }

  uint16_t crcRx = (uint16_t)(resp[len - 2] | (resp[len - 1] << 8));
  uint16_t crcCalc = (uint16_t)crc16(resp, len - 2);
  r.crcReceived = crcRx; r.crcComputed = crcCalc;
  if (crcRx != crcCalc) { r.status = SENSOR_BAD_CRC; return r; }

  r.rawHumHi = resp[3]; r.rawHumLo = resp[4];
  r.rawTmpHi = resp[5]; r.rawTmpLo = resp[6];

  // Humidity: unsigned, /10.  Temperature: signed two's complement, /10.
  uint16_t humRaw = ((uint16_t)resp[3] << 8) | resp[4];
  int16_t  tmpRaw = (int16_t)(((uint16_t)resp[5] << 8) | resp[6]);

  r.humidity    = humRaw / 10.0f;
  r.temperature = tmpRaw / 10.0f;
  r.ok          = true;
  r.status      = SENSOR_OK;
  return r;
}

bool writeRegister(uint8_t address, uint16_t reg, uint16_t value, uint16_t timeoutMs) {
  uint8_t req[8];
  req[0] = address;
  req[1] = 0x06;
  req[2] = (reg >> 8) & 0xFF;  req[3] = reg & 0xFF;
  req[4] = (value >> 8) & 0xFF; req[5] = value & 0xFF;
  uint16_t crc = (uint16_t)crc16(req, 6);
  req[6] = crc & 0xFF; req[7] = (crc >> 8) & 0xFF;

  uint8_t resp[16];
  size_t  len = 0;
  if (!transact(req, sizeof(req), resp, sizeof(resp), len, timeoutMs)) return false;
  if (len < 8) return false;
  uint16_t crcRx = (uint16_t)(resp[len - 2] | (resp[len - 1] << 8));
  if (crcRx != (uint16_t)crc16(resp, len - 2)) return false;
  return resp[0] == address && resp[1] == 0x06;
}

bool writeMultiple(uint8_t address, uint16_t reg, uint8_t count,
                   const uint8_t *data, uint16_t timeoutMs) {
  if (count == 0 || count > 16) return false;
  uint8_t bytes = (uint8_t)(count * 2);
  if (!data) return false;

  // addr, 0x10, regHi, regLo, qtyHi, qtyLo, byteCount, data..., crcLo, crcHi
  uint8_t req[6 + 32 + 2];
  req[0] = address;
  req[1] = 0x10;
  req[2] = (reg >> 8) & 0xFF;   req[3] = reg & 0xFF;
  req[4] = (count >> 8) & 0xFF; req[5] = count & 0xFF;
  req[6] = bytes;
  memcpy(&req[7], data, bytes);
  size_t reqLen = 7 + bytes;

  uint16_t crc = (uint16_t)crc16(req, reqLen);
  req[reqLen++] = crc & 0xFF;
  req[reqLen++] = (crc >> 8) & 0xFF;

  uint8_t resp[16];
  size_t  len = 0;
  if (!transact(req, reqLen, resp, sizeof(resp), len, timeoutMs)) return false;
  if (len < 8) return false;
  uint16_t crcRx = (uint16_t)(resp[len - 2] | (resp[len - 1] << 8));
  if (crcRx != (uint16_t)crc16(resp, len - 2)) return false;
  return resp[0] == address && resp[1] == 0x10;
}

// Function 0x03 - read `count` holding registers starting at `reg`.
// Used to identify a panel on the bus: registers 0x0006/0x0007/0x0008 are the
// model, hardware and software version, all read-only.
bool readHolding(uint8_t address, uint16_t reg, uint8_t count, uint16_t *out,
                 uint16_t timeoutMs) {
  if (!out || count == 0 || count > 16) return false;

  uint8_t req[8];
  req[0] = address;
  req[1] = 0x03;
  req[2] = (reg >> 8) & 0xFF;  req[3] = reg & 0xFF;
  req[4] = 0x00;               req[5] = count;
  uint16_t crc = (uint16_t)crc16(req, 6);
  req[6] = crc & 0xFF;  req[7] = (crc >> 8) & 0xFF;

  uint8_t resp[64];
  size_t  len = 0;
  if (!transact(req, sizeof(req), resp, sizeof(resp), len, timeoutMs)) return false;
  if (len < 5) return false;
  if (resp[0] != address || resp[1] != 0x03) return false;   // also rejects exceptions
  if (resp[2] != (uint8_t)(count * 2)) return false;
  if (len < (size_t)(resp[2] + 5)) return false;
  uint16_t crcRx = (uint16_t)(resp[len - 2] | (resp[len - 1] << 8));
  if (crcRx != (uint16_t)crc16(resp, len - 2)) return false;

  for (uint8_t i = 0; i < count; i++) {
    out[i] = (uint16_t)((uint16_t)resp[3 + i * 2] << 8 | resp[4 + i * 2]);
  }
  return true;
}

const char *lastFrameText() { return s_frameText; }

}  // namespace modbus
