/**
 * Trip simulation playback.
 *
 * Deliberately separate from the forecast timeline: that scrubs an absolute
 * clock over a 48-hour corridor preview and never changes the recommendation,
 * whereas this advances a vehicle along one route's own elapsed journey time.
 * Conflating them would imply the weather you see is the weather the truck
 * meets, which is only true at the checkpoint arrival times the risk engine
 * already used.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Checkpoint, TripRoute } from "@/types";
import type { RoutePosition } from "@/types";
import { positionAtElapsedSeconds } from "@/utils/routePosition";

export const SPEED_OPTIONS = [60, 240, 600, 1800] as const;
export type SimulationSpeed = (typeof SPEED_OPTIONS)[number];

export const DEFAULT_SPEED: SimulationSpeed = 240;

export interface SimulationState {
  running: boolean;
  /** Simulated seconds elapsed along the route. */
  elapsedSeconds: number;
  position: RoutePosition | null;
  progress: number;
  distanceTravelledMiles: number;
  distanceRemainingMiles: number;
  speed: SimulationSpeed;
  followCamera: boolean;
  /** The next checkpoint ahead, or null at journey end. */
  nextCheckpoint: Checkpoint | null;
  /** Risk at the most recently passed checkpoint. */
  currentCheckpoint: Checkpoint | null;
  finished: boolean;
}

export interface SimulationControls {
  play(): void;
  pause(): void;
  toggle(): void;
  restart(): void;
  setSpeed(speed: SimulationSpeed): void;
  setFollowCamera(follow: boolean): void;
  seek(elapsedSeconds: number): void;
}

/**
 * Respect the OS "reduce motion" setting.
 *
 * Read once per hook rather than via a live listener: changing the preference
 * mid-journey and having the truck stop would be more jarring than the motion.
 */
function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function useSimulation(
  route: TripRoute | null,
  active: boolean,
): [SimulationState, SimulationControls] {
  const [running, setRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [speed, setSpeedState] = useState<SimulationSpeed>(DEFAULT_SPEED);
  const [followCamera, setFollowCamera] = useState(true);

  const frameRef = useRef<number | null>(null);
  const lastTickRef = useRef<number | null>(null);
  const reducedMotion = useRef(prefersReducedMotion());

  const duration = route?.durationSeconds ?? 0;

  // Restarting whenever the selected route changes keeps the vehicle on the
  // route the user is actually looking at, rather than stranding it on a
  // polyline that is no longer highlighted.
  useEffect(() => {
    setElapsedSeconds(0);
    lastTickRef.current = null;
  }, [route?.id]);

  // Leaving simulation stops the clock; re-entering starts from the beginning.
  useEffect(() => {
    if (!active) {
      setRunning(false);
      setElapsedSeconds(0);
      lastTickRef.current = null;
    }
  }, [active]);

  useEffect(() => {
    if (!active || !running || duration <= 0) {
      lastTickRef.current = null;
      return;
    }

    // Reduced motion: advance in coarse steps on a timer instead of a
    // per-frame animation, so the journey still plays without continuous
    // movement.
    if (reducedMotion.current) {
      const timer = window.setInterval(() => {
        setElapsedSeconds((previous) => {
          const next = previous + speed * 0.5;
          if (next >= duration) {
            setRunning(false);
            return duration;
          }
          return next;
        });
      }, 500);
      return () => window.clearInterval(timer);
    }

    const step = (timestamp: number) => {
      const last = lastTickRef.current;
      lastTickRef.current = timestamp;
      if (last !== null) {
        // Clamp the delta so a backgrounded tab does not teleport the truck
        // to the destination when it regains focus.
        const deltaMs = Math.min(timestamp - last, 100);
        setElapsedSeconds((previous) => {
          const next = previous + (deltaMs / 1000) * speed;
          if (next >= duration) {
            setRunning(false);
            return duration;
          }
          return next;
        });
      }
      frameRef.current = requestAnimationFrame(step);
    };

    frameRef.current = requestAnimationFrame(step);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      lastTickRef.current = null;
    };
  }, [active, running, speed, duration]);

  const position = useMemo(() => {
    if (!route) return null;
    return positionAtElapsedSeconds(route, elapsedSeconds);
  }, [route, elapsedSeconds]);

  const { nextCheckpoint, currentCheckpoint } = useMemo(() => {
    if (!route || route.checkpoints.length === 0) {
      return { nextCheckpoint: null, currentCheckpoint: null };
    }
    let passed: Checkpoint | null = null;
    let upcoming: Checkpoint | null = null;
    for (const checkpoint of route.checkpoints) {
      if (checkpoint.elapsedSeconds <= elapsedSeconds) passed = checkpoint;
      else {
        upcoming = checkpoint;
        break;
      }
    }
    return { nextCheckpoint: upcoming, currentCheckpoint: passed };
  }, [route, elapsedSeconds]);

  const distanceTravelled = position?.distanceMiles ?? 0;

  const state: SimulationState = {
    running,
    elapsedSeconds,
    position,
    progress: duration > 0 ? Math.min(1, elapsedSeconds / duration) : 0,
    distanceTravelledMiles: distanceTravelled,
    distanceRemainingMiles: Math.max(0, (route?.distanceMiles ?? 0) - distanceTravelled),
    speed,
    followCamera,
    nextCheckpoint,
    currentCheckpoint,
    finished: duration > 0 && elapsedSeconds >= duration,
  };

  const play = useCallback(() => {
    setElapsedSeconds((previous) => (duration > 0 && previous >= duration ? 0 : previous));
    setRunning(true);
  }, [duration]);

  const controls: SimulationControls = {
    play,
    pause: useCallback(() => setRunning(false), []),
    toggle: useCallback(() => {
      setRunning((previous) => {
        if (previous) return false;
        setElapsedSeconds((value) => (duration > 0 && value >= duration ? 0 : value));
        return true;
      });
    }, [duration]),
    restart: useCallback(() => {
      setElapsedSeconds(0);
      lastTickRef.current = null;
      setRunning(true);
    }, []),
    setSpeed: useCallback((next: SimulationSpeed) => setSpeedState(next), []),
    setFollowCamera: useCallback((follow: boolean) => setFollowCamera(follow), []),
    seek: useCallback(
      (next: number) => setElapsedSeconds(Math.max(0, Math.min(duration, next))),
      [duration],
    ),
  };

  return [state, controls];
}
