/**
 * Formatting helpers.
 *
 * Time zones: the backend speaks UTC exclusively. Every timestamp shown to the
 * user is converted here into one explicit zone and always labelled with it, so
 * "arrives 11:00" is never ambiguous.
 */

/** The viewer's IANA time zone, e.g. "America/Chicago". */
export const LOCAL_TIME_ZONE =
  Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Short zone label, e.g. "CST". */
export function timeZoneAbbreviation(
  timeZone: string = LOCAL_TIME_ZONE,
  at: Date = new Date(),
): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "short",
  }).formatToParts(at);
  return parts.find((part) => part.type === "timeZoneName")?.value ?? "";
}

export function formatTime(iso: string | null, timeZone = LOCAL_TIME_ZONE): string {
  if (!iso) return "--:--";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatDayTime(
  iso: string | null,
  timeZone = LOCAL_TIME_ZONE,
): string {
  if (!iso) return "--";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatDateTime(
  iso: string | null,
  timeZone = LOCAL_TIME_ZONE,
): string {
  if (!iso) return "--";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds / 60));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

export function formatMiles(miles: number, digits = 0): string {
  return `${miles.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} mi`;
}

export function formatPounds(pounds: number): string {
  return `${Math.round(pounds).toLocaleString("en-US")} lb`;
}

export function formatPercent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

/** Weather values, with an explicit dash when the forecast is missing. */
export function formatWind(mph: number | null): string {
  return mph === null ? "--" : `${mph.toFixed(0)} mph`;
}

export function formatPrecip(inchesPerHour: number | null): string {
  if (inchesPerHour === null) return "--";
  if (inchesPerHour === 0) return "0 in/hr";
  return `${inchesPerHour.toFixed(2)} in/hr`;
}

export function formatTemperature(fahrenheit: number | null): string {
  return fahrenheit === null ? "--" : `${Math.round(fahrenheit)}°F`;
}

/** Compass point for a wind direction in degrees. */
export function formatBearing(degrees: number | null): string {
  if (degrees === null) return "";
  const points = [
    "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
    "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
  ];
  return points[Math.round(((degrees % 360) / 22.5)) % 16];
}

/** Build the UTC ISO instant the API expects from local date and time inputs. */
export function toUtcIso(date: string, time: string): string {
  // `new Date("2026-06-01T08:30")` is parsed in the viewer's local zone, which
  // is exactly what the driver means when they type a departure time.
  const local = new Date(`${date}T${time}`);
  return local.toISOString();
}

/** Today's date as `YYYY-MM-DD` in the viewer's zone, for date input bounds. */
export function todayIsoDate(now: Date = new Date()): string {
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

/** `HH:MM` for a Date in the viewer's zone. */
export function clockValue(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes(),
  ).padStart(2, "0")}`;
}
