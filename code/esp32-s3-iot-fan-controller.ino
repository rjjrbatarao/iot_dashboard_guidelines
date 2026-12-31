// ===========================================================================
//  ESP32-S3  IoT Fan / Relay Controller  +  embedded shadcn/ui dashboard
//
//  Target : esp32:esp32:esp32s3   (arduino-esp32 core 3.3.12)
//  Build  : arduino-cli compile --fqbn esp32:esp32:esp32s3 esp32-s3-iot-fan-controller
//  Flash  : arduino-cli upload  -p /dev/ttyUSB0 esp32-s3-iot-fan-controller
//
//  Wiring
//  ------
//    RS485 Modbus temp/humidity sensor   UART1  TX=17  RX=18   (9600 8N1, addr 1)
//    RS485 LED panels LED-485-034R       same bus, 4 digits, addr 10/11/12
//                                        (temp / humidity / setpoint)
//    DS3231 RTC                          I2C    SDA=8   SCL=9
//    Buzzer signal (+)                   GPIO 2
//    Buzzer negative (-) / return        GPIO 1, driven LOW
//    Relay 1..6 (fans)                          GPIO 21,14,13,12,11,10
//
//  Modbus map (vendor manual EN.pdf, section 5.4)
//  ------
//    0x0000  humidity    int16 / 10   read only
//    0x0001  temperature int16 / 10   read only  (two's complement below zero)
//    0x0100  sensor address           (function 0x06)
//    0x0101  sensor baud code         (function 0x06, 0=2400 1=4800 2=9600)
// ===========================================================================

#include "app_config.h"
#include "app_types.h"
#include "app_settings.h"
#include "gpio_config.h"
#include "rtc_clock.h"
#include "time_service.h"
#include "modbus_sensor.h"
#include "relay_driver.h"
#include "buzzer.h"
#include "control_engine.h"
#include "display_service.h"
#include "wifi_manager.h"
#include "web_api.h"

static uint32_t s_lastLogMs = 0;

// ---------------------------------------------------------------------------

void printBanner() {
  Serial.println();
  Serial.println(F("====================================================="));
  Serial.printf ("  %s  v%s\n", FW_NAME, FW_VERSION);
  Serial.printf ("  build %s\n", FW_BUILD);
  Serial.printf ("  chip  %s rev %u, %u cores @ %u MHz\n",
                 "Controller", (unsigned)ESP.getChipRevision(),
                 (unsigned)ESP.getChipCores(), (unsigned)ESP.getCpuFreqMHz());
  Serial.printf ("  flash %u MB, sketch %u B, free %u B\n",
                 (unsigned)(ESP.getFlashChipSize() / (1024 * 1024)),
                 (unsigned)ESP.getSketchSize(), (unsigned)ESP.getFreeSketchSpace());
  Serial.println(F("====================================================="));
  Serial.printf ("  RS485  TX=%d RX=%d @ %lu %u%c%u\n", g_gpioPinsActive.rs485Tx, g_gpioPinsActive.rs485Rx,
                 (unsigned long)g_cfg.modbusBaud, g_cfg.modbusDataBits,
                 g_cfg.modbusParity == 0 ? 'N' : g_cfg.modbusParity == 1 ? 'E' : 'O',
                 g_cfg.modbusStopBits);
  Serial.printf ("  I2C    SDA=%d SCL=%d   buzzer signal=%d negative=%d (LOW)\n",
                 g_gpioPinsActive.i2cSda, g_gpioPinsActive.i2cScl, g_gpioPinsActive.buzzer, g_gpioPinsActive.buzzerNegative);
  Serial.printf ("  relays ");
  for (uint8_t i = 0; i < RELAY_COUNT; i++) Serial.printf("R%u=%u%s ", i + 1, relay::pinOf(i),
                                                          relay::activeHigh(i) ? "(H)" : "(L)");
  Serial.println();
  Serial.printf ("  control %s | zones %u | schedule %s %02u:%02u-%02u:%02u\n",
                 control::controlLabel(), g_cfg.zoneCount,
                 g_cfg.scheduleEnabled ? "on" : "off",
                 g_cfg.scheduleFromMin / 60, g_cfg.scheduleFromMin % 60,
                 g_cfg.scheduleToMin / 60, g_cfg.scheduleToMin % 60);
  Serial.println(F("====================================================="));
}

