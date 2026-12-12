import { Box, Layers, Maximize2, Minus, Plus, RotateCcw } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { useTrip } from "@/app/trip-context";
import { useIsCompact } from "@/hooks/useMediaQuery";
import { cn } from "@/utils/cn";

/**
 * Zoom, framing and layer-visibility controls.
 *
 * On compact viewports the layer panel collapses behind a button: the bottom
 * sheet covers the lower map there, and an always-open panel would either be
 * unreachable underneath it or crowd out the map entirely.
 */
export function MapControls({
  onZoomIn,
  onZoomOut,
  onFitRoutes,
  onResetView,
  canFit,
  canSimulate,
  simulating,
  onToggleSimulation,
}: {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitRoutes: () => void;
  onResetView: () => void;
  canFit: boolean;
  canSimulate: boolean;
  simulating: boolean;
  onToggleSimulation: () => void;
}) {
  const { layers, toggleLayer } = useTrip();
  const isCompact = useIsCompact();
  const [panelOpen, setPanelOpen] = useState(false);
  const showPanel = isCompact ? panelOpen : true;

  return (
    <div className="pointer-events-none absolute right-3 top-3 z-10 flex flex-col items-end gap-2">
      <div className="pointer-events-auto flex flex-col overflow-hidden rounded-lg border border-line bg-white shadow-sm">
        <Tooltip content="Zoom in" side="left">
          <Button
            variant="ghost"
            size="icon"
            onClick={onZoomIn}
            aria-label="Zoom in"
            className="rounded-none border-b border-line"
          >
            <Plus />
          </Button>
        </Tooltip>
        <Tooltip content="Zoom out" side="left">
          <Button
            variant="ghost"
            size="icon"
            onClick={onZoomOut}
            aria-label="Zoom out"
            className="rounded-none"
          >
            <Minus />
          </Button>
        </Tooltip>
      </div>

      <div className="pointer-events-auto flex flex-col overflow-hidden rounded-lg border border-line bg-white shadow-sm">
        <Tooltip content="Fit all routes" side="left">
          <Button
            variant="ghost"
            size="icon"
            onClick={onFitRoutes}
            disabled={!canFit}
            aria-label="Fit all routes in view"
            className="rounded-none border-b border-line"
          >
            <Maximize2 />
          </Button>
        </Tooltip>
        <Tooltip content="Reset view" side="left">
          <Button
            variant="ghost"
            size="icon"
            onClick={onResetView}
            aria-label="Reset map view"
            className="rounded-none"
          >
            <RotateCcw />
          </Button>
        </Tooltip>
      </div>

      <Tooltip
        content={simulating ? "Exit trip simulation" : "Preview this trip in 3D"}
        side="left"
      >
        <Button
          variant={simulating ? "primary" : "secondary"}
          size="icon"
          onClick={onToggleSimulation}
          disabled={!canSimulate}
          aria-pressed={simulating}
          aria-label={
            simulating ? "Exit trip simulation" : "Start trip simulation"
          }
          className="pointer-events-auto"
        >
          <Box />
        </Button>
      </Tooltip>

      {isCompact ? (
        <Button
          variant="secondary"
          size="icon"
          onClick={() => setPanelOpen((open) => !open)}
          aria-expanded={panelOpen}
          aria-controls="map-layer-panel"
          aria-label="Map layers"
          className="pointer-events-auto"
        >
          <Layers />
        </Button>
      ) : null}

      <fieldset
        id="map-layer-panel"
        hidden={!showPanel}
        className={cn(
          "pointer-events-auto w-[168px] rounded-lg border border-line bg-white p-2.5 shadow-sm",
          !showPanel && "hidden",
        )}
      >
        <legend className="sr-only">Map layers</legend>
        {!isCompact ? (
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
            <Layers className="size-3" aria-hidden="true" />
            Layers
          </p>
        ) : null}
        <div className="space-y-2">
          <LayerToggle
            id="layer-routes"
            label="Routes"
            checked={layers.routes}
            onChange={() => toggleLayer("routes")}
          />
          <LayerToggle
            id="layer-checkpoints"
            label="Checkpoints"
            checked={layers.checkpoints}
            onChange={() => toggleLayer("checkpoints")}
          />
          <LayerToggle
            id="layer-heatmap"
            label="Weather"
            checked={layers.heatmap}
            onChange={() => toggleLayer("heatmap")}
          />
        </div>
      </fieldset>
    </div>
  );
}

function LayerToggle({
  id,
  label,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={id} className="cursor-pointer text-xs text-navy">
        {label}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
