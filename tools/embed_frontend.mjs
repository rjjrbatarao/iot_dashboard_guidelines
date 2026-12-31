#!/usr/bin/env node
// ---------------------------------------------------------------------------
//  embed_frontend.mjs
//
//  Walks dashboard/dist/, gzip-compresses every asset and writes
//  frontend_data.h so the ESP32 can serve the whole Preact dashboard straight
//  out of flash.
//
//  Two things keep the generated header small:
//
//   1. gzip        - the browser inflates `Content-Encoding: gzip` natively, so
//                    the device stores ~3.8x less and never needs a decompressor.
//   2. base64      - the payload is stored as C string literals rather than hex
//                    byte arrays. Hex costs 6 source chars per payload byte
//                    ("0xNN, "); base64 costs 1.37. On a 50 KB payload that is
//                    the difference between a ~1 MB and a ~70 KB header.
//
//  Each asset also gets an FNV-1a ETag so repeat visits answer 304 Not Modified
//  instead of re-streaming the bundle over Wi-Fi.
//
//  Usage:  node tools/embed_frontend.mjs [--raw] [--quiet]
//            --raw    store assets uncompressed (bigger; disables gzip)
// ---------------------------------------------------------------------------

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { join, relative, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dashboard", "dist");
const OUT = join(ROOT, "frontend_data.h");

const args = process.argv.slice(2);
const RAW = args.includes("--raw");
const QUIET = args.includes("--quiet");

const LINE = 100; // base64 chars per C string literal

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".txt": "text/plain; charset=utf-8",
};

function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, base, out);
    else out.push({ full, rel: "/" + relative(base, full).split("\\").join("/"), size: st.size });
  }
  return out;
}

