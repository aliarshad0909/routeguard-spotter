import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/tests/render";

import { LocationField } from "./LocationField";

const CANDIDATES = [
  {
    label: "Chicago, IL, United States",
    longitude: -87.6298,
    latitude: 41.8781,
  },
  {
    label: "Chicago Heights, IL, United States",
    longitude: -87.6356,
    latitude: 41.5061,
  },
];

/**
 * Resolve the geocode request only when the test says so.
 *
 * The suggestion list opens on its loading state, before any result exists,
 * so holding the response is the only way to reproduce a key press landing in
 * that window - which is where the highlight used to be dropped.
 */
function deferredGeocode() {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const fetchMock = vi.fn(async () => {
    await gate;
    return { results: CANDIDATES, meta: { provider: "tomtom", isLive: true } };
  });
  return { fetchMock, release };
}

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("LocationField keyboard navigation", () => {
  it("highlights the first suggestion when ArrowDown precedes the results", async () => {
    const { fetchMock, release } = deferredGeocode();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        fetchMock().then(
          (body) =>
            new Response(JSON.stringify(body), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
        ) as never,
    );

    const user = userEvent.setup();
    renderWithProviders(
      <LocationField
        id="origin"
        label="Origin"
        placeholder="City, State"
        value={null}
        onChange={() => {}}
      />,
    );

    const input = screen.getByLabelText("Origin", { exact: true });
    await user.type(input, "Chicago");

    // The list is visible on the loading state, with no options yet.
    const listbox = await screen.findByRole("listbox", {
      name: "Origin suggestions",
    });
    expect(listbox).toBeVisible();

    // Arrow down *before* results land: previously this was discarded,
    // because Math.min(0, [].length - 1) clamps back to -1.
    await user.keyboard("{ArrowDown}");

    release();

    await waitFor(() => {
      expect(screen.getAllByRole("option").length).toBeGreaterThan(0);
    });

    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      options[0].getAttribute("id"),
    );
  });

  it("never points aria-activedescendant at a missing option", async () => {
    const { fetchMock, release } = deferredGeocode();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        fetchMock().then(
          (body) =>
            new Response(JSON.stringify(body), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
        ) as never,
    );

    const user = userEvent.setup();
    renderWithProviders(
      <LocationField
        id="origin"
        label="Origin"
        placeholder="City, State"
        value={null}
        onChange={() => {}}
      />,
    );

    const input = screen.getByLabelText("Origin", { exact: true });
    await user.type(input, "Chicago");
    await screen.findByRole("listbox", { name: "Origin suggestions" });

    // Several presses while the list is still empty must not leave the input
    // referencing an option id that is not rendered.
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");

    const pending = input.getAttribute("aria-activedescendant");
    if (pending) {
      expect(document.getElementById(pending)).not.toBeNull();
    }

    release();
    await waitFor(() => {
      expect(screen.getAllByRole("option").length).toBeGreaterThan(0);
    });

    const settled = input.getAttribute("aria-activedescendant");
    expect(settled).toBeTruthy();
    expect(document.getElementById(settled as string)).not.toBeNull();
  });
});
