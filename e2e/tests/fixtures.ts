import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test as base, type Page } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.join(here, "..", "fixtures");

function load<T>(name: string): T {
  return JSON.parse(readFileSync(path.join(fixtureDir, name), "utf-8")) as T;
}

export const TRIP_PLAN = load<any>("trip-plan.json");
/**
 * The same recorded trip with adverse weather substituted.
 *
 * Risk levels, labels and summaries in this file were produced by the real
 * risk engine, not written by hand, so it exercises the weather and warning
 * indicators without being able to contradict the implementation.
 */
export const TRIP_PLAN_ADVERSE = load<any>("trip-plan-adverse.json");
export const CORRIDOR = load<any>("corridor.json");
const GEOCODE_CHICAGO = load<any>("geocode-chicago.json");
const GEOCODE_INDIANAPOLIS = load<any>("geocode-indianapolis.json");

export interface MockOptions {
  /** Replace the trip plan response. */
  plan?: unknown;
  /** Fail the plan request with this status and error body. */
  planError?: { status: number; code: string; message: string };
  /** Fail the corridor request. */
  corridorError?: boolean;
}

/**
 * Serve every API call from recorded fixtures.
 *
 * Fixtures were recorded from this application's own backend. They make the UI
 * flows deterministic; they prove nothing about third-party API
 * compatibility, which only the `live` project exercises.
 */
export async function mockApi(page: Page, options: MockOptions = {}) {
  await page.route("**/api/v1/health/", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "ok",
        service: "routeguard-api",
        version: "1.0.0",
        providers: {
          routing: "tomtom",
          routingConfigured: true,
          weather: "open-meteo",
        },
      }),
    }),
  );

  await page.route("**/api/v1/geocode/**", (route) => {
    const query = new URL(route.request().url()).searchParams
      .get("q")
      ?.toLowerCase() ?? "";
    const body = query.startsWith("i")
      ? GEOCODE_INDIANAPOLIS
      : GEOCODE_CHICAGO;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });

  await page.route("**/api/v1/trips/plan/", (route) => {
    if (options.planError) {
      return route.fulfill({
        status: options.planError.status,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: options.planError.code,
            message: options.planError.message,
          },
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(options.plan ?? TRIP_PLAN),
    });
  });

  await page.route("**/api/v1/weather/corridor/", (route) => {
    if (options.corridorError) {
      return route.fulfill({
        status: 502,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "weather_provider_error",
            message: "The weather provider could not be reached.",
          },
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(CORRIDOR),
    });
  });
}

/**
 * Pick the first autocomplete suggestion for a location field.
 *
 * Scoped to the field's own listbox on purpose: the heatmap metric picker is a
 * native `<select>`, whose `<option>` elements also carry the `option` role, so
 * an unscoped query can match a hidden element once the map has mounted.
 */
export async function chooseLocation(
  page: Page,
  field: "Origin" | "Destination",
  query: string,
) {
  await page.getByLabel(field, { exact: true }).fill(query);
  const listbox = page.getByRole("listbox", {
    name: `${field} suggestions`,
  });
  await expect(listbox).toBeVisible();
  await listbox.getByRole("option").first().click();
}

/** Fill the planner form with a valid near-future trip and submit it. */
export async function planATrip(
  page: Page,
  options: { load?: string; interval?: string } = {},
) {
  await chooseLocation(page, "Origin", "Chicago");
  await chooseLocation(page, "Destination", "Indianapolis");

  const tomorrow = new Date(Date.now() + 24 * 3_600_000);
  await page
    .getByLabel(/departure date/i)
    .fill(tomorrow.toISOString().slice(0, 10));
  await page.getByLabel(/^time/i).fill("08:00");

  if (options.load) {
    await page.getByLabel(/load weight/i).fill(options.load);
  }

  if (options.interval) {
    await page.getByLabel(/weather checkpoint interval/i).click();
    await page.getByRole("option", { name: options.interval }).click();
  }

  await page.getByRole("button", { name: /compare routes/i }).click();
  await expect(page.getByText(/routes? compared/i)).toBeVisible();
}

/**
 * Wait until the map has rendered and the camera has come to rest.
 *
 * Framing a new plan is an animated `fitBounds`, so anything that depends on
 * screen position - clicking a checkpoint, taking a screenshot - must wait for
 * the camera to settle, not merely for the canvas to exist.
 */
export async function waitForMap(page: Page) {
  await expect(page.locator("canvas").first()).toBeVisible({ timeout: 30_000 });

  await page
    .waitForFunction(
      () => {
        const map = (window as any).__rgMap;
        if (!map) return true; // production build: no debug handle
        return !map.isMoving() && !map.isZooming() && !map.isRotating();
      },
      undefined,
      { timeout: 20_000 },
    )
    .catch(() => undefined);

  // Then wait for basemap tiles, so screenshots show the finished map rather
  // than an empty canvas.
  await page
    .waitForFunction(
      () => {
        const map = (window as any).__rgMap;
        return !map || map.areTilesLoaded();
      },
      undefined,
      { timeout: 25_000 },
    )
    .catch(() => undefined);

  await page.waitForTimeout(700);
}

export const test = base;
export { expect };
