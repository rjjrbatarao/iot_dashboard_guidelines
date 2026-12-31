#ifndef DISPLAY_SERVICE_H
#define DISPLAY_SERVICE_H

#include <Arduino.h>
#include "app_types.h"

// ---------------------------------------------------------------------------
//  RS485 LED digit panels (LED-485-034R, 4 digits).
//
//  Three panels sit on the SAME bus as the temperature/humidity sensors, so
//  they share UART1, the baud rate and the DE pin with them. That is safe
//  because everything runs on one thread: control::loop() blocks through each
//  sensor transaction and returns before display::loop() is called, so two
//  Modbus masters can never talk at once.
//
//  The cost is that a panel write blocks the main loop for one transaction
//  (~10-20 ms at 9600 baud). display::loop() therefore writes at most ONE panel
//  per pass and is rate-limited, so the HTTP server and the relay driver keep
//  their latency.
//
//  Values are rendered into a transport-independent form first
//  (DisplayValue = scaled integer + decimal-point count), because the panels
//  accept either an ASCII-per-digit write or a packed numeric write depending
//  on firmware revision. See the REGISTER MAP block in display_service.cpp.
// ---------------------------------------------------------------------------

namespace display {

// Longest string this module can emit: "-99.9" plus the NUL.
#define DISPLAY_TEXT_MAX 8

// Scaled integer plus where the decimal point goes. Transport-independent, so
// the same value can be emitted as ASCII digits or as a packed register write.
struct DisplayValue {
  int32_t raw;      // value * 10^dp
  uint8_t dp;       // decimal places, 0..2
  bool    valid;    // false -> caller should show a fault pattern
};

// ---- rendering (pure, no I/O) --------------------------------------------
DisplayValue renderTemperature(float celsius);
DisplayValue renderHumidity(float rh);
DisplayValue renderSetpoint(float setpoint);
DisplayValue renderRelayCount(uint8_t count);

// Pick the right renderer for a panel's configured content.
DisplayValue renderFor(uint8_t content, uint8_t zoneIndex);

// Resolve the zone a panel should read from. An explicit per-panel selection
// wins when its zone is enabled. Otherwise temperature/humidity panels use
// their matching zone when it exists; with fewer zones than panels they fall
// back to the selected setpoint zone, then the first enabled zone. Automatic
// setpoint panels use the global setpoint zone. The returned index is zero-based.
uint8_t sourceZone(uint8_t content, uint8_t panelIndex);

// Render into the ASCII string that goes out on the wire, e.g. "24.5", "-10.1",
// "----". A '.' character sets the decimal-point LED of the digit before it, so
// it does not consume a digit position. The result is at most
// DISPLAY_TEXT_MAX-1 characters and is always NUL terminated.
void formatAscii(const DisplayValue &v, char *out, size_t outLen);

// The same string, padded with spaces to an even byte count - Modbus registers
// are 16-bit, so the payload length must be even.
uint8_t formatAsciiPadded(const DisplayValue &v, uint8_t *out, size_t outLen);

// ---- lifecycle ------------------------------------------------------------
void begin();
void loop();                 // rate-limited; writes at most one panel per pass
void applyConfig();          // re-read settings after a change

// Force every enabled panel to be rewritten on the next passes.
void requestRefresh();

// Write one panel immediately (used by the "test panel" button).
bool testPanel(uint8_t index, const char *pattern);

// ---- panel provisioning ---------------------------------------------------
//
// Every panel leaves the factory at address 0x01, which is also the sensor's
// default address, so a fresh panel never answers the configured 0x02/0x03/0x04.
// These two calls let the dashboard find and re-address a panel over the bus.
//
// IMPORTANT: a write to the address register changes EVERY panel currently
// sitting on the bus at `from`. Provision one panel at a time - power only the
// panel you are assigning, or use the front-panel buttons instead.

// Read the read-only model / hardware / software registers (0x0006..0x0008) to
// prove a panel answers at `address`. Returns false when nothing replied.
bool probe(uint8_t address, uint16_t &model, uint16_t &hwVer, uint16_t &swVer);

// Re-address the panel currently answering at `from` to `to` (1..254).
// The new address is saved in the panel's flash and survives a power cycle.
bool setAddress(uint8_t from, uint8_t to);

// ---- diagnostics ----------------------------------------------------------
bool     enabled();
uint8_t  panelCount();
const char *lastError();
uint32_t writeCount();
uint32_t failCount();

}  // namespace display

#endif  // DISPLAY_SERVICE_H
