import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "@/tests/render";
import { TripPlannerForm } from "./TripPlannerForm";

function setup(isSubmitting = false) {
  const onSubmit = vi.fn();
  const utils = renderWithProviders(
    <TripPlannerForm onSubmit={onSubmit} isSubmitting={isSubmitting} />,
  );
  return { onSubmit, user: userEvent.setup(), ...utils };
}

describe("trip planner form", () => {
  it("renders every required input with an accessible label", () => {
    setup();
    expect(screen.getByLabelText(/^origin$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^destination$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/departure date/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^time/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/load weight/i)).toBeInTheDocument();
    expect(
      screen.getByLabelText(/weather checkpoint interval/i),
    ).toBeInTheDocument();
  });

  it("defaults the checkpoint interval to 25 miles", () => {
    setup();
    expect(screen.getByLabelText(/weather checkpoint interval/i)).toHaveTextContent(
      "Every 25 miles",
    );
  });

  it("offers the primary action as 'Compare routes'", () => {
    setup();
    expect(
      screen.getByRole("button", { name: /compare routes/i }),
    ).toBeInTheDocument();
  });

  it("blocks submission and explains why when locations are missing", async () => {
    const { onSubmit, user } = setup();

    await user.click(screen.getByRole("button", { name: /compare routes/i }));

    expect(
      await screen.findByText(/choose an origin from the suggestions/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/choose a destination from the suggestions/i),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("marks invalid fields for assistive technology", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: /compare routes/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/^origin$/i)).toHaveAttribute(
        "aria-invalid",
        "true",
      );
    });
  });

  it("rejects a load weight above the legal maximum", async () => {
    const { onSubmit, user } = setup();
    const load = screen.getByLabelText(/load weight/i);

    await user.clear(load);
    await user.type(load, "500000");
    await user.click(screen.getByRole("button", { name: /compare routes/i }));

    expect(
      await screen.findByText(/cannot exceed 80,000 lb/i),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("rejects a departure time in the past", async () => {
    const { onSubmit, user } = setup();

    const date = screen.getByLabelText(/departure date/i);
    await user.clear(date);
    await user.type(date, "2020-01-01");
    await user.click(screen.getByRole("button", { name: /compare routes/i }));

    expect(await screen.findByText(/in the past/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("states the time zone departure times are entered in", () => {
    setup();
    expect(
      screen.getByText(/times are entered and shown in/i),
    ).toBeInTheDocument();
  });

  it("exposes a swap control for origin and destination", () => {
    setup();
    expect(
      screen.getByRole("button", { name: /swap origin and destination/i }),
    ).toBeInTheDocument();
  });

  it("shows a loading state and disables input while submitting", () => {
    setup(true);
    expect(screen.getByText(/comparing routes/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /comparing routes/i }),
    ).toBeDisabled();
    expect(screen.getByLabelText(/load weight/i)).toBeDisabled();
  });
});
