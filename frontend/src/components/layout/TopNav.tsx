import { useQuery } from "@tanstack/react-query";
import { CloudSun, ShieldCheck, TriangleAlert } from "lucide-react";

import { useTrip } from "@/app/trip-context";
import { Tooltip } from "@/components/ui/tooltip";
import { fetchHealth } from "@/services/routeguard";
import { cn } from "@/utils/cn";
import { formatTime } from "@/utils/format";

/**
 * Application header.
 *
 * The status pill reports real, observed state - whether the API answered and
 * whether routing is backed by a live provider or by development fixtures. It
 * is never a decorative "live" badge.
 */
export function TopNav() {
  const { plan } = useTrip();

  const { data: health, isError } = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => fetchHealth(signal),
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: 1,
  });

  const routingLive = plan?.meta.routingIsLive ?? null;
  const apiReachable = !isError && Boolean(health);

  let tone: "ok" | "warn" | "down";
  let text: string;
  let detail: string;

  if (!apiReachable) {
    tone = "down";
    text = "API unreachable";
    detail = "The RouteGuard backend did not respond. Check that it is running.";
  } else if (routingLive === false) {
    tone = "warn";
    text = "Fixture routing";
    detail =
      "Routes come from recorded development fixtures, not a live routing provider. Weather is live from Open-Meteo.";
  } else if (routingLive === true) {
    tone = "ok";
    text = "Live data";
    detail = `Routing via ${plan?.meta.routingProvider}, weather via ${plan?.meta.weatherProvider}.`;
  } else {
    tone = health?.providers.routingConfigured ? "ok" : "warn";
    text = health?.providers.routingConfigured
      ? "API connected"
      : "Routing not configured";
    detail = health?.providers.routingConfigured
      ? `Routing provider: ${health.providers.routing}. Plan a trip to compare routes.`
      : "Set TOMTOM_API_KEY on the server to enable live routing and geocoding.";
  }

  const Icon = tone === "ok" ? ShieldCheck : TriangleAlert;

  return (
    <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-white px-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-6">
        <a
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <span
            aria-hidden="true"
            className="grid size-7 place-items-center rounded-lg bg-brand text-white"
          >
            <CloudSun className="size-4" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-navy">
            RouteGuard
          </span>
        </a>

        <nav aria-label="Sections" className="hidden sm:block">
          <span
            aria-current="page"
            className="rounded-md bg-brand-soft px-2.5 py-1 text-[13px] font-medium text-brand"
          >
            Trip Planner
          </span>
        </nav>
      </div>

      <div className="flex min-w-0 items-center gap-3">
        {plan?.meta.weatherRetrievedAt ? (
          <span className="hidden text-[11px] text-muted md:inline">
            Forecast retrieved {formatTime(plan.meta.weatherRetrievedAt)}
          </span>
        ) : null}

        <Tooltip content={detail} side="bottom">
          <span
            className={cn(
              "flex shrink-0 cursor-default items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
              tone === "ok" && "border-brand/25 bg-brand-soft text-brand",
              tone === "warn" &&
                "border-[#EAB308]/40 bg-[#EAB308]/10 text-[#854D0E]",
              tone === "down" &&
                "border-[#DC2626]/30 bg-[#DC2626]/10 text-[#B91C1C]",
            )}
          >
            <Icon className="size-3" aria-hidden="true" />
            {text}
          </span>
        </Tooltip>
      </div>
    </header>
  );
}
