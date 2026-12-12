import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  mockApi,
  planATrip,
  test,
  TRIP_PLAN_ADVERSE,
  waitForMap,
} from "./fixtures";

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, "..", "..", "screenshots");

const VIEWPORTS = [
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1280x800", width: 1280, height: 800 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "390x844", width: 390, height: 844 },
  { name: "360x800", width: 360, height: 800 },
];

/**
 * Visual QA capture.
 *
 * Not an assertion suite - this exists so the layout can be reviewed at every
 * supported width. Run with `npm run screenshots`.
 */
test.describe("visual capture", () => {
  for (const viewport of VIEWPORTS) {
    test(`captures ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await mockApi(page);
      await page.goto("/");
      await waitForMap(page);
      await page.screenshot({
        path: path.join(outDir, `empty-${viewport.name}.png`),
      });

      await planATrip(page);
      await waitForMap(page);
      await page.waitForTimeout(1200);
      await page.screenshot({
        path: path.join(outDir, `planned-${viewport.name}.png`),
      });
    });
  }
});

/**
 * Marker and indicator capture.
 *
 * The calm recorded fixture shows almost no weather indicators, so this uses
 * the adverse-weather fixture to review the custom SVG icons: origin and
 * destination pins, the three weather glyphs and the severe warning, and
 * whether they collide or clutter the corridor at different zoom levels.
 */
test.describe("map icons", () => {
  for (const viewport of [
    { name: "1440x900", width: 1440, height: 900 },
    { name: "390x844", width: 390, height: 844 },
  ]) {
    test(`captures icons at ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await mockApi(page, { plan: TRIP_PLAN_ADVERSE });
      await page.goto("/");
      await waitForMap(page);
      await planATrip(page);
      await waitForMap(page);
      await page.waitForTimeout(1500);

      await page.screenshot({
        path: path.join(outDir, `icons-fitted-${viewport.name}.png`),
      });

      // Zoomed in: indicators should separate and stay legible.
      await page.evaluate(() => {
        const map = (window as never as { __rgMap?: any }).__rgMap;
        map?.zoomTo(8, { duration: 0 });
      });
      await page.waitForTimeout(1200);
      await page.screenshot({
        path: path.join(outDir, `icons-zoom8-${viewport.name}.png`),
      });

      // Zoomed out: collision detection should thin them rather than pile up.
      await page.evaluate(() => {
        const map = (window as never as { __rgMap?: any }).__rgMap;
        map?.zoomTo(4.5, { duration: 0 });
      });
      await page.waitForTimeout(1200);
      await page.screenshot({
        path: path.join(outDir, `icons-zoom4-${viewport.name}.png`),
      });
    });
  }
});
