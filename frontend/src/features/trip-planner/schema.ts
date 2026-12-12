import { z } from "zod";

import { toUtcIso } from "@/utils/format";

/**
 * Trip form validation.
 *
 * The same rules the backend enforces, applied client-side so the driver gets
 * immediate, specific feedback. The backend remains authoritative - this layer
 * is for the experience, not for security.
 */

export const MAX_LOAD_LB = 80_000;
/** Matches the backend's `FORECAST_HORIZON_HOURS` default. */
export const FORECAST_HORIZON_HOURS = 120;
const PAST_GRACE_MINUTES = 60;

export const locationSchema = z.object({
  label: z.string().min(1),
  longitude: z.number().min(-180).max(180),
  latitude: z.number().min(-90).max(90),
});

export type LocationValue = z.infer<typeof locationSchema>;

export const CHECKPOINT_INTERVALS = [10, 25, 50] as const;

export const tripFormSchema = z
  .object({
    origin: locationSchema.nullable().refine((value) => value !== null, {
      message: "Choose an origin from the suggestions.",
    }),
    destination: locationSchema.nullable().refine((value) => value !== null, {
      message: "Choose a destination from the suggestions.",
    }),
    departureDate: z.string().min(1, "Pick a departure date."),
    departureTime: z.string().min(1, "Pick a departure time."),
    loadWeightLb: z
      .number({ message: "Enter the cargo weight in pounds." })
      .int("Enter a whole number of pounds.")
      .min(0, "Load weight cannot be negative.")
      .max(
        MAX_LOAD_LB,
        `Load weight cannot exceed ${MAX_LOAD_LB.toLocaleString("en-US")} lb.`,
      ),
    checkpointIntervalMiles: z.union([
      z.literal(10),
      z.literal(25),
      z.literal(50),
    ]),
  })
  .superRefine((values, ctx) => {
    if (values.origin && values.destination) {
      const sameSpot =
        Math.abs(values.origin.longitude - values.destination.longitude) <
          0.01 &&
        Math.abs(values.origin.latitude - values.destination.latitude) < 0.01;
      if (sameSpot) {
        ctx.addIssue({
          code: "custom",
          path: ["destination"],
          message: "Origin and destination must be different places.",
        });
      }
    }

    if (!values.departureDate || !values.departureTime) return;

    const departure = new Date(
      `${values.departureDate}T${values.departureTime}`,
    );
    if (Number.isNaN(departure.getTime())) {
      ctx.addIssue({
        code: "custom",
        path: ["departureTime"],
        message: "That is not a valid date and time.",
      });
      return;
    }

    const now = Date.now();
    if (departure.getTime() < now - PAST_GRACE_MINUTES * 60_000) {
      ctx.addIssue({
        code: "custom",
        path: ["departureTime"],
        message: "Departure is in the past. Pick a time from now onwards.",
      });
    }

    if (departure.getTime() > now + FORECAST_HORIZON_HOURS * 3_600_000) {
      ctx.addIssue({
        code: "custom",
        path: ["departureDate"],
        message: `Forecasts only reach ${FORECAST_HORIZON_HOURS / 24} days ahead.`,
      });
    }
  });

export type TripFormValues = z.input<typeof tripFormSchema>;

/** Convert validated form values into the API request body. */
export function toPlanRequest(values: TripFormValues) {
  return {
    origin: values.origin!,
    destination: values.destination!,
    departureTimeUtc: toUtcIso(values.departureDate, values.departureTime),
    loadWeightLb: values.loadWeightLb,
    checkpointIntervalMiles: values.checkpointIntervalMiles,
  };
}
