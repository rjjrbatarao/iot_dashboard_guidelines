#ifndef WEB_API_H
#define WEB_API_H

#include <Arduino.h>
#include <WebServer.h>
#include <DNSServer.h>
#include "app_types.h"

// ---------------------------------------------------------------------------
//  HTTP surface for the embedded shadcn/ui dashboard.
//
//    GET  /                      SPA shell (gzip'd, served from PROGMEM)
//    GET  /assets/*              gzip'd JS / CSS
//
//    POST /api/login             {username,password} -> {token,...}
//    POST /api/logout
//    GET  /api/session           who am I
//    GET  /api/status            full live snapshot (the polling endpoint)
//    GET  /api/settings          editable configuration
//    POST /api/settings          partial update of the configuration
//    GET  /api/zones             zone list
//    POST /api/zones/add         {address,zone,setpoint,hysteresis,relay,enabled}
//    POST /api/zones/update      {index,...}
//    POST /api/zones/delete      {index}
//    POST /api/zones/address     {index,address}  -> Modbus 0x06 write to sensor
//    POST /api/relays            {index,mode:"auto|on|off"} or {index,auto:bool}
//    POST /api/time/sync         NTP now -> DS3231
//    POST /api/time/set          {epoch} or {iso}
//    POST /api/buzzer/test
//    GET  /api/displays          LED panel config + the exact text being sent
//    POST /api/displays          {count,setpointZone,refreshSec,displays:[...]}
//    POST /api/displays/test     {index,pattern} - write a test string to one panel
//    POST /api/ota               multipart "firmware" = .ino.bin, streamed to flash
//    GET  /api/ota/info          running/next OTA slot + free sketch space
//    POST /api/refresh           force a full sensor sweep
//    POST /api/reboot
//    POST /api/factory-reset
//    GET  /api/diagnostics       last Modbus frame + subsystem health
// ---------------------------------------------------------------------------

extern WebServer g_server;
extern DNSServer g_dns;

namespace webapi {

void begin();          // register routes + start the HTTP server
void loop();           // handleClient + DNS + deferred actions

bool authorized();     // true when the request carries a valid session token
void invalidateAllSessions();

// deferred work (cannot run inside an HTTP handler safely)
void requestReboot();
void requestFactoryReset();

}  // namespace webapi

#endif  // WEB_API_H
