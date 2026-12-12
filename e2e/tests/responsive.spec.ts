import { expect, mockApi, planATrip, test, waitForMap } from "./fixtures";

const VIEWPORTS = [
  { name: "1920x1080 desktop", width: 1920, height: 1080, compact: false },
  { name: "1440x900 desktop", width: 1440, height: 900, compact: false },
  { name: "1280x800 laptop", width: 1280, height: 800, compact: false },
  { name: "1024x768 tablet", width: 1024, height: 768, compact: true },
  { name: "768x1024 tablet", width: 768, height: 1024, compact: true },
  { name: "390x844 mobile", width: 390, height: 844, compact: true },
  { name: "360x800 mobile", width: 360, height: 800, compact: true },
];

test.describe("responsive layout", () => {
  for (const viewport of VIEWPORTS) {
    test(`is usable at ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await mockApi(page);
      await page.goto("/");
      await waitForMap(page);

      // The planner is reachable at every size.
      await expect(
        page.getByRole("heading", { name: "Plan trip" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /compare routes/i }),
      ).toBeVisible();

      // No horizontal overflow at any width.
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);

      // The map keeps a usable share of the viewport.
      const canvasBox = await page.locator("canvas").first().boundingBox();
      expect(canvasBox).not.toBeNull();
      expect(canvasBox!.height).toBeGreaterThan(180);
      expect(canvasBox!.width).toBeGreaterThan(viewport.width * 0.5);
    });
  }

  test("collapses into a bottom sheet on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page);
    await page.goto("/");
    await waitForMap(page);

    const sheet = page.getByRole("region", { name: "Trip planner" });
    await expect(sheet).toBeVisible();

    const collapse = sheet.getByRole("button").first();
    await expect(collapse).toHaveAttribute("aria-expanded", "true");
    await collapse.click();
    await expect(collapse).toHaveAttribute("aria-expanded", "false");
    await collapse.click();
    await expect(collapse).toHaveAttribute("aria-expanded", "true");
  });

  test("plans a trip on a phone without overflowing", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page);
    await page.goto("/");
    await planATrip(page);
    await waitForMap(page);

    await expect(page.getByText(/routes? compared/i)).toBeVisible();

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);

    const sheet = page.getByRole("region", { name: "Trip planner" });
    const slider = page.getByRole("slider", { name: /forecast preview/i });

    // While the sheet is expanded it covers the lower map, so the timeline is
    // not rendered at all - rather than being hidden behind the sheet.
    await expect(slider).toBeHidden();

    // Collapsing the sheet reveals it, clear of the handle.
    const handle = sheet.getByRole("button").first();
    await handle.click();
    await expect(handle).toHaveAttribute("aria-expanded", "false");
    await expect(slider).toBeVisible();
    // The sheet collapses with a 300ms transition; measure once it has settled.
    await page.waitForTimeout(600);

    const timeline = await slider.boundingBox();
    const sheetBox = await sheet.boundingBox();
    expect(timeline).not.toBeNull();
    expect(sheetBox).not.toBeNull();
    expect(timeline!.y + timeline!.height).toBeLessThanOrEqual(sheetBox!.y + 2);
  });

  test("map controls do not overlap the legend on a narrow laptop", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockApi(page);
    await page.goto("/");
    await waitForMap(page);

    const legend = await page.getByText("Legend").locator("..").boundingBox();
    const layers = await page
      .getByRole("group", { name: /map layers/i })
      .boundingBox();

    expect(legend).not.toBeNull();
    expect(layers).not.toBeNull();
    // Legend sits left, layer controls sit right, with clear space between.
    expect(legend!.x + legend!.width).toBeLessThan(layers!.x);
  });
});
