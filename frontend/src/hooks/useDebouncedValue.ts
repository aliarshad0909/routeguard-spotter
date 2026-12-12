import { useEffect, useState } from "react";

/**
 * Debounce a rapidly changing value.
 *
 * Used for address autocomplete so a typed query issues one request after the
 * user pauses, rather than one per keystroke.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
