import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { makePlan, makeRoute } from "@/tests/fixtures";
import { renderWithPlan } from "@/tests/render";
import type { TripPlan } from "@/types";
import { RouteComparison } from "./RouteComparison";

function renderComparison(plan: TripPlan = makePlan()) {
  return {
    ...renderWithPlan(<RouteComparison plan={plan} />, plan),
    user: userEvent.setup(),
    plan,
  };
}

describe("route comparison", () => {
  it("lists every route option", () => {
    renderComparison();
    expect(screen.getByText("3 routes compared")).toBeInTheDocument();
    expect(screen.getByText("via I-65")).toBeInTheDocument();
    expect(screen.getByText("via I-57 / I-74")).toBeInTheDocument();
    expect(screen.getByText("via I-90 / I-69")).toBeInTheDocument();
  });

  it("orders cards by the backend's ranking, best first", () => {
    renderComparison();
    const cards = screen.getAllByRole("button", { name: /via / });
    expect(cards[0]).toHaveAccessibleName(/via I-65/);
    expect(cards[1]).toHaveAccessibleName(/via I-90/);
    expect(cards[2]).toHaveAccessibleName(/via I-57/);
  });

  it("shows distance, duration and ETA on each card", () => {
    renderComparison();
    expect(screen.getByText("91 mi")).toBeInTheDocument();
    expect(screen.getByText("1h 31m")).toBeInTheDocument();
    expect(screen.getAllByText(/^ETA /).length).toBe(3);
  });

  it("badges exactly one route as recommended", () => {
    renderComparison();
    expect(screen.getAllByText("Recommended")).toHaveLength(1);
  });

  it("displays the recommendation explanation from the API", () => {
    renderComparison();
    expect(
      screen.getByText(/avoids 10 miles of severe weather/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/8 minutes longer/i)).toBeInTheDocument();
  });

  it("labels each route with its risk classification", () => {
    renderComparison();
    expect(screen.getByText("Moderate risk")).toBeInTheDocument();
    expect(screen.getByText("Severe risk")).toBeInTheDocument();
    expect(screen.getByText("Low risk")).toBeInTheDocument();
  });

  it("reports severe and high miles", () => {
    renderComparison();
    expect(screen.getByText("10 mi severe")).toBeInTheDocument();
    expect(screen.getAllByText("No severe or high miles").length).toBe(2);
  });

  it("selects the recommended route by default", () => {
    renderComparison();
    const recommended = screen.getByRole("button", { name: /via I-65/ });
    expect(recommended).toHaveAttribute("aria-pressed", "true");
  });

  it("changes selection when another route card is clicked", async () => {
    const { user } = renderComparison();
    const alternative = screen.getByRole("button", { name: /via I-57/ });

    expect(alternative).toHaveAttribute("aria-pressed", "false");
    await user.click(alternative);

    expect(alternative).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /via I-65/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("keeps the recommended badge on its route when another is selected", async () => {
    const { user } = renderComparison();
    await user.click(screen.getByRole("button", { name: /via I-57/ }));

    const recommendedCard = screen.getByRole("button", { name: /via I-65/ });
    expect(within(recommendedCard).getByText("Recommended")).toBeInTheDocument();
    expect(recommendedCard).toHaveAttribute("aria-pressed", "false");
  });

  it("warns and recommends nothing when every route is prohibited", () => {
    const plan = makePlan({
      routes: [
        makeRoute({
          id: "route-1",
          recommended: false,
          travelAllowed: false,
          summary: {
            ...makeRoute().summary,
            noTravelMiles: 40,
            maxRisk: "no_travel",
            maxRiskLabel: "No Travel",
          },
        }),
      ],
      recommendation: {
        recommendedRouteId: null,
        ranking: ["route-1"],
        explanation:
          "Every available route crosses No Travel conditions at the planned departure time. Delay the trip or reconsider the journey.",
        allRoutesProhibited: true,
      },
    });
    renderComparison(plan);

    expect(screen.getByText(/no route can be recommended/i)).toBeInTheDocument();
    expect(screen.getByText(/delay the trip/i)).toBeInTheDocument();
    expect(screen.getByText("No travel")).toBeInTheDocument();
    expect(screen.queryByText("Recommended")).not.toBeInTheDocument();
  });

  it("flags incomplete forecast coverage instead of implying the route is clear", () => {
    const base = makeRoute();
    const plan = makePlan({
      routes: [
        makeRoute({
          summary: {
            ...base.summary,
            weatherCoverage: 0.6,
            hasCompleteWeather: false,
            unknownMiles: 36,
          },
        }),
      ],
      recommendation: {
        recommendedRouteId: "route-1",
        ranking: ["route-1"],
        explanation:
          "Recommended because this route is the only route available. Weather coverage is incomplete (60% of checkpoints have a forecast), so this route is not confirmed clear.",
        allRoutesProhibited: false,
      },
    });
    renderComparison(plan);

    expect(screen.getByText(/forecast covers 60% of checkpoints/i)).toBeInTheDocument();
    expect(screen.getByText(/not confirmed clear/i)).toBeInTheDocument();
  });

  it("surfaces plan warnings", () => {
    renderComparison(
      makePlan({
        warnings: ["The routing provider returned 2 distinct truck routes."],
      }),
    );
    expect(screen.getByText(/returned 2 distinct truck routes/i)).toBeInTheDocument();
  });

  it("describes the risk breakdown bar for screen readers", () => {
    renderComparison();
    const bars = screen.getAllByRole("img", { name: /risk breakdown/i });
    expect(bars.length).toBe(3);
    expect(bars[0]).toHaveAccessibleName(/miles Low/);
  });
});
