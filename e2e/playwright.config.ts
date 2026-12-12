import { defineConfig, devices } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:5173";

/**
 * Playwright configuration.
 *
 * Projects:
 * - `e2e`         deterministic flows with every API call served from recorded
 *                 fixtures. This is the default run and the one CI uses.
 * - `responsive`  the same app driven at phone and tablet widths.
 * - `live`        a small smoke suite against the real backend and real
 *                 providers. Excluded by default; a pass here is the only
 *                 evidence of external API compatibility.
 */
export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Each test renders a real WebGL map through SwiftShader software
  // rasterisation. Running many at once starves them of CPU and produces
  // timeout flakes that say nothing about the application, so concurrency is
  // deliberately capped.
  workers: process.env.CI ? 1 : 2,
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }]]
    : [["list"]],
  // Generous, because each test boots a real WebGL map under software
  // rasterisation and the dev server compiles on first request.
  timeout: 90_000,
  expect: { timeout: 15_000 },

  use: {
    baseURL: BASE_URL,
    navigationTimeout: 45_000,
    actionTimeout: 20_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    // WebGL is required by MapLibre and deck.gl; headless Chromium needs to be
    // told to use its software renderer.
    launchOptions: {
      args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
      ],
    },
  },

  projects: [
    {
      name: "e2e",
      // Serial for the same reason as the other projects: every test drives a
      // real WebGL map through software rasterisation, and running them
      // concurrently produces timeout flakes that say nothing about the app.
      fullyParallel: false,
      testMatch: /.*\.spec\.ts/,
      testIgnore: [
        /live\.spec\.ts/,
        /responsive\.spec\.ts/,
        /screenshots\.spec\.ts/,
        /simulation\.spec\.ts/,
      ],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "responsive",
      testMatch: /responsive\.spec\.ts/,
      // Each case resizes the viewport and re-renders the map; running them
      // concurrently only starves the software renderer.
      fullyParallel: false,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "screenshots",
      testMatch: /screenshots\.spec\.ts/,
      fullyParallel: false,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "simulation",
      testMatch: /simulation\.spec\.ts/,
      // Each test loads a real GLB through three.js and renders it with the
      // software rasteriser; running them concurrently only starves it.
      fullyParallel: false,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
      // Parsing and merging the model under SwiftShader is slow.
      timeout: 180_000,
    },
    {
      name: "live",
      testMatch: /live\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],

  webServer: process.env.E2E_NO_SERVER
    ? undefined
    : {
        command: "npm run dev",
        cwd: "../frontend",
        url: BASE_URL,
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
