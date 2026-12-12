import { expect, test } from "@playwright/test";

import { mockApi, planATrip, waitForMap } from "./fixtures";

/**
 * Trip simulation (3D) behaviour.
 *
 * These run against the real WebGL path under SwiftShader, so they verify the
 * layer actually initialises rather than merely that a button toggles.
 */
test.describe("trip simulation", () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await waitForMap(page);
  });

  test("does not download three.js until simulation is requested", async ({
    page,
  }) => {
    const threeRequests: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (/three|GLTFLoader|BufferGeometryUtils/i.test(url)) threeRequests.push(url);
    });

    await planATrip(page);
    await waitForMap(page);
    await page.waitForTimeout(1500);

    // The 2D experience is the default and must not pay for the 3D chunk.
    expect(threeRequests).toHaveLength(0);

    await page.getByRole("button", { name: "Start trip simulation" }).click();
    await expect(page.getByRole("region", { name: "Trip simulation" })).toBeVisible({
      timeout: 60_000,
    });

    expect(threeRequests.length).toBeGreaterThan(0);
  });

  test("enters, plays, pauses and exits cleanly", async ({ page }) => {
    await planATrip(page);
    await waitForMap(page);

    await page.getByRole("button", { name: "Start trip simulation" }).click();

    const panel = page.getByRole("region", { name: "Trip simulation" });
    await expect(panel).toBeVisible({ timeout: 60_000 });

    // The 3D layer must actually be on the map, not just the panel on screen.
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            Boolean((window as never as { __rgMap?: any }).__rgMap?.getLayer("rg-truck-3d")),
          ),
        { timeout: 30_000 },
      )
      .toBe(true);

    const progress = panel.getByRole("progressbar", { name: "Journey progress" });
    await expect(progress).toHaveAttribute("aria-valuenow", "0");

    await panel.getByRole("button", { name: "Play simulation" }).click();
    // Progress must actually advance.
    await expect
      .poll(
        async () => Number(await progress.getAttribute("aria-valuenow")),
        { timeout: 30_000 },
      )
      .toBeGreaterThan(0);

    await panel.getByRole("button", { name: "Pause simulation" }).click();
    const paused = Number(await progress.getAttribute("aria-valuenow"));
    await page.waitForTimeout(1500);
    const stillPaused = Number(await progress.getAttribute("aria-valuenow"));
    expect(stillPaused).toBe(paused);

    await panel.getByRole("button", { name: "Exit simulation" }).click();
    await expect(panel).toBeHidden();
  });

  test("restart returns the journey to the start", async ({ page }) => {
    await planATrip(page);
    await waitForMap(page);
    await page.getByRole("button", { name: "Start trip simulation" }).click();

    const panel = page.getByRole("region", { name: "Trip simulation" });
    await expect(panel).toBeVisible({ timeout: 60_000 });
    const progress = panel.getByRole("progressbar", { name: "Journey progress" });

    await panel.getByRole("button", { name: "Play simulation" }).click();
    await expect
      .poll(async () => Number(await progress.getAttribute("aria-valuenow")), {
        timeout: 30_000,
      })
      .toBeGreaterThan(0);

    await panel.getByRole("button", { name: "Restart simulation" }).click();
    await expect
      .poll(async () => Number(await progress.getAttribute("aria-valuenow")), {
        timeout: 10_000,
      })
      .toBeLessThan(5);
  });

  test("repeated activation reuses one model and one layer", async ({ page }) => {
    // MapLibre's getStyle() serialises the style spec and omits custom layers,
    // so counting them there always yields zero. The meaningful guarantee is
    // that re-entering simulation does not re-parse the GLB or stack a second
    // layer, so this counts model downloads instead.
    const modelFetches: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith(".glb")) modelFetches.push(request.url());
    });

    await planATrip(page);
    await waitForMap(page);

    for (let round = 0; round < 3; round += 1) {
      await page.getByRole("button", { name: "Start trip simulation" }).click();
      await expect(page.getByRole("region", { name: "Trip simulation" })).toBeVisible({
        timeout: 90_000,
      });

      expect(
        await page.evaluate(() =>
          Boolean((window as never as { __rgMap?: any }).__rgMap?.getLayer("rg-truck-3d")),
        ),
      ).toBe(true);

      await page.getByRole("button", { name: "Exit simulation" }).click();
      await expect(
        page.getByRole("region", { name: "Trip simulation" }),
      ).toBeHidden();
    }

    // Loaded once, reused twice.
    expect(modelFetches).toHaveLength(1);
  });

  test("restores the pre-simulation camera on exit", async ({ page }) => {
    await planATrip(page);
    await waitForMap(page);

    const camera = () =>
      page.evaluate(() => {
        const map = (window as never as { __rgMap?: any }).__rgMap;
        return { pitch: map.getPitch(), zoom: map.getZoom() };
      });

    const before = await camera();
    expect(before.pitch).toBeLessThan(5);

    await page.getByRole("button", { name: "Start trip simulation" }).click();
    await expect(page.getByRole("region", { name: "Trip simulation" })).toBeVisible({
      timeout: 60_000,
    });

    // Following tilts the camera into the chase view.
    await expect
      .poll(async () => (await camera()).pitch, { timeout: 30_000 })
      .toBeGreaterThan(30);

    await page.getByRole("button", { name: "Exit simulation" }).click();
    await expect(
      page.getByRole("region", { name: "Trip simulation" }),
    ).toBeHidden();

    await expect
      .poll(async () => (await camera()).pitch, { timeout: 15_000 })
      .toBeLessThan(5);
  });

  test("the simulation button is unavailable before a trip is planned", async ({
    page,
  }) => {
    await expect(
      page.getByRole("button", { name: "Start trip simulation" }),
    ).toBeDisabled();
  });
});
