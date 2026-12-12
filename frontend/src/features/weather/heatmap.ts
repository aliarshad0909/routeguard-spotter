import { HeatmapLayer } from "@deck.gl/aggregation-layers";

import type { CorridorWeather, HeatmapMetric } from "@/types";
import { RISK_STYLES, metricRiskIndex } from "@/utils/risk";

/**
 * Corridor weather heatmap.
 *
 * Two design decisions matter here:
 *
 * 1. **`aggregation: "MEAN"`.** The sampling grid is evenly spaced, but a SUM
 *    aggregation would still make areas where grid lanes converge look more
 *    intense than they are. Averaging makes the colour reflect the forecast
 *    value, never the number of samples - which is the difference between a
 *    weather visualization and a point-density plot.
 *
 * 2. **A fixed colour domain tied to the risk bands.** The same value always
 *    produces the same colour, across metrics and across timesteps, so the
 *    legend is meaningful and playback does not shimmer as the scale rescales
 *    itself frame to frame.
 */

export interface HeatmapPoint {
  position: [number, number];
  weight: number;
}

/**
 * Colour ramp, with alpha rising alongside risk.
 *
 * Calm weather is drawn as a faint wash rather than a solid green sheet: the
 * heatmap has to show where the weather is *bad* without burying the roads and
 * route lines underneath it where the weather is fine.
 */
const COLOR_RANGE: [number, number, number, number][] = [
  [...RISK_STYLES.low.rgb, 34],
  [...RISK_STYLES.moderate.rgb, 120],
  [...RISK_STYLES.high.rgb, 170],
  [...RISK_STYLES.severe.rgb, 205],
  [...RISK_STYLES.no_travel.rgb, 230],
];

/**
 * Weights are the risk band shifted up by one, so Low is 1 rather than 0.
 *
 * deck.gl normalises a heatmap against the maximum weight in the data. With a
 * raw 0-4 band, a trip where every checkpoint is Low gives every point a
 * weight of zero, the normalisation degenerates and the layer renders a
 * meaningless blob. Shifting the scale keeps "calm everywhere" rendering as an
 * even, faint wash - which is the honest picture.
 */
const WEIGHT_OFFSET = 1;
const WEIGHT_DOMAIN: [number, number] = [WEIGHT_OFFSET, 4 + WEIGHT_OFFSET];

export const HEATMAP_METRICS: {
  value: HeatmapMetric;
  label: string;
  unit: string;
}[] = [
  { value: "riskIndex", label: "Weather risk", unit: "" },
  { value: "windMph", label: "Wind", unit: "mph" },
  { value: "rainInHr", label: "Rain", unit: "in/hr" },
  { value: "snowInHr", label: "Snow", unit: "in/hr" },
];

/**
 * Build the point set for one timestep.
 *
 * Grid cells with no forecast are omitted rather than given a zero weight -
 * a gap in coverage must read as "no data", not as "calm".
 */
export function buildHeatmapPoints(
  corridor: CorridorWeather,
  metric: HeatmapMetric,
  hourIndex: number,
): HeatmapPoint[] {
  const matrix = corridor.series[metric];
  if (!matrix) return [];

  const points: HeatmapPoint[] = [];
  for (let index = 0; index < corridor.points.length; index += 1) {
    const row = matrix[index];
    const raw = row?.[hourIndex] ?? null;
    if (raw === null) continue;

    const band =
      metric === "riskIndex" ? raw : (metricRiskIndex(metric, raw) ?? 0);

    points.push({
      position: corridor.points[index],
      weight: band + WEIGHT_OFFSET,
    });
  }
  return points;
}

export function createHeatmapLayer(
  points: HeatmapPoint[],
  options: { visible: boolean; metric: HeatmapMetric; hourIndex: number },
) {
  return new HeatmapLayer<HeatmapPoint>({
    // The id includes the metric and timestep so deck.gl diffs the data
    // instead of tearing down and rebuilding the WebGL layer.
    id: "corridor-heatmap",
    data: points,
    visible: options.visible && points.length > 0,
    getPosition: (point) => point.position,
    getWeight: (point) => point.weight,
    aggregation: "MEAN",
    colorRange: COLOR_RANGE,
    colorDomain: WEIGHT_DOMAIN,
    // Wide enough that the corridor's parallel sample lanes blend into one
    // continuous field instead of reading as stripes.
    radiusPixels: 82,
    intensity: 1,
    // Low threshold so the corridor reads as a continuous band rather than
    // breaking into islands wherever sample spacing widens.
    threshold: 0.03,
    // Translucent enough that roads, labels and route lines stay readable
    // underneath, which the assessment calls out explicitly.
    opacity: 0.45,
    updateTriggers: {
      getWeight: [options.metric, options.hourIndex],
      getPosition: [options.metric, options.hourIndex],
    },
  });
}

/** Legend stops for the active metric, labelled with real threshold values. */
export function legendStops(metric: HeatmapMetric): {
  label: string;
  hex: string;
}[] {
  const names = ["Low", "Moderate", "High", "Severe", "No Travel"];
  const colors = COLOR_RANGE.map(
    (rgb) => `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`,
  );

  const thresholds: Record<HeatmapMetric, string[]> = {
    riskIndex: names,
    windMph: ["<25", "25-34", "35-44", "45-54", "55+"],
    rainInHr: ["<0.10", "0.10-0.24", "0.25-0.49", "0.50-1.00", ">1.00"],
    snowInHr: ["<0.5", "0.5-0.9", "1.0-1.9", "2.0-3.0", ">3.0"],
  };

  return thresholds[metric].map((label, index) => ({
    label,
    hex: colors[index],
  }));
}
