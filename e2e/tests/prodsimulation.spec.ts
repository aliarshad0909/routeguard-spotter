/**
 * Production verification and documentation capture.
 *
 * Runs against the deployed application in a fresh browser context with no
 * stored credentials, so it also demonstrates signed-out public access.
 * Everything on screen comes from live TomTom routing and live Open-Meteo
 * forecasts.
 *
 * Not part of any default run - invoked explicitly during release.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const SITE = "https://routeguard-spotter.vercel.app";
const docsDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "docs",
  "screenshots",
);

test.use({ storageState: { cookies: [], origins: [] } });

async function planChicagoIndianapolis(page: import("@playwright/test").Page) {
  const origin = page.getByLabel("Origin", { exact: true });
  await origin.click();
  await origin.fill("Chicago");
  const originList = page.getByRole("listbox", { name: "Origin suggestions" });
  await originList.waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1200);
  await originList.getByRole("option").first().click();

  const destination = page.getByLabel("Destination", { exact: true });
  await destination.click();
  await destination.fill("Indianapolis");
  const destList = page.getByRole("listbox", { name: "Destination suggestions" });
  await destList.waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1200);
  await destList.getByRole("option").first().click();

  await page.getByRole("button", { name: /compare routes/i }).click();
  await expect(page.getByText(/routes compared/i)).toBeVisible({ timeout: 120_000 });
}

test("production: desktop journey and documentation capture", async ({ page }) => {
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`PAGEERROR ${error.message}`));
  page.on("response", (response) => {
    if (response.status() >= 400) failedRequests.push(`${response.status()} ${response.url()}`);
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(SITE, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(5000);

  // Signed-out public access: the app itself renders, with no Vercel login wall.
  await expect(page.getByRole("button", { name: /compare routes/i })).toBeVisible();
  expect(page.url()).toContain("routeguard-spotter.vercel.app");

  await planChicagoIndianapolis(page);
  await page.waitForTimeout(6000);
  await page.screenshot({ path: path.join(docsDir, "01-trip-planner.png") });

  // Live routing actually ran.
  await expect(page.getByText("Live data")).toBeVisible();

  // Route comparison: focus the ranked cards.
  await page.screenshot({
    path: path.join(docsDir, "02-route-comparison.png"),
    clip: { x: 0, y: 560, width: 384, height: 340 },
  });

  // Heatmap + timeline, scrubbed forward so the forecast layer differs from
  // the planner shot above.
  const slider = page.getByRole("slider").first();
  if (await slider.count()) {
    await slider.focus();
    for (let step = 0; step < 14; step += 1) await slider.press("ArrowRight");
    await page.waitForTimeout(2500);
  }
  await page.screenshot({ path: path.join(docsDir, "03-weather-heatmap.png") });

  // Checkpoint popup. `window.__rgMap` is exposed only in development builds,
  // so the checkpoint is reached by clicking the canvas directly. Checkpoints
  // sit along the selected route; these offsets walk down it until a popup
  // opens.
  const canvas = page.locator("canvas.maplibregl-canvas").first();
  const box = await canvas.boundingBox();
  let popupOpen = false;
  if (box) {
    const candidates: Array<[number, number]> = [
      [0.41, 0.26], [0.42, 0.37], [0.46, 0.47],
      [0.51, 0.57], [0.57, 0.66], [0.62, 0.72],
    ];
    for (const [fx, fy] of candidates) {
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      await page.waitForTimeout(1200);
      if (await page.locator(".maplibregl-popup").count()) {
        popupOpen = true;
        break;
      }
    }
  }
  if (popupOpen) {
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(docsDir, "04-checkpoint-details.png") });
  }
  console.log("### CHECKPOINT POPUP CAPTURED:", popupOpen);

  // 3D simulation on production.
  await page.getByRole("button", { name: "Start trip simulation" }).click();
  const panel = page.getByRole("region", { name: "Trip simulation" });
  await expect(panel).toBeVisible({ timeout: 120_000 });
  await panel.getByRole("button", { name: "Play simulation" }).click();
  await page.waitForTimeout(8000);
  await page.screenshot({ path: path.join(docsDir, "05-trip-simulation.png") });

  console.log("### CONSOLE ERRORS:", JSON.stringify(consoleErrors.slice(0, 10)));
  console.log("### FAILED REQUESTS:", JSON.stringify(failedRequests.slice(0, 10)));
});

test("production: mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(SITE, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(5000);
  await planChicagoIndianapolis(page);
  await page.waitForTimeout(6000);
  await page.screenshot({ path: path.join(docsDir, "06-mobile-experience.png") });

  // No horizontal overflow on a phone.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