/** FNV-1a 32-bit - tiny to recompute on the device if we ever need to. */
function fnv1a(buf) {
  let h = 0x811c9dc5;
  for (let i = 0; i < buf.length; i++) {
    h ^= buf[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function ident(rel, index) {
  return "A_" + index + "_" + rel.replace(/[^a-zA-Z0-9]/g, "_");
}

/** Emit the payload as concatenated C string literals (base64 needs no escaping). */
function emitBase64(name, b64) {
  const lines = [];
  for (let i = 0; i < b64.length; i += LINE) lines.push('  "' + b64.slice(i, i + LINE) + '"');
  return `static const char ${name}[] PROGMEM =\n${lines.join("\n")};\n`;
}

if (!existsSync(DIST)) {
  console.error(`\n  ${DIST} not found.\n  Run:  cd dashboard && npm install && npm run build\n`);
  process.exit(1);
}

const files = walk(DIST);
if (!files.length) {
  console.error(`\n  ${DIST} is empty - build the dashboard first.\n`);
  process.exit(1);
}

let src =
`// ---------------------------------------------------------------------------
//  GENERATED FILE - do not edit by hand.
//
//  Source      : dashboard/dist/
//  Generated   : ${new Date().toISOString()}
//  Assets      : ${files.length}
//  Compression : ${RAW ? "none (raw)" : "gzip - served as Content-Encoding: gzip"}
//  Encoding    : base64 in C string literals (~1.37 source chars per byte,
//                versus ~6 for a hex byte array)
//
//  Regenerate with:  cd dashboard && npm run build && node ../tools/embed_frontend.mjs
// ---------------------------------------------------------------------------
#pragma once
#include <stdint.h>
#include <stddef.h>

struct WebAsset {
  const char    *path;    // request path, e.g. "/assets/app.js"
  const char    *type;    // MIME type
  const char    *b64;     // base64 of the payload, stored in flash
  uint32_t       b64Len;  // strlen(b64)
  uint32_t       rawLen;  // decoded payload size == HTTP Content-Length
  uint32_t       etag;    // FNV-1a 32 of the payload, used for 304 responses
  bool           gz;      // true when the payload is gzip compressed
};

`;

const table = [];
let rawTotal = 0;
let storedTotal = 0;

files.forEach((f, i) => {
  const ext = extname(f.rel).toLowerCase();
  const type = MIME[ext] ?? "application/octet-stream";
  const raw = readFileSync(f.full);
  const payload = RAW ? raw : gzipSync(raw, { level: 9 });
  const b64 = payload.toString("base64");
  const name = ident(f.rel, i);
  const etag = fnv1a(payload);

  rawTotal += raw.length;
  storedTotal += payload.length;

  src += `// ${f.rel}  raw=${raw.length}  stored=${payload.length}  etag="${etag.toString(16).padStart(8, "0")}"\n`;
  src += emitBase64(name, b64);
  src += "\n";

  table.push(
    `  { "${f.rel}", "${type}", ${name}, (uint32_t)sizeof(${name}) - 1, ${payload.length}u, 0x${etag.toString(16).padStart(8, "0")}u, ${RAW ? "false" : "true"} }`
  );
});

src += `static const WebAsset WEB_ASSETS[] = {\n${table.join(",\n")}\n};\n\n`;
src += `inline const WebAsset *webAssets()      { return WEB_ASSETS; }\n`;
src += `inline size_t          webAssetCount() { return sizeof(WEB_ASSETS) / sizeof(WEB_ASSETS[0]); }\n`;

writeFileSync(OUT, src);

// ---------------------------------------------------------------------------
//  Self-check: re-read what we just wrote and decode it the way the firmware
//  will. A bug in the string-literal splitting, the escaping or the base64
//  would otherwise only show up as a corrupt page in a browser.
// ---------------------------------------------------------------------------
function verify() {
  const onDisk = readFileSync(OUT, "utf8");
  const table = onDisk.slice(onDisk.indexOf("static const WebAsset WEB_ASSETS[]"));
  const rows = [
    ...table.matchAll(
      /\{\s*"([^"]+)",\s*"[^"]*",\s*(\w+),\s*\(uint32_t\)sizeof\(\2\) - 1,\s*(\d+)u,\s*0x([0-9a-f]{8})u,\s*(true|false)\s*\}/g
    ),
  ];
  if (rows.length !== files.length) {
    throw new Error(`self-check: table lists ${rows.length} rows, expected ${files.length}`);
  }

  for (const r of rows) {
    const [path, name, declaredRawLen, declaredEtag, gz] = [
      r[1], r[2], Number(r[3]), parseInt(r[4], 16), r[5] === "true",
    ];
    const at = onDisk.indexOf(`static const char ${name}[] PROGMEM =`);
    if (at < 0) throw new Error(`self-check: no literal emitted for ${name}`);
    const block = onDisk.slice(at, onDisk.indexOf(";", at));
    const b64 = (block.match(/"((?:[^"\\]|\\.)*)"/g) || []).map((x) => x.slice(1, -1)).join("");

    // The C side computes b64Len as sizeof(literal) - 1, which is exactly the
    // character count of the concatenated literal - so it must be valid base64.
    if (b64.length % 4 !== 0) throw new Error(`self-check: ${path} b64 length ${b64.length} is not a multiple of 4`);

    const payload = Buffer.from(b64, "base64");
    let body;
    try {
      body = gz ? gunzipSync(payload) : payload;
    } catch (e) {
      throw new Error(`self-check: ${path} payload does not inflate (${e.message})`);
    }
    const expect = readFileSync(join(DIST, path.slice(1)));

    // Content-Length the device will advertise must be the decoded payload size.
    if (payload.length !== declaredRawLen) {
      throw new Error(`self-check: ${path} rawLen ${declaredRawLen} != decoded ${payload.length}`);
    }
    if (fnv1a(payload) !== declaredEtag) throw new Error(`self-check: ${path} ETag mismatch`);
    if (!body.equals(expect)) throw new Error(`self-check: ${path} does not decode to the dist file`);
  }
  return rows.length;
}

const kb = (n) => (n / 1024).toFixed(1) + " KB";
if (!QUIET) {
  console.log(`\n  embedded ${files.length} asset(s) into frontend_data.h`);
  console.log(`    raw    : ${kb(rawTotal)}`);
  console.log(`    stored : ${kb(storedTotal)}${RAW ? "" : `  (${(100 - (storedTotal / rawTotal) * 100).toFixed(1)}% smaller than raw)`}`);
  console.log(`    header : ${kb(Buffer.byteLength(src))}  (base64, ${(Buffer.byteLength(src) / storedTotal).toFixed(2)}x overhead)`);
  console.log(`    verify : ${verify()} asset(s) re-decoded byte-exact from the written header`);
  console.log("");
}
