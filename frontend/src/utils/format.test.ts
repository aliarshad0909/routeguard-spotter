import { describe, expect, it } from "vitest";

import {
  formatBearing,
  formatDuration,
  formatMiles,
  formatPercent,
  formatPounds,
  formatPrecip,
  formatTemperature,
  formatTime,
  formatWind,
  todayIsoDate,
} from "./format";

describe("measurement formatting", () => {
  it("formats durations in hours and minutes", () => {
    expect(formatDuration(0)).toBe("0m");
    expect(formatDuration(1800)).toBe("30m");
    expect(formatDuration(5430)).toBe("1h 31m");
    expect(formatDuration(36_000)).toBe("10h 00m");
  });

  it("formats distances, weights and percentages", () => {
    expect(formatMiles(180.7)).toBe("181 mi");
    expect(formatMiles(180.7, 1)).toBe("180.7 mi");
    expect(formatPounds(42000)).toBe("42,000 lb");
    expect(formatPercent(0.666)).toBe("67%");
  });

  it("shows a dash for missing weather rather than zero", () => {
    expect(formatWind(null)).toBe("--");
    expect(formatPrecip(null)).toBe("--");
    expect(formatTemperature(null)).toBe("--");
  });

  it("distinguishes a genuine zero from missing data", () => {
    expect(formatWind(0)).toBe("0 mph");
    expect(formatPrecip(0)).toBe("0 in/hr");
    expect(formatTemperature(0)).toBe("0°F");
  });

  it("formats weather readings", () => {
    expect(formatWind(38.6)).toBe("39 mph");
    expect(formatPrecip(0.253)).toBe("0.25 in/hr");
    expect(formatTemperature(58.4)).toBe("58°F");
  });

  it("converts wind direction to a compass point", () => {
    expect(formatBearing(0)).toBe("N");
    expect(formatBearing(90)).toBe("E");
    expect(formatBearing(180)).toBe("S");
    expect(formatBearing(270)).toBe("W");
    expect(formatBearing(null)).toBe("");
  });
});

describe("time handling", () => {
  it("renders a UTC instant in an explicit zone", () => {
    // 13:00 UTC is 08:00 in US Central (CDT) on this date.
    expect(formatTime("2026-06-01T13:00:00Z", "America/Chicago")).toBe(
      "8:00 AM",
    );
    expect(formatTime("2026-06-01T13:00:00Z", "UTC")).toBe("1:00 PM");
  });

  it("returns a placeholder for a missing timestamp", () => {
    expect(formatTime(null)).toBe("--:--");
  });

  it("produces a local calendar date for date inputs", () => {
    const date = todayIsoDate(new Date(2026, 5, 1, 23, 30));
    expect(date).toBe("2026-06-01");
  });
});
