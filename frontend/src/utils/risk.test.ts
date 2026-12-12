import { describe, expect, it } from "vitest";

import {
  RISK_ORDER,
  RISK_STYLES,
  metricRiskIndex,
  riskStyle,
  riskStyleFromIndex,
} from "./risk";

describe("risk presentation", () => {
  it("labels every risk classification", () => {
    expect(riskStyle("low").label).toBe("Low");
    expect(riskStyle("moderate").label).toBe("Moderate");
    expect(riskStyle("high").label).toBe("High");
    expect(riskStyle("severe").label).toBe("Severe");
    expect(riskStyle("no_travel").label).toBe("No Travel");
  });

  it("treats a missing classification as Unknown, never as Low", () => {
    expect(riskStyle(null).label).toBe("Unknown");
    expect(riskStyle(undefined).label).toBe("Unknown");
    expect(riskStyle(null).hex).not.toBe(RISK_STYLES.low.hex);
  });

  it("uses the assessment's colour for each level", () => {
    expect(RISK_STYLES.low.hex).toBe("#16A34A");
    expect(RISK_STYLES.moderate.hex).toBe("#EAB308");
    expect(RISK_STYLES.high.hex).toBe("#F97316");
    expect(RISK_STYLES.severe.hex).toBe("#DC2626");
    expect(RISK_STYLES.no_travel.hex).toBe("#7F1D1D");
  });

  it("keeps hex and rgb in step so the map and the legend cannot drift", () => {
    for (const key of RISK_ORDER) {
      const style = RISK_STYLES[key];
      const [r, g, b] = style.rgb;
      const hex = `#${[r, g, b]
        .map((channel) => channel.toString(16).padStart(2, "0"))
        .join("")}`;
      expect(hex.toUpperCase()).toBe(style.hex.toUpperCase());
    }
  });

  it("maps corridor risk indices to styles", () => {
    expect(riskStyleFromIndex(0).label).toBe("Low");
    expect(riskStyleFromIndex(4).label).toBe("No Travel");
    expect(riskStyleFromIndex(null).label).toBe("Unknown");
    expect(riskStyleFromIndex(9).label).toBe("Unknown");
  });
});

describe("metric thresholds match the assessment bands", () => {
  it.each([
    [24, 0],
    [25, 1],
    [34, 1],
    [35, 2],
    [44, 2],
    [45, 3],
    [54, 3],
    [55, 4],
  ])("wind %i mph maps to band %i", (value, expected) => {
    expect(metricRiskIndex("windMph", value)).toBe(expected);
  });

  it.each([
    [0.09, 0],
    [0.1, 1],
    [0.25, 2],
    [0.5, 3],
    [1.0, 4],
  ])("rain %f in/hr maps to band %i", (value, expected) => {
    expect(metricRiskIndex("rainInHr", value)).toBe(expected);
  });

  it.each([
    [0.4, 0],
    [0.5, 1],
    [1.0, 2],
    [2.0, 3],
    [3.0, 4],
  ])("snow %f in/hr maps to band %i", (value, expected) => {
    expect(metricRiskIndex("snowInHr", value)).toBe(expected);
  });

  it("returns null for missing values rather than zero", () => {
    expect(metricRiskIndex("windMph", null)).toBeNull();
  });
});
