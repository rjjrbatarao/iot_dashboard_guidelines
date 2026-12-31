import path from "node:path";
import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// The firmware serves every asset from controller flash as a single-page app.
// Relative base paths keep the bundle working behind any captive-portal IP.
export default defineConfig({
  base: "./",
  plugins: [
    preact({
      // No React in this project: keep the alias table empty so nothing pulls
      // preact/compat in unless a dependency actually asks for "react".
      reactAliases: { react: "preact/compat", "react-dom": "preact/compat" },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2020",
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4096,
    // One predictable chunk per asset type: the controller streams one file at a
    // time and the embed script turns each file into its own PROGMEM blob.
    rollupOptions: {
      output: {
        entryFileNames: "assets/app.js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: (info) => {
          if (info.name.endsWith(".css")) return "assets/app.css";
          return "assets/[name][extname]";
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    // Local dev proxies API calls to the controller (override with ESP32_HOST).
    proxy: {
      "/api": {
        target: process.env.ESP32_HOST || "http://192.168.4.1",
        changeOrigin: true,
        ws: false,
      },
    },
  },
});
