// nina-car's tests (README.md). Two projects:
//   car   nina-car, the car build, as the IVX System UI runs it: the contract ivx.persona/1 on its stdin/stdout, end to
//         end against the binary (tests/car/ivx.spec.mjs), and its installed layout and manifest as the IVX launcher
//         accepts them (tests/car/layout.spec.mjs, with NINA_CAR_STAGE). gRPC only: no HTTP of hers.
//   qt    her Qt view, the desktop build (nina-qt), driven through its test probe on her panel's gRPC (panel-bridge in
//         front of the fake panel: tests/qt/qt.mjs). From nina-testing 4b3189c (2026-12-22).
// Next: her car core (nina-car's own, on nina-core, gRPC only) with a fake vehicle feed, and the car panel's items.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  timeout: 20_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  globalSetup: "./global-setup.mjs",
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
    launchOptions: { args: ["--mute-audio", "--disable-lcd-text"] },
    screenshot: "only-on-failure",
    locale: "en-GB",
    timezoneId: "Europe/Berlin",
  },
  projects: [
    { name: "car", testMatch: /tests\/car\/[^/]+\.spec\.mjs$/ },
    { name: "qt", testMatch: /tests\/qt\/[^/]+\.spec\.mjs$/, use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
  ],
});
