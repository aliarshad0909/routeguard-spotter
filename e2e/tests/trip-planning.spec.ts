import {
  CORRIDOR,
  TRIP_PLAN,
  chooseLocation,
  expect,
  mockApi,
  planATrip,
  test,
  waitForMap,
} from "./fixtures";

test.describe("trip planning", () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
  });

  test("opens with an empty planner and a map", async ({ page }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "Plan trip" }),
    ).toBeVisible();
    await expect(page.getByText(/plan a weather-aware trip/i)).toBeVisible();
    await expect(
      page.getByRole("button", { name: /compare routes/i }),
    ).toBeEnabled();
    await waitForMap(page);
  });

  test("autocompletes origin and destination", async ({ page }) => {
    await page.goto("/");

    await chooseLocation(page, "Origin", "Chic");

    await expect(page.getByLabel("Origin", { exact: true })).toHaveValue(
      /Chicago/,
    );
  });

  test("supports keyboard navigation of the suggestion list", async ({
    page,
  }) => {
    await page.goto("/");

    const origin = page.getByLabel("Origin", { exact: true });
    const listbox = page.getByRole("listbox", { name: "Origin suggestions" });

    await origin.fill("Chicago");
    await expect(listbox).toBeVisible();

    await origin.press("ArrowDown");
    await expect(listbox.getByRole("option").first()).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await origin.press("Enter");

    await expect(origin).toHaveValue(/Chicago/);
    await expect(listbox).toBeHidden();
  });

  test("compares three routes end to end", async ({ page }) => {
    await page.goto("/");
    await planATrip(page);

    await expect(page.getByText("3 routes compared")).toBeVisible();
    await expect(page.getByText("Recommended", { exact: true })).toHaveCount(1);
    await expect(page.getByText(/why this route/i)).toBeVisible();
    await waitForMap(page);
  });

  test("selecting another route card changes the selection", async ({
    page,
  }) => {
    await page.goto("/");
    await planATrip(page);

    const cards = page.getByRole("button", { name: /via / });
    const first = cards.nth(0);
    const second = cards.nth(1);

    await expect(first).toHaveAttribute("aria-pressed", "true");
    await second.click();

    await expect(second).toHaveAttribute("aria-pressed", "true");
    await expect(first).toHaveAttribute("aria-pressed", "false");
  });

  test("opens checkpoint details from the map", async ({ page }) => {
    await page.goto("/");
    await planATrip(page);
    await waitForMap(page);

    // Click the geographic position of a middle checkpoint on the selected
    // route, projected into screen space by the live map instance.
    const recommended =
      TRIP_PLAN.routes.find((route: any) => route.recommended) ??
      TRIP_PLAN.routes[0];
    const checkpoint =
      recommended.checkpoints[Math.floor(recommended.checkpoints.length / 2)];

    const point = await page.evaluate(
      ({ lng, lat }) => {
        const canvas = document.querySelector("canvas");
        const rect = canvas?.getBoundingClientRect();
        const anyWindow = window as any;
        const map = anyWindow.__rgMap;
        if (!map || !rect) return null;
        const projected = map.project([lng, lat]);
        return { x: rect.left + projected.x, y: rect.top + projected.y };
      },
      { lng: checkpoint.longitude, lat: checkpoint.latitude },
    );

    test.skip(point === null, "Map instance was not exposed for projection.");

    await page.mouse.click(point!.x, point!.y);

    const popup = page.locator(".maplibregl-popup");
    await expect(popup).toBeVisible();
    await expect(popup.getByText(/^Checkpoint \d+$/)).toBeVisible();
    await expect(popup.getByText(/from departure/i)).toBeVisible();
    await expect(popup.getByText("Estimated arrival")).toBeVisible();
    // Every weather field the assessment asks for is present.
    for (const field of ["Wind", "Temp", "Rain", "Snow"]) {
      await expect(popup.getByText(field, { exact: true })).toBeVisible();
    }
    // And the risk classification with its explanation.
    await expect(popup.getByText(/risk because|risk unknown/i)).toBeVisible();
  });

  test("changing the load weight re-plans the trip", async ({ page }) => {
    await page.goto("/");
    await planATrip(page);

    let lastBody: any = null;
    await page.route("**/api/v1/trips/plan/", async (route) => {
      lastBody = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(TRIP_PLAN),
      });
    });

    await page.getByLabel(/load weight/i).fill("65000");
    await page.getByRole("button", { name: /compare routes/i }).click();
    await expect(page.getByText(/routes? compared/i)).toBeVisible();

    expect(lastBody?.loadWeightLb).toBe(65000);
  });

  test("changing the checkpoint interval is sent to the API", async ({
    page,
  }) => {
    await page.goto("/");

    let lastBody: any = null;
    await page.route("**/api/v1/trips/plan/", async (route) => {
      lastBody = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(TRIP_PLAN),
      });
    });

    await planATrip(page, { interval: "Every 10 miles" });
    expect(lastBody?.checkpointIntervalMiles).toBe(10);
  });
});

