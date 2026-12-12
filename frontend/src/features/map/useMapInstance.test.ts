import { config as maplibreConfig } from "maplibre-gl";
import { describe, expect, it } from "vitest";

// Importing the module applies its side effect: pointing MapLibre at the
// worker asset Vite emits.
import "./useMapInstance";

/**
 * Guard for a production-only failure.
 *
 * MapLibre derives its worker URL from the module's own location. Once Rollup
 * bundles the package into a single chunk that path no longer exists, so the
 * worker 404s in the built app. Tiles and GeoJSON are then never parsed and
 * the map renders completely empty while the rest of the page looks healthy --
 * and because the development server serves the package unbundled, nothing
 * local reproduces it.
 *
 * This asserts the override is still applied. It cannot prove the URL
 * resolves, which only a built-and-served check can do, but it does catch the
 * import being dropped.
 */
describe("maplibre worker configuration", () => {
  it("overrides WORKER_URL so the bundled build can find its worker", () => {
    expect(maplibreConfig.WORKER_URL).toBeTruthy();
    expect(typeof maplibreConfig.WORKER_URL).toBe("string");
  });

  it("points at a maplibre worker module", () => {
    expect(maplibreConfig.WORKER_URL).toMatch(/maplibre-gl-worker/);
  });
});
