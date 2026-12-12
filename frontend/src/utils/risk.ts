import type { RiskKey, RiskSlug } from "@/types";

/**
 * Risk presentation: one table, used by the DOM and the WebGL layers alike.
 *
 * `rgb` exists because deck.gl needs numeric colour arrays; keeping it beside
 * the hex value is what guarantees the map and the legend can never drift
 * apart.
 */
export interface RiskStyle {
  key: RiskKey;
  label: string;
  hex: string;
  rgb: [number, number, number];
  /** Tailwind classes for a filled chip. */
  chip: string;
  /** Tailwind classes for a subtle tinted surface. */
  surface: string;
}

export const RISK_STYLES: Record<RiskKey, RiskStyle> = {
  low: {
    key: "low",
    label: "Low",
    hex: "#16A34A",
    rgb: [22, 163, 74],
    chip: "bg-[#16A34A] text-white",
    surface: "bg-[#16A34A]/10 text-[#15803D] border-[#16A34A]/25",
  },
  moderate: {
    key: "moderate",
    label: "Moderate",
    hex: "#EAB308",
    rgb: [234, 179, 8],
    chip: "bg-[#EAB308] text-[#422006]",
    surface: "bg-[#EAB308]/15 text-[#854D0E] border-[#EAB308]/35",
  },
  high: {
    key: "high",
    label: "High",
    hex: "#F97316",
    rgb: [249, 115, 22],
    chip: "bg-[#F97316] text-white",
    surface: "bg-[#F97316]/12 text-[#C2410C] border-[#F97316]/30",
  },
  severe: {
    key: "severe",
    label: "Severe",
    hex: "#DC2626",
    rgb: [220, 38, 38],
    chip: "bg-[#DC2626] text-white",
    surface: "bg-[#DC2626]/10 text-[#B91C1C] border-[#DC2626]/30",
  },
  no_travel: {
    key: "no_travel",
    label: "No Travel",
    hex: "#7F1D1D",
    rgb: [127, 29, 29],
    chip: "bg-[#7F1D1D] text-white",
    surface: "bg-[#7F1D1D]/10 text-[#7F1D1D] border-[#7F1D1D]/30",
  },
  unknown: {
    key: "unknown",
    label: "Unknown",
    hex: "#94A3B8",
    rgb: [148, 163, 184],
    chip: "bg-[#94A3B8] text-white",
    surface: "bg-[#94A3B8]/12 text-[#475569] border-[#94A3B8]/30",
  },
};

/** Legend order, most severe last - matches how the bar chart stacks. */
export const RISK_ORDER: RiskKey[] = [
  "low",
  "moderate",
  "high",
  "severe",
  "no_travel",
];

export function riskStyle(risk: RiskSlug | null | undefined): RiskStyle {
  return RISK_STYLES[risk ?? "unknown"];
}

/** Map a numeric risk index (0-4) from the corridor API to its style. */
export function riskStyleFromIndex(index: number | null): RiskStyle {
  if (index === null || index < 0 || index > 4) return RISK_STYLES.unknown;
  return RISK_STYLES[RISK_ORDER[index] as RiskKey];
}

/**
 * Colour for a continuous metric, used by the heatmap when showing a raw
 * measurement rather than a risk classification.
 *
 * The stops are the assessment's own thresholds, so the heatmap and the risk
 * engine always tell the same story.
 */
const METRIC_STOPS: Record<string, number[]> = {
  windMph: [25, 35, 45, 55],
  rainInHr: [0.1, 0.25, 0.5, 1.0],
  snowInHr: [0.5, 1.0, 2.0, 3.0],
};

export function metricRiskIndex(
  metric: keyof typeof METRIC_STOPS,
  value: number | null,
): number | null {
  if (value === null || Number.isNaN(value)) return null;
  const stops = METRIC_STOPS[metric];
  if (!stops) return null;
  let index = 0;
  for (const stop of stops) {
    if (value >= stop) index += 1;
  }
  return index;
}
