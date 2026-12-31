#ifndef APP_CONFIG_H
#define APP_CONFIG_H

// ---------------------------------------------------------------------------
//  ESP32-S3 IoT Fan / Relay Controller  --  hardware map & global constants
//  Target: esp32:esp32:esp32s3  (arduino-esp32 core 3.3.12)
// ---------------------------------------------------------------------------

#define FW_NAME            "Greenhouse Fan Controller"
// 1.1.0 - dashboard ported from React to Preact (bundle 163 KB -> 43 KB gzip)
// 1.2.0 - OTA firmware update over the admin UI; zones can drive several relays
// 1.3.0 - RS485 LED digit panels (temperature / humidity / setpoint)
// 1.3.1 - fixed Modbus reply-length detection (every 0x06/0x10 write echo was
//         truncated to 5 bytes, so panel writes always reported "no reply");
//         panel defaults 2/3/4 plus probe/re-address endpoints; settings saves
//         are verified and reported; relay GPIO level is readable from the API
// 1.3.2 - buzzer moved to GPIO 2; its negative terminal is GPIO 1, held LOW
// 1.3.3 - display panels fall back to an enabled zone when their matching
//         zone does not exist; temperature no longer depends on control mode
// 1.3.4 - per-panel persistent zone selectors and a layperson-friendly update page
// 1.3.5 - distinct restarting and boot-complete buzzer cues
// 1.3.6 - persistent GPIO pin assignments, separate from relay polarity
// 1.3.7 - greenhouse dashboard branding and GH-FanCtrl AP default
#define FW_VERSION         "1.3.7"
#define FW_BUILD           __DATE__ " " __TIME__

// ------------------------------- RS485 / Modbus ----------------------------
// Factory defaults. Runtime assignments can be changed in Settings -> Pins
// and are stored in the separate gpioPins NVS record.
// Modbus-RTU air temperature + humidity sensor (see EN.pdf):
//   * 9600 8N1, slave address 1 (1..251)
//   * function 0x03, register 0x0000 = humidity, 0x0001 = temperature
//   * both are int16 scaled by 10  (0x0092 -> 14.6 %RH, 0xFF9B -> -10.1 C)
#define PIN_RS485_TX       17
#define PIN_RS485_RX       18
#define RS485_UART_NUM     1
#define PIN_RS485_DE       (-1)   // factory default: -1 = not used; configurable in Settings -> Pins

// ------------------------------- DS3231 RTC --------------------------------
#define PIN_I2C_SDA        8
#define PIN_I2C_SCL        9
#define I2C_CLOCK_HZ       100000

// ------------------------------- Buzzer ------------------------------------
// Two-wire buzzer: GPIO 2 is the signal/positive terminal and GPIO 1 is the
// negative terminal. GPIO 1 must be driven LOW to complete the circuit; it is
// not left floating. The default ESP32-S3 console UART uses GPIO 43/44, so
// these assignments do not conflict with the default Serial port.
#define PIN_BUZZER         2
#define PIN_BUZZER_NEG     1
#define BUZZER_DEFAULT_FREQ 2700   // Hz, passive piezo

// ------------------------------- Relays ------------------------------------
// Relays drive the ventilation fans.
#define RELAY_COUNT        6
static const uint8_t PIN_RELAY[RELAY_COUNT] = { 21, 14, 13, 12, 11, 10 };

// ------------------------------- Limits ------------------------------------
#define MAX_ZONES          16

// RS485 LED digit panels (LED-485-034R) sharing the sensor bus.
#define MAX_DISPLAYS       4
#define DISPLAY_DIGITS     4        // character positions on each panel
#define DISPLAY_REFRESH_SEC 3       // how often every panel is rewritten
// Factory address of every panel is 0x01, which is also the sensor's default.
// The panels therefore have to be re-addressed (front-panel buttons, or the
// firmware's /api/displays/address endpoint) to 0x02, 0x03, 0x04 before they
// will answer. These are the defaults written into a fresh configuration.
#define DEFAULT_DISPLAY_ADDR_BASE  0x02
// 0xFF means "Automatic": retain the legacy panel-index/global-setpoint
// fallback. Other values are zero-based configured zone indices.
#define DISPLAY_ZONE_AUTO  0xFF
#define MAX_NAME_LEN       24
#define MAX_SSID_LEN       32
#define MAX_PASS_LEN       63
#define MAX_NTP_LEN        47

#define DEFAULT_STA_RETRY_MIN   5
#define DEFAULT_POLL_MS         2000
#define DEFAULT_RUN_SEC         300
#define DEFAULT_REARM_SEC       10
#define DEFAULT_SCHED_FROM      (6 * 60)    // 06:00
#define DEFAULT_SCHED_TO        (20 * 60)   // 20:00

// ------------------------------- Web / auth --------------------------------
#define HTTP_PORT          80
#define DNS_PORT           53
#define SESSION_TTL_SEC    43200            // 12 h
#define MAX_SESSIONS       4

// ------------------------------- NVS ---------------------------------------
#define NVS_NAMESPACE      "iotfan"
#define NVS_KEY_CFG        "cfg"

#endif  // APP_CONFIG_H