void printNetwork() {
  Serial.println(F("[net] ---------------------------------------------"));
  if (wifi::info.apActive)
    Serial.printf("[net] AP      \"%s\"  http://%s   (open the dashboard here)\n",
                  wifi::info.apSsid, wifi::apIp());
  else
    Serial.println(F("[net] AP      disabled"));
  if (wifi::info.staConnected)
    Serial.printf("[net] STA     \"%s\"  http://%s   rssi %ld dBm\n",
                  wifi::info.staSsid, wifi::staIp(), (long)wifi::rssi());
  else if (g_cfg.wifiMode != WIFI_AP_ONLY)
    Serial.printf("[net] STA     \"%s\"  not connected (%s)\n",
                  g_cfg.staSsid, wifi::info.status);
  Serial.printf("[net] login   %s / %s   (change it in Settings > Security)\n",
                g_cfg.adminUser, g_cfg.adminPass);
  Serial.println(F("[net] ---------------------------------------------"));
}

// ---------------------------------------------------------------------------

void setup() {
  Serial.begin(115200);
  delay(300);

  // 1. persisted configuration first - everything else reads from it
  settingsBegin();

  // 2. clock: DS3231 is the authority, NTP only refines it while online
  rtc::begin();
  timeclk::begin();

  // 3. outputs are driven to their safe state before anything can trigger them
  relay::begin();
  buzzer::begin();

  // 4. RS485 Modbus sensor bus
  modbus::begin(g_cfg.modbusBaud, g_cfg.modbusParity, g_cfg.modbusDataBits, g_cfg.modbusStopBits);

  // 5. control engine
  control::begin();

  // 5b. LED panels share the RS485 bus, so they must come after modbus::begin()
  //     and before the web layer (the dashboard configures them).
  display::begin();

  // 6. radio (STA / AP / fallback) - must come before the web server so the
  //    soft-AP interface exists when the DNS responder binds
  wifi::begin();

  // 7. HTTP API + embedded dashboard
  webapi::begin();

  printBanner();
  delay(400);
  printNetwork();

  // one sweep so the first dashboard load already has data
  control::forcePollAll();
  printNetwork();

  // Start the boot cue only after initialization and the first poll are done.
  // loop() then plays the remaining notes without blocking startup.
  buzzer::bootComplete();
}

void loop() {
  // Service buzzer phases before any blocking sensor or panel I/O so the
  // restart and boot cues keep their intended timing.
  buzzer::loop();

  // Order matters: the clock feeds the schedule, the schedule gates the
  // control engine, the engine drives the relays, the web layer reports all
  // of it. Every module is non-blocking.
  timeclk::loop();
  wifi::loop();
  control::loop();
  // Panels come after the sensor poll on purpose: control::loop() blocks through
  // one Modbus read per pass and returns before we get here, so the two never
  // share the bus at the same instant.
  display::loop();
  relay::loop();
  webapi::loop();

  // A fresh STA association means the internet is reachable -> pull NTP and
  // push it into the DS3231 so AP-only boots inherit correct time.
  if (wifi::consumeNtpRequest()) {
    Serial.println(F("[time] network up - syncing NTP -> DS3231"));
    timeclk::syncNow(true);
    char buf[32];
    timeclk::formatLocal(buf, sizeof(buf), "%Y-%m-%d %H:%M:%S");
    Serial.printf("[time] local now %s (%s)\n", buf, timeclk::sourceText());
    printNetwork();
  }

  // low-rate status line so a serial console can be used for debugging
  if (millis() - s_lastLogMs > 30000) {
    s_lastLogMs = millis();
    Serial.printf("[stat] up=%lus heap=%u psram=%u | time=%s(%s) | sta=%d ap=%d | alarms=%u relays=%u | %s\n",
                  (unsigned long)(millis() / 1000), (unsigned)ESP.getFreeHeap(), (unsigned)ESP.getFreePsram(),
                  timeclk::sourceText(), wifi::info.status,
                  wifi::info.staConnected, wifi::info.apActive,
                  (unsigned)control::alarmZoneCount(),
                  (unsigned)(relay::states[0].active + relay::states[1].active + relay::states[2].active +
                            relay::states[3].active + relay::states[4].active + relay::states[5].active),
                  modbus::lastFrameText());
  }

  delay(1);   // let the WiFi/Arduino background tasks breathe
}
