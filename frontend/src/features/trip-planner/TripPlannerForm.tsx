import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowUpDown,
  Calendar,
  CircleDot,
  Clock,
  Loader2,
  MapPin,
  Route as RouteIcon,
  Weight,
} from "lucide-react";
import { Controller, useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import {
  LOCAL_TIME_ZONE,
  clockValue,
  timeZoneAbbreviation,
  todayIsoDate,
} from "@/utils/format";
import { LocationField } from "./LocationField";
import {
  CHECKPOINT_INTERVALS,
  MAX_LOAD_LB,
  tripFormSchema,
  type TripFormValues,
} from "./schema";

function defaultValues(): TripFormValues {
  // Default to the next whole hour, which is both valid and realistic.
  const soon = new Date(Date.now() + 60 * 60_000);
  soon.setMinutes(0, 0, 0);
  return {
    origin: null,
    destination: null,
    departureDate: todayIsoDate(soon),
    departureTime: clockValue(soon),
    loadWeightLb: 42_000,
    checkpointIntervalMiles: 25,
  };
}

export function TripPlannerForm({
  onSubmit,
  isSubmitting,
}: {
  onSubmit: (values: TripFormValues) => void;
  isSubmitting: boolean;
}) {
  const {
    control,
    handleSubmit,
    register,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<TripFormValues>({
    resolver: zodResolver(tripFormSchema),
    defaultValues: defaultValues(),
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  const zone = timeZoneAbbreviation();

  function swapEndpoints() {
    const { origin, destination } = getValues();
    setValue("origin", destination, { shouldValidate: false });
    setValue("destination", origin, { shouldValidate: false });
  }

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      aria-label="Plan a trip"
      className="space-y-4"
    >
      <div className="relative space-y-3">
        <Controller
          control={control}
          name="origin"
          render={({ field }) => (
            <LocationField
              id="origin"
              label="Origin"
              placeholder="City, state or address"
              icon={<CircleDot className="size-4" />}
              value={field.value}
              onChange={field.onChange}
              error={errors.origin?.message}
              disabled={isSubmitting}
            />
          )}
        />

        <div className="flex justify-end">
          <Tooltip content="Swap origin and destination">
            <Button
              type="button"
              variant="secondary"
              size="icon"
              onClick={swapEndpoints}
              disabled={isSubmitting}
              aria-label="Swap origin and destination"
              className="-my-1 h-8 w-8"
            >
              <ArrowUpDown className="size-3.5" />
            </Button>
          </Tooltip>
        </div>

        <Controller
          control={control}
          name="destination"
          render={({ field }) => (
            <LocationField
              id="destination"
              label="Destination"
              placeholder="City, state or address"
              icon={<MapPin className="size-4" />}
              value={field.value}
              onChange={field.onChange}
              error={errors.destination?.message}
              disabled={isSubmitting}
            />
          )}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="departureDate" className="mb-1.5 block">
            Departure date
          </Label>
          <div className="relative">
            <Calendar
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <Input
              id="departureDate"
              type="date"
              min={todayIsoDate()}
              disabled={isSubmitting}
              aria-invalid={errors.departureDate ? true : undefined}
              aria-describedby={
                errors.departureDate ? "departureDate-error" : undefined
              }
              className="pl-9"
              {...register("departureDate")}
            />
          </div>
          {errors.departureDate ? (
            <p id="departureDate-error" className="mt-1 text-xs text-[#DC2626]">
              {errors.departureDate.message}
            </p>
          ) : null}
        </div>

        <div>
          <Label htmlFor="departureTime" className="mb-1.5 block">
            Time ({zone})
          </Label>
          <div className="relative">
            <Clock
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <Input
              id="departureTime"
              type="time"
              disabled={isSubmitting}
              aria-invalid={errors.departureTime ? true : undefined}
              aria-describedby={
                errors.departureTime ? "departureTime-error" : undefined
              }
              className="pl-9"
              {...register("departureTime")}
            />
          </div>
          {errors.departureTime ? (
            <p id="departureTime-error" className="mt-1 text-xs text-[#DC2626]">
              {errors.departureTime.message}
            </p>
          ) : null}
        </div>
      </div>

      <p className="-mt-1 text-[11px] leading-relaxed text-muted">
        Times are entered and shown in {LOCAL_TIME_ZONE} ({zone}). Forecasts are
        matched to each checkpoint&apos;s estimated arrival time.
      </p>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="loadWeightLb" className="mb-1.5 block">
            Load weight
          </Label>
          <div className="relative">
            <Weight
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            />
            <Input
              id="loadWeightLb"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_LOAD_LB}
              step={500}
              disabled={isSubmitting}
              aria-invalid={errors.loadWeightLb ? true : undefined}
              aria-describedby={
                errors.loadWeightLb ? "loadWeightLb-error" : "loadWeightLb-hint"
              }
              className="pl-9 pr-8 tabular"
              {...register("loadWeightLb", { valueAsNumber: true })}
            />
            <span
              aria-hidden="true"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted"
            >
              lb
            </span>
          </div>
          {errors.loadWeightLb ? (
            <p id="loadWeightLb-error" className="mt-1 text-xs text-[#DC2626]">
              {errors.loadWeightLb.message}
            </p>
          ) : (
            <p id="loadWeightLb-hint" className="mt-1 text-[11px] text-muted">
              Cargo only
            </p>
          )}
        </div>

        <div>
          <Label htmlFor="checkpointIntervalMiles" className="mb-1.5 block">
            Checkpoints
          </Label>
          <Controller
            control={control}
            name="checkpointIntervalMiles"
            render={({ field }) => (
              <Select
                value={String(field.value)}
                onValueChange={(next) => field.onChange(Number(next))}
                disabled={isSubmitting}
              >
                <SelectTrigger
                  id="checkpointIntervalMiles"
                  aria-label="Weather checkpoint interval"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHECKPOINT_INTERVALS.map((interval) => (
                    <SelectItem key={interval} value={String(interval)}>
                      Every {interval} miles
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <p className="mt-1 text-[11px] text-muted">Sampling interval</p>
        </div>
      </div>

      <Button
        type="submit"
        size="lg"
        disabled={isSubmitting}
        className="w-full"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="animate-spin" aria-hidden="true" />
            Comparing routes...
          </>
        ) : (
          <>
            <RouteIcon aria-hidden="true" />
            Compare routes
          </>
        )}
      </Button>
    </form>
  );
}
