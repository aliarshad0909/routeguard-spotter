import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react";
import { useEffect, type ReactElement, type ReactNode } from "react";

import { TripProvider, useTrip } from "@/app/trip-context";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { TripPlan } from "@/types";

/** Render a component inside the providers the app supplies in production. */
export function renderWithProviders(
  ui: ReactElement,
  options?: Omit<RenderOptions, "wrapper">,
) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: 0 },
      mutations: { retry: false },
    },
  });

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <TripProvider>{children}</TripProvider>
        </TooltipProvider>
      </QueryClientProvider>
    );
  }

  return { client, ...render(ui, { wrapper: Wrapper, ...options }) };
}

/**
 * Load a plan into the session exactly as the app does after a successful
 * request, so tests exercise the same state transition (including the default
 * selection of the recommended route) rather than a hand-built state.
 */
function LoadPlan({ plan, children }: { plan: TripPlan; children: ReactNode }) {
  const { dispatch, plan: current } = useTrip();

  useEffect(() => {
    dispatch({ type: "planLoaded", plan });
  }, [dispatch, plan]);

  return current ? <>{children}</> : null;
}

export function renderWithPlan(
  ui: ReactElement,
  plan: TripPlan,
  options?: Omit<RenderOptions, "wrapper">,
) {
  return renderWithProviders(<LoadPlan plan={plan}>{ui}</LoadPlan>, options);
}
