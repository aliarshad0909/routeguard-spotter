import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useReducer,
  type Dispatch,
  type ReactNode,
} from "react";

import type { Checkpoint, HeatmapMetric, TripPlan, TripRoute } from "@/types";

/**
 * UI session state.
 *
 * Server state (the plan itself, corridor weather) lives in TanStack Query.
 * This holds only what the user has *chosen*: which route is selected, which
 * checkpoint is open, which layers are visible and where the forecast slider
 * sits.
 *
 * It is a reducer rather than a pile of `useState` calls so that related
 * transitions stay atomic - selecting a route must also close any open
 * checkpoint popup, and loading a new plan must reset the timeline.
 */

export interface CheckpointSelection {
  routeId: string;
  checkpointIndex: number;
}

interface TripState {
  plan: TripPlan | null;
  /** The plan whose results are currently on screen, even while refetching. */
  isStale: boolean;
  selectedRouteId: string | null;
  selectedCheckpoint: CheckpointSelection | null;
  layers: { routes: boolean; checkpoints: boolean; heatmap: boolean };
  heatmapMetric: HeatmapMetric;
  timeline: { hourIndex: number; playing: boolean };
}

type TripAction =
  | { type: "planLoaded"; plan: TripPlan }
  | { type: "planPending" }
  | { type: "planCleared" }
  | { type: "selectRoute"; routeId: string }
  | { type: "selectCheckpoint"; selection: CheckpointSelection | null }
  | { type: "toggleLayer"; layer: keyof TripState["layers"] }
  | { type: "setHeatmapMetric"; metric: HeatmapMetric }
  | { type: "setHour"; hourIndex: number }
  | { type: "setPlaying"; playing: boolean };

const INITIAL_STATE: TripState = {
  plan: null,
  isStale: false,
  selectedRouteId: null,
  selectedCheckpoint: null,
  layers: { routes: true, checkpoints: true, heatmap: true },
  heatmapMetric: "riskIndex",
  timeline: { hourIndex: 0, playing: false },
};

function reducer(state: TripState, action: TripAction): TripState {
  switch (action.type) {
    case "planPending":
      // Previous results stay visible, but are explicitly marked stale so the
      // UI can say so rather than silently showing outdated risk.
      return { ...state, isStale: state.plan !== null };

    case "planLoaded": {
      const recommended =
        action.plan.recommendation.recommendedRouteId ??
        action.plan.routes[0]?.id ??
        null;
      return {
        ...state,
        plan: action.plan,
        isStale: false,
        selectedRouteId: recommended,
        selectedCheckpoint: null,
        timeline: { hourIndex: 0, playing: false },
      };
    }

    case "planCleared":
      return { ...INITIAL_STATE, layers: state.layers };

    case "selectRoute":
      if (state.selectedRouteId === action.routeId) return state;
      return {
        ...state,
        selectedRouteId: action.routeId,
        selectedCheckpoint: null,
      };

    case "selectCheckpoint":
      return {
        ...state,
        selectedCheckpoint: action.selection,
        selectedRouteId: action.selection?.routeId ?? state.selectedRouteId,
      };

    case "toggleLayer":
      return {
        ...state,
        layers: {
          ...state.layers,
          [action.layer]: !state.layers[action.layer],
        },
      };

    case "setHeatmapMetric":
      return { ...state, heatmapMetric: action.metric };

    case "setHour":
      return {
        ...state,
        timeline: { ...state.timeline, hourIndex: action.hourIndex },
      };

    case "setPlaying":
      return {
        ...state,
        timeline: { ...state.timeline, playing: action.playing },
      };

    default:
      return state;
  }
}

interface TripContextValue extends TripState {
  dispatch: Dispatch<TripAction>;
  selectedRoute: TripRoute | null;
  selectedCheckpointData: Checkpoint | null;
  selectRoute: (routeId: string) => void;
  selectCheckpoint: (selection: CheckpointSelection | null) => void;
  toggleLayer: (layer: keyof TripState["layers"]) => void;
}

const TripContext = createContext<TripContextValue | null>(null);

export function TripProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, INITIAL_STATE);

  const selectedRoute = useMemo(
    () =>
      state.plan?.routes.find((route) => route.id === state.selectedRouteId) ??
      null,
    [state.plan, state.selectedRouteId],
  );

  const selectedCheckpointData = useMemo(() => {
    if (!state.selectedCheckpoint || !state.plan) return null;
    const route = state.plan.routes.find(
      (candidate) => candidate.id === state.selectedCheckpoint!.routeId,
    );
    return (
      route?.checkpoints.find(
        (checkpoint) =>
          checkpoint.index === state.selectedCheckpoint!.checkpointIndex,
      ) ?? null
    );
  }, [state.plan, state.selectedCheckpoint]);

  const selectRoute = useCallback(
    (routeId: string) => dispatch({ type: "selectRoute", routeId }),
    [],
  );
  const selectCheckpoint = useCallback(
    (selection: CheckpointSelection | null) =>
      dispatch({ type: "selectCheckpoint", selection }),
    [],
  );
  const toggleLayer = useCallback(
    (layer: keyof TripState["layers"]) =>
      dispatch({ type: "toggleLayer", layer }),
    [],
  );

  const value = useMemo<TripContextValue>(
    () => ({
      ...state,
      dispatch,
      selectedRoute,
      selectedCheckpointData,
      selectRoute,
      selectCheckpoint,
      toggleLayer,
    }),
    [
      state,
      selectedRoute,
      selectedCheckpointData,
      selectRoute,
      selectCheckpoint,
      toggleLayer,
    ],
  );

  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
}

export function useTrip(): TripContextValue {
  const context = useContext(TripContext);
  if (!context) {
    throw new Error("useTrip must be used inside a TripProvider.");
  }
  return context;
}
