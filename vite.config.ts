import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 5183, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  // The engine of each system: WebView2 on Windows, and the WebKit of the oldest macOS in tauri.macos.conf.json.
  build: { target: ["chrome120", "safari16.4"] },
  test: { include: ["src/**/*.test.ts", "scripts/**/*.test.mjs"] },
});
