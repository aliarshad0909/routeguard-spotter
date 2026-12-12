/**
 * Map icon registration.
 *
 * The supplied SVGs are multi-colour, so they cannot be registered as
 * single-channel SDF images and recoloured at runtime; they are rasterised
 * once at their documented intrinsic size and drawn by symbol layers.
 *
 * Rasterising at a fixed multiple of the natural size and registering with a
 * matching `pixelRatio` keeps the icons sharp on high-density displays while
 * MapLibre continues to lay them out in CSS pixels, so `icon-size` stays in
 * the units the layer specs assume.
 *
 * Per the asset README, markers are loaded once as map images and drawn by
 * symbol layers rather than as one DOM marker per point, so marker cost does
 * not grow with the number of checkpoints.
 */
import type { Map as MapLibreMap } from "maplibre-gl";

/** Rasterisation multiple. 2x covers standard retina without wasting texture. */
const RASTER_SCALE = 2;

export const ICON_ORIGIN = "rg-origin-pin";
export const ICON_DESTINATION = "rg-destination-pin";
export const ICON_WIND = "rg-weather-wind";
export const ICON_RAIN = "rg-weather-rain";
export const ICON_SNOW = "rg-weather-snow";
export const ICON_WARNING = "rg-warning-severe";

/**
 * Natural sizes come from the asset README and must not be guessed: pins are
 * 32x40 and anchor at their tip, indicators are 24x24 and anchor centre.
 */
interface IconSpec {
  readonly name: string;
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

const BASE = `${import.meta.env.BASE_URL}assets/icons`;

export const ICON_SPECS: readonly IconSpec[] = [
  { name: ICON_ORIGIN, url: `${BASE}/markers/origin-pin.svg`, width: 32, height: 40 },
  { name: ICON_DESTINATION, url: `${BASE}/markers/destination-pin.svg`, width: 32, height: 40 },
  { name: ICON_WIND, url: `${BASE}/weather/weather-wind.svg`, width: 24, height: 24 },
  { name: ICON_RAIN, url: `${BASE}/weather/weather-rain.svg`, width: 24, height: 24 },
  { name: ICON_SNOW, url: `${BASE}/weather/weather-snow.svg`, width: 24, height: 24 },
  { name: ICON_WARNING, url: `${BASE}/warnings/warning-severe.svg`, width: 24, height: 24 },
];

function rasterise(spec: IconSpec): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    // The SVGs are same-origin static assets; this keeps the canvas untainted
    // on hosts that serve them with a CORS header.
    image.crossOrigin = "anonymous";
    image.decoding = "async";

    image.onload = () => {
      const width = Math.round(spec.width * RASTER_SCALE);
      const height = Math.round(spec.height * RASTER_SCALE);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const context = canvas.getContext("2d", { willReadFrequently: false });
      if (!context) {
        reject(new Error(`2D context unavailable for ${spec.name}`));
        return;
      }
      // Draw to the full canvas: the SVGs declare width/height and a matching
      // viewBox, so this scales the vector cleanly rather than stretching it,
      // preserving the original proportions.
      context.drawImage(image, 0, 0, width, height);
      resolve(context.getImageData(0, 0, width, height));
    };

    image.onerror = () => reject(new Error(`Failed to load icon ${spec.url}`));
    image.src = spec.url;
  });
}

/**
 * Register every icon on the map.
 *
 * Failures are reported but never fatal: the circle-based layers remain as a
 * legible fallback, so a missing asset degrades the map's styling rather than
 * breaking it. Resolves once every icon has been attempted.
 */
export async function loadMapIcons(map: MapLibreMap): Promise<string[]> {
  const failures: string[] = [];

  await Promise.all(
    ICON_SPECS.map(async (spec) => {
      if (map.hasImage(spec.name)) return;
      try {
        const data = await rasterise(spec);
        // The map may have been torn down while the image decoded.
        if (map.hasImage(spec.name)) return;
        map.addImage(spec.name, data, { pixelRatio: RASTER_SCALE });
      } catch (error) {
        failures.push(spec.name);
        if (import.meta.env.DEV) {
          console.warn(`[routeguard] icon ${spec.name} failed to load`, error);
        }
      }
    }),
  );

  return failures;
}
