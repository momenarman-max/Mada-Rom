import { defineConfig } from "@playwright/test";
const port = 3347;
const url = "http://127.0.0.1:" + port;
export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: ".tools/browser-results",
  timeout: 60000,
  expect: { timeout: 10000 },
  workers: 2,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: ".tools/browser-results.json" }]],
  use: {
    baseURL: url,
    locale: "en-US",
    viewport: { width: 1280, height: 840 },
    screenshot: "off",
    video: "off",
    trace: "off",
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        launchOptions: {
          args: [
            "--enable-unsafe-swiftshader",
            "--autoplay-policy=no-user-gesture-required",
          ],
        },
      },
    },
    {
      name: "mobile-chromium",
      use: {
        browserName: "chromium",
        isMobile: true,
        hasTouch: true,
        viewport: { width: 390, height: 844 },
        launchOptions: {
          args: [
            "--enable-unsafe-swiftshader",
            "--autoplay-policy=no-user-gesture-required",
          ],
        },
      },
    },
    { name: "firefox", use: { browserName: "firefox" } },
    {
      name: "webkit",
      use: {
        browserName: "webkit",
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    cwd: process.env.MADA_TEST_ROOT || process.cwd(),
    command:
      "node node_modules/next/dist/bin/next start -H 127.0.0.1 -p " + port,
    url: url + "/api/clinic",
    reuseExistingServer: false,
    timeout: 60000,
    env: {
      DATABASE_URL: "",
      ROM_SQLITE_PATH: ":memory:",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
