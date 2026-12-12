import type { RouteRiskSummary } from "@/types";
import { RISK_STYLES } from "@/utils/risk";

interface Band {
  key: string;
  miles: number;
  hex: string;
  label: string;
}

/**
 * Proportional risk bar for a route.
 *
 * Widths come straight from the summary's mile buckets, which the backend
 * guarantees sum to the route distance - so the bar is a true picture of the
 * drive, not a normalised approximation.
 */
export function RiskBar({ summary }: { summary: RouteRiskSummary }) {
  const bands: Band[] = [
    { key: "low", miles: summary.lowMiles, ...pick("low") },
    { key: "moderate", miles: summary.moderateMiles, ...pick("moderate") },
    { key: "high", miles: summary.highMiles, ...pick("high") },
    { key: "severe", miles: summary.severeMiles, ...pick("severe") },
    { key: "no_travel", miles: summary.noTravelMiles, ...pick("no_travel") },
    { key: "unknown", miles: summary.unknownMiles, ...pick("unknown") },
  ].filter((band) => band.miles > 0.05);

  const total = bands.reduce((sum, band) => sum + band.miles, 0);
  if (total <= 0) {
    return <div className="h-1.5 w-full rounded-full bg-slate-200" />;
  }

  const description = bands
    .map((band) => `${Math.round(band.miles)} miles ${band.label}`)
    .join(", ");

  return (
    <div
      className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200"
      role="img"
      aria-label={`Risk breakdown: ${description}`}
    >
      {bands.map((band) => (
        <span
          key={band.key}
          style={{
            width: `${(band.miles / total) * 100}%`,
            backgroundColor: band.hex,
          }}
          className="h-full"
        />
      ))}
    </div>
  );
}

function pick(key: keyof typeof RISK_STYLES) {
  const style = RISK_STYLES[key];
  return { hex: style.hex, label: style.label };
}