test.describe("forecast timeline", () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await planATrip(page);
    await waitForMap(page);
  });

  test("scrubs through the 48 hour forecast", async ({ page }) => {
    const slider = page.getByRole("slider", { name: /forecast preview/i });
    await expect(slider).toBeEnabled();
    await expect(slider).toHaveAttribute("max", String(CORRIDOR.hours.length - 1));

    await slider.fill("24");
    await expect(page.getByText("+24h")).toBeVisible();
  });

  test("plays and pauses the forecast", async ({ page }) => {
    const play = page.getByRole("button", { name: /play forecast/i });
    await play.click();

    const pause = page.getByRole("button", { name: /pause forecast playback/i });
    await expect(pause).toBeVisible();

    const slider = page.getByRole("slider", { name: /forecast preview/i });
    await expect
      .poll(async () => Number(await slider.inputValue()), { timeout: 8000 })
      .toBeGreaterThan(0);

    await pause.click();
    const paused = await slider.inputValue();
    await page.waitForTimeout(1500);
    expect(await slider.inputValue()).toBe(paused);
  });

  test("scrubbing does not change the recommendation", async ({ page }) => {
    const explanation = await page
      .getByText(/why this route/i)
      .locator("..")
      .innerText();

    await page.getByRole("slider", { name: /forecast preview/i }).fill("36");
    await page.waitForTimeout(400);

    const after = await page
      .getByText(/why this route/i)
      .locator("..")
      .innerText();
    expect(after).toBe(explanation);
  });

  test("toggling the weather layer disables playback", async ({ page }) => {
    await page.getByRole("switch", { name: "Weather" }).click();

    await expect(
      page.getByRole("slider", { name: /forecast preview/i }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /play forecast/i }),
    ).toBeDisabled();

    await page.getByRole("switch", { name: "Weather" }).click();
    await expect(
      page.getByRole("slider", { name: /forecast preview/i }),
    ).toBeEnabled();
  });

  test("layer toggles control routes and checkpoints", async ({ page }) => {
    for (const layer of ["Routes", "Checkpoints"]) {
      const toggle = page.getByRole("switch", { name: layer });
      await expect(toggle).toHaveAttribute("data-state", "checked");
      await toggle.click();
      await expect(toggle).toHaveAttribute("data-state", "unchecked");
      await toggle.click();
      await expect(toggle).toHaveAttribute("data-state", "checked");
    }
  });
});

test.describe("error and edge states", () => {
  test("validates the form before calling the API", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");

    await page.getByRole("button", { name: /compare routes/i }).click();
    await expect(page.getByText(/choose an origin/i)).toBeVisible();
    await expect(page.getByText(/choose a destination/i)).toBeVisible();
  });

  test("shows an actionable message when no route is available", async ({
    page,
  }) => {
    await mockApi(page, {
      planError: {
        status: 422,
        code: "no_route_available",
        message: "No truck-legal route could be found between these locations.",
      },
    });
    await page.goto("/");

    await chooseLocation(page, "Origin", "Chicago");
    await chooseLocation(page, "Destination", "Indianapolis");
    const tomorrow = new Date(Date.now() + 24 * 3_600_000);
    await page
      .getByLabel(/departure date/i)
      .fill(tomorrow.toISOString().slice(0, 10));
    await page.getByRole("button", { name: /compare routes/i }).click();

    await expect(page.getByText(/no truck route found/i)).toBeVisible();
    await expect(page.getByText(/try nearby towns/i)).toBeVisible();
  });

  test("warns when every route crosses No Travel conditions", async ({
    page,
  }) => {
    const blocked = structuredClone(TRIP_PLAN);
    for (const route of blocked.routes) {
      route.recommended = false;
      route.travelAllowed = false;
      route.summary.noTravelMiles = route.distanceMiles;
      route.summary.lowMiles = 0;
      route.summary.moderateMiles = 0;
      route.summary.highMiles = 0;
      route.summary.severeMiles = 0;
      route.summary.maxRisk = "no_travel";
      route.summary.maxRiskLabel = "No Travel";
    }
    blocked.recommendation = {
      recommendedRouteId: null,
      ranking: blocked.routes.map((route: any) => route.id),
      explanation:
        "Every available route crosses No Travel conditions at the planned departure time. Delay the trip or reconsider the journey - no route can be recommended.",
      allRoutesProhibited: true,
    };

    await mockApi(page, { plan: blocked });
    await page.goto("/");
    await planATrip(page);

    await expect(
      page.getByText("No route can be recommended", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/delay the trip/i)).toBeVisible();
    await expect(page.getByText("Recommended", { exact: true })).toHaveCount(0);
    await expect(page.getByText("No travel").first()).toBeVisible();
  });

  test("reports fewer than three available routes honestly", async ({
    page,
  }) => {
    const twoRoutes = structuredClone(TRIP_PLAN);
    twoRoutes.routes = twoRoutes.routes.slice(0, 2);
    twoRoutes.recommendation.ranking = twoRoutes.routes.map((r: any) => r.id);
    twoRoutes.recommendation.recommendedRouteId = twoRoutes.routes[0].id;
    twoRoutes.routes[0].recommended = true;
    twoRoutes.routes[1].recommended = false;
    twoRoutes.warnings = [
      "The routing provider returned 2 distinct truck routes for this trip. Near-identical alternatives are discarded rather than duplicated.",
    ];

    await mockApi(page, { plan: twoRoutes });
    await page.goto("/");
    await planATrip(page);

    await expect(page.getByText("2 routes compared")).toBeVisible();
    await expect(page.getByText(/discarded rather than duplicated/i)).toBeVisible();
  });

  test("keeps the map usable when the corridor forecast fails", async ({
    page,
  }) => {
    await mockApi(page, { corridorError: true });
    await page.goto("/");
    await planATrip(page);
    await waitForMap(page);

    await expect(page.getByText(/routes? compared/i)).toBeVisible();
    await expect(
      page.getByRole("slider", { name: /forecast preview/i }),
    ).toBeDisabled();
    await expect(page.getByText(/no forecast loaded/i)).toBeVisible();
  });
});
