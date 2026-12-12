import { useCallback, useEffect, useRef, useState } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";

import { Alert } from "@/components/ui/alert";
import type { TripRoute } from "@/types";

import {
  enterFollowView,
  followVehicle,
  restoreCamera,
  snapshotCamera,
  type CameraSnapshot,
} from "./camera";
import { SimulationPanel } from "./SimulationPanel";
import { TRUCK_LAYER_ID } from "./constants";
import type { TruckLayerHandle } from "./truckLayer";
import { useSimulation } from "./useSimulation";

type LoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready" }
  | { status: "failed"; reason: string };

/**
 * Whether this device can run the 3D layer at all.
 *
 * MapLibre already requires WebGL, so reaching here usually means yes - but a
 * software rasteriser or a blocked context would otherwise fail deep inside
 * three.js with an unhelpful error, and the brief requires a working 2D
 * fallback rather than a broken map.
 */
function webglAvailable(map: MapLibreMap | null): boolean {
  if (!map) return false;
  try {
    const canvas = map.getCanvas();
    const context =
      canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    return Boolean(context);
  } catch {
    return false;
  }
}

interface TripSimulationProps {
  map: MapLibreMap | null;
  mapReady: boolean;
  route: TripRoute | null;
  active: boolean;
  onExit: () => void;
}

/**
 * Owns the lifetime of the 3D truck layer.
 *
 * The layer is created on first activation and **kept** across pause/exit
 * cycles until unmount, because re-parsing the GLB on every toggle is both
 * slow and the usual source of duplicate models. Exiting hides it; unmounting
 * disposes it.
 */
export function TripSimulation({
  map,
  mapReady,
  route,
  active,
  onExit,
}: TripSimulationProps) {
  const [state, controls] = useSimulation(route, active);
  const [load, setLoad] = useState<LoadState>({ status: "idle" });
  const [diagnostics, setDiagnostics] = useState<{
    triangles: number;
    drawCalls: number;
  } | null>(null);

  const handleRef = useRef<TruckLayerHandle | null>(null);
  // Guards a single load attempt. A state flag cannot do this job: putting
  // `load.status` in the effect's dependencies makes setting it to "loading"
  // re-run the effect, which fires the previous cleanup and cancels the very
  // load it just started.
  const startedRef = useRef(false);
  const cameraRef = useRef<CameraSnapshot | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // --- Load the layer on first activation --------------------------------
  useEffect(() => {
    if (!active || !map || !mapReady) return;
    if (handleRef.current || startedRef.current) return;

    if (!webglAvailable(map)) {
      startedRef.current = false;
      setLoad({
        status: "failed",
        reason:
          "This device does not provide a usable WebGL context, so the 3D preview is unavailable. The 2D map is unaffected.",
      });
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    startedRef.current = true;
    setLoad({ status: "loading" });

    let cancelled = false;
    void (async () => {
      try {
        const { loadTruckLayer } = await import("./truckLayer");
        const handle = await loadTruckLayer(map, { signal: controller.signal });
        if (cancelled || controller.signal.aborted) {
          handle.dispose();
          return;
        }
        if (!map.getLayer(TRUCK_LAYER_ID)) map.addLayer(handle.layer);
        handleRef.current = handle;
        setDiagnostics({
          triangles: handle.triangles,
          drawCalls: handle.drawCalls,
        });
        setLoad({ status: "ready" });
      } catch (error) {
        startedRef.current = false;
        if (cancelled || controller.signal.aborted) return;
        setLoad({
          status: "failed",
          reason:
            error instanceof Error && /fetch|404|network/i.test(error.message)
              ? "The 3D truck model could not be downloaded. The 2D map is unaffected."
              : "The 3D preview could not start on this device. The 2D map is unaffected.",
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [active, map, mapReady]);

  // --- Dispose on unmount -------------------------------------------------
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      const handle = handleRef.current;
      const instance = map;
      if (handle && instance) {
        if (instance.getLayer(TRUCK_LAYER_ID)) instance.removeLayer(TRUCK_LAYER_ID);
        handle.dispose();
      }
      handleRef.current = null;
    };
    // `map` is stable for the lifetime of the map instance.
  }, [map]);

  // --- Camera: snapshot on enter, restore on exit -------------------------
  useEffect(() => {
    if (!map || !mapReady) return;

    if (active) {
      if (!cameraRef.current) cameraRef.current = snapshotCamera(map);
      return;
    }

    handleRef.current?.setVisible(false);
    const snapshot = cameraRef.current;
    cameraRef.current = null;
    if (snapshot) restoreCamera(map, snapshot);
  }, [active, map, mapReady]);

  // First position: move into the chase view once the model is ready.
  const enteredRef = useRef(false);
  useEffect(() => {
    if (!active) {
      enteredRef.current = false;
      return;
    }
    if (load.status !== "ready" || !map || !state.position || enteredRef.current) return;
    enteredRef.current = true;
    handleRef.current?.setVisible(true);
    if (state.followCamera) enterFollowView(map, state.position);
  }, [active, load.status, map, state.position, state.followCamera]);

  // --- Drive the model ----------------------------------------------------
  useEffect(() => {
    const handle = handleRef.current;
    if (!handle || !active || !state.position) return;
    handle.setPosition(state.position);
    if (state.followCamera && map && enteredRef.current) {
      followVehicle(map, state.position);
    }
    // A custom layer only redraws when the map does, so the frame produced by
    // the simulation clock has to ask for one.
    map?.triggerRepaint();
  }, [active, map, state.position, state.followCamera]);

  const handleExit = useCallback(() => {
    controls.pause();
    handleRef.current?.setVisible(false);
    onExit();
  }, [controls, onExit]);

  if (!active || !route) return null;

  return (
    <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-col gap-2">
      {load.status === "failed" ? (
        <div className="pointer-events-auto w-[min(23rem,calc(100vw-2rem))]">
          <Alert tone="warning" title="3D preview unavailable">
            {load.reason}
          </Alert>
          <button
            type="button"
            onClick={handleExit}
            className="mt-2 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-navy"
          >
            Back to the map
          </button>
        </div>
      ) : load.status === "loading" ? (
        <div
          className="pointer-events-auto rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-sm text-slate-600 shadow-lg"
          role="status"
        >
          Loading the 3D truck...
        </div>
      ) : (
        <SimulationPanel
          route={route}
          state={state}
          controls={controls}
          onExit={handleExit}
          diagnostics={import.meta.env.DEV ? diagnostics : null}
        />
      )}
    </div>
  );
}
