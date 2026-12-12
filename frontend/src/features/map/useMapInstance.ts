import {
  AttributionControl,
  config as maplibreConfig,
  Map as MapLibreMap,
  ScaleControl,
} from "maplibre-gl";
// `?url` makes Vite emit the worker as its own hashed asset and hand back the
// served URL, in both development and production builds.
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";

// MapLibre derives its worker URL from the module's own location. Once Rollup
// bundles the package into a single chunk that path no longer exists, so the
// worker 404s, tiles and GeoJSON are never parsed, and the map renders empty
// while the rest of the page looks healthy. Pointing the config at the emitted
// asset is what keeps the production map from going blank.
maplibreConfig.WORKER_URL = maplibreWorkerUrl;

export const MAP_STYLE_URL =
  import.meta.env.VITE_MAP_STYLE_URL ??
  "https://tiles.openfreemap.org/styles/liberty";

/** Continental United States, used as the initial camera. */
export const US_BOUNDS: [number, number, number, number] = [
  -125.0, 24.5, -66.9, 49.4,
];

/**
 * Create the MapLibre map exactly once and keep it alive for the component's
 * lifetime.
 *
 * The map is intentionally *not* recreated when React state changes - route
 * data is pushed into existing sources instead. Recreating a WebGL map on each
 * render is the single most common cause of jank and leaked GPU contexts in
 * map-heavy apps.
 */
export function useMapInstance(container: React.RefObject<HTMLDivElement | null>) {
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!container.current || mapRef.current) return;

    const map = new MapLibreMap({
      container: container.current,
      style: MAP_STYLE_URL,
      bounds: US_BOUNDS,
      fitBoundsOptions: { padding: 48 },
      attributionControl: false,
      // Phase 1 is a 2D application; pitch/rotate stay available for a later
      // 3D phase but are not exposed through the UI yet.
      pitchWithRotate: false,
      dragRotate: false,
      maxZoom: 16,
    });

    // OpenStreetMap / OpenFreeMap attribution is required and must stay
    // visible; the compact control keeps it unobtrusive without removing it.
    map.addControl(new AttributionControl({ compact: true }), "bottom-right");
    map.addControl(new ScaleControl({ unit: "imperial" }), "bottom-left");

    // Readiness means "the style is parsed, so sources and layers can be
    // added". Deliberately *not* `load` or `isStyleLoaded()`: both additionally
    // wait for tile sources to settle, which can take a long time on a cold
    // cache - or never happen at all if tile requests are blocked. Gating the
    // route layers on that would leave the app stuck behind its loading
    // placeholder even though the basemap and geometry are perfectly usable.
    const markReady = () => {
      try {
        if ((map.getStyle()?.layers?.length ?? 0) > 0) setReady(true);
      } catch {
        // The style is not parsed yet; a later styledata event will retry.
      }
    };
    map.on("styledata", markReady);
    map.on("load", markReady);
    markReady();

    mapRef.current = map;

    // Development-only handle. End-to-end tests use it to project geographic
    // coordinates into screen space so they can click a specific checkpoint
    // instead of guessing at pixels. Never present in a production build.
    if (import.meta.env.DEV) {
      (window as unknown as { __rgMap?: MapLibreMap }).__rgMap = map;
    }

    return () => {
      map.off("styledata", markReady);
      map.off("load", markReady);
      map.remove();
      mapRef.current = null;
      setReady(false);
      if (import.meta.env.DEV) {
        delete (window as unknown as { __rgMap?: MapLibreMap }).__rgMap;
      }
    };
  }, [container]);

  return { map: mapRef.current, ready, mapRef };
}
