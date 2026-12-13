import { defineConfig } from "@playwright/test";

// Проверки готовой сборки: сначала `npm run build`, потом `npm test`.
// Нужен установленный Google Chrome. Другую сборку можно проверить так: LIRA_OUT=путь npm test.
const PORT = 4180;

export default defineConfig({
  testDir: "tests",
  timeout: 90_000,
  workers: 2,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: "chrome",
    serviceWorkers: "block",
    actionTimeout: 10_000,
    launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
  },
  projects: [
    { name: "pc", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  webServer: { command: `node tests/server.mjs ${PORT}`, port: PORT, reuseExistingServer: false },
});
