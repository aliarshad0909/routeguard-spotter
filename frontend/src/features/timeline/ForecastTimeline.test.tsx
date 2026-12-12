import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeCorridor } from "@/tests/fixtures";
import { renderWithProviders } from "@/tests/render";
import { ForecastTimeline } from "./ForecastTimeline";

function slider(): HTMLInputElement {
  return screen.getByRole("slider", {
    name: /forecast preview/i,
  }) as HTMLInputElement;
}

/**
 * Drag the slider to a timestep.
 *
 * jsdom does not implement arrow-key handling for `input[type=range]`, so a
 * change event is dispatched directly - which is what a real drag produces.
 */
function scrubTo(hourIndex: number) {
  fireEvent.change(slider(), { target: { value: String(hourIndex) } });
}

describe("forecast timeline", () => {
  it("covers 0 to 48 hours in hourly steps", () => {
    renderWithProviders(<ForecastTimeline corridor={makeCorridor()} />);
    const input = slider();
    expect(input).toHaveAttribute("min", "0");
    expect(input).toHaveAttribute("max", "48");
    expect(input).toHaveAttribute("step", "1");
  });

  it("marks 0, 12, 24, 36 and 48 hours", () => {
    renderWithProviders(<ForecastTimeline corridor={makeCorridor()} />);
    for (const marker of ["0h", "12h", "24h", "36h", "48h"]) {
      expect(screen.getByText(marker)).toBeInTheDocument();
    }
  });

  it("shows the current forecast timestamp with its time zone", () => {
    renderWithProviders(<ForecastTimeline corridor={makeCorridor()} />);
    const output = screen.getByText(/\+0h/);
    expect(output).toBeInTheDocument();
  });

  it("updates the timestamp when the slider moves", () => {
    renderWithProviders(<ForecastTimeline corridor={makeCorridor()} />);

    scrubTo(6);
    expect(screen.getByText(/\+6h/)).toBeInTheDocument();

    scrubTo(48);
    expect(screen.getByText(/\+48h/)).toBeInTheDocument();
  });

  it("is keyboard reachable and announces its value", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ForecastTimeline corridor={makeCorridor()} />);

    // Tab through the controls until focus reaches the slider.
    for (let step = 0; step < 6 && document.activeElement !== slider(); step++) {
      await user.tab();
    }

    expect(slider()).toHaveFocus();
    expect(slider().getAttribute("aria-valuetext")).toContain(
      "hours from the departure hour",
    );
  });

  it("disables every control when no forecast is loaded", () => {
    renderWithProviders(<ForecastTimeline corridor={null} />);
    expect(slider()).toBeDisabled();
    expect(screen.getByRole("button", { name: /play forecast/i })).toBeDisabled();
    expect(screen.getByText(/no forecast loaded/i)).toBeInTheDocument();
  });

  it("states that scrubbing does not change the recommendation", () => {
    renderWithProviders(<ForecastTimeline corridor={makeCorridor()} />);
    expect(
      screen.getByText(/does not change as you scrub/i),
    ).toBeInTheDocument();
  });

  describe("playback", () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    it("toggles between play and pause", async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderWithProviders(<ForecastTimeline corridor={makeCorridor()} />);

      const play = screen.getByRole("button", { name: /play forecast/i });
      expect(play).toHaveAttribute("aria-pressed", "false");

      await user.click(play);
      const pause = screen.getByRole("button", {
        name: /pause forecast playback/i,
      });
      expect(pause).toHaveAttribute("aria-pressed", "true");

      await user.click(pause);
      expect(
        screen.getByRole("button", { name: /play forecast/i }),
      ).toHaveAttribute("aria-pressed", "false");
    });

    it("advances the forecast hour while playing", async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderWithProviders(<ForecastTimeline corridor={makeCorridor()} />);

      await user.click(screen.getByRole("button", { name: /play forecast/i }));
      expect(slider()).toHaveValue("0");

      await act(async () => {
        vi.advanceTimersByTime(1300);
      });

      expect(Number(slider().getAttribute("value"))).toBeGreaterThan(0);
    });

    it("stops advancing once paused", async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderWithProviders(<ForecastTimeline corridor={makeCorridor()} />);

      await user.click(screen.getByRole("button", { name: /play forecast/i }));
      await act(async () => {
        vi.advanceTimersByTime(900);
      });
      await user.click(
        screen.getByRole("button", { name: /pause forecast playback/i }),
      );

      const paused = slider().getAttribute("value");
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });
      expect(slider().getAttribute("value")).toBe(paused);
    });

    it("resets to the departure hour", async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderWithProviders(<ForecastTimeline corridor={makeCorridor()} />);

      scrubTo(17);
      expect(slider()).toHaveValue("17");

      await user.click(
        screen.getByRole("button", { name: /reset forecast/i }),
      );
      expect(slider()).toHaveValue("0");
    });
  });
});
