import { chooseLocation, expect, test, waitForMap } from "./fixtures";

/**
 * Live smoke tests.
 *
 * These are the **only** tests that exercise the real backend and real
 * external providers. Nothing is mocked. Run them with a backend on
 * `http://localhost:8000`:
 *
 *     npx playwright test --project=live
 *
 * A pass here is the evidence of external API compatibility; the fixture
 * suites prove application behaviour only.
 */
test.describe("live providers", () => {
  test("the API reports healthy", async ({ request }) => {
    const response = await request.get(
      "http://localhost:8000/api/v1/health/",
    );
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe("ok");
    expect(body.providers.weather).toBe("open-meteo");
  });

  test("plans a real trip with real forecasts", async ({ page }) => {
    await page.goto("/");

    await chooseLocation(page, "Origin", "Chicago");
    await chooseLocation(page, "Destination", "Indianapolis");

    const tomorrow = new Date(Date.now() + 24 * 3_600_000);
    await page
      .getByLabel(/departure date/i)
      .fill(tomorrow.toISOString().slice(0, 10));
    await page.getByLabel(/^time/i).fill("08:00");
    await page.getByLabel(/load weight/i).fill("42000");

    await page.getByRole("button", { name: /compare routes/i }).click();

    await expect(page.getByText(/routes? compared/i)).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByText(/why this route/i)).toBeVisible();
    await waitForMap(page);

    // A real forecast must have loaded for the timeline to be usable.
    await expect(
      page.getByRole("slider", { name: /forecast preview/i }),
    ).toBeEnabled({ timeout: 60_000 });
  });
});
