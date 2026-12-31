import { render } from "preact";
import App from "./App";
import { AuthProvider } from "./lib/auth";
import { Toaster } from "./components/ui/sonner";
import "./index.css";

// The controller serves a single-page app, so `base: "./"` in vite.config keeps
// every asset path relative to wherever the device is reached from.
render(
  <AuthProvider>
    <App />
    <Toaster />
  </AuthProvider>,
  document.getElementById("root")!
);
