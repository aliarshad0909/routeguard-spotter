import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/services/api";
import { TripProvider } from "./trip-context";

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Retrying a validation failure or a missing key is pointless; only
        // transient provider and network faults are worth a second attempt.
        retry: (failureCount, error) =>
          error instanceof ApiError && error.isRetryable && failureCount < 2,
        refetchOnWindowFocus: false,
        staleTime: 60_000,
      },
      mutations: { retry: false },
    },
  });
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);

  return (
    <QueryClientProvider client={client}>
      <TooltipProvider delayDuration={200} skipDelayDuration={400}>
        <TripProvider>{children}</TripProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
