import path from "node:path";
import { fileURLToPath } from "node:url";

import { mockApi, planATrip, test, waitForMap } from "./fixtures";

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
