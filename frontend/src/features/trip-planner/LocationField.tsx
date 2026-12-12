import { useQuery } from "@tanstack/react-query";
import { Loader2, MapPin, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { ApiError } from "@/services/api";
import { geocode } from "@/services/routeguard";
import type { GeocodeCandidate } from "@/types";
import { cn } from "@/utils/cn";
import type { LocationValue } from "./schema";

/**
 * Address autocomplete combobox.
 *
 * Implements the WAI-ARIA combobox pattern: arrow keys move the active
 * option, Enter commits it, Escape closes the list, and the active option is
 * announced through `aria-activedescendant`.
 *
 * Requests are debounced and cached by query string, so repeatedly typing and
 * deleting the same text does not re-hit the geocoder.
 */
export function LocationField({
  id,
  label,
  placeholder,
  value,
  onChange,
  error,
  icon,
  disabled,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: LocationValue | null;
  onChange: (value: LocationValue | null) => void;
  error?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}) {
  const [text, setText] = useState(value?.label ?? "");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  // Keep the visible text in step when the value changes from outside
  // (for example when origin and destination are swapped).
  useEffect(() => {
    setText(value?.label ?? "");
  }, [value]);

  const debounced = useDebouncedValue(text.trim(), 280);
  const shouldSearch =
    open && debounced.length >= 2 && debounced !== value?.label;

  const { data, isFetching, error: queryError } = useQuery({
    queryKey: ["geocode", debounced],
    queryFn: ({ signal }) => geocode(debounced, signal),
    enabled: shouldSearch,
    staleTime: 5 * 60_000,
    retry: (count, failure) =>
      failure instanceof ApiError && failure.isRetryable && count < 1,
  });

  const results: GeocodeCandidate[] = data?.results ?? [];
  const showList = open && (results.length > 0 || isFetching || !!queryError);

  function commit(candidate: GeocodeCandidate) {
    onChange({
      label: candidate.label,
      longitude: candidate.longitude,
      latitude: candidate.latitude,
    });
    setText(candidate.label);
    setOpen(false);
    setActiveIndex(-1);
  }

  function clear() {
    onChange(null);
    setText("");
    setActiveIndex(-1);
    inputRef.current?.focus();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => Math.min(index + 1, results.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      if (open && activeIndex >= 0 && results[activeIndex]) {
        event.preventDefault();
        commit(results[activeIndex]);
      }
    } else if (event.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  const describedBy = error ? `${id}-error` : undefined;

  return (
    <div className="relative">
      <Label htmlFor={id} className="mb-1.5 block">
        {label}
      </Label>

      <div className="relative">
        {icon ? (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
            {icon}
          </span>
        ) : null}

        <Input
          id={id}
          ref={inputRef}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined
          }
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          placeholder={placeholder}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
            setActiveIndex(-1);
            if (value) onChange(null);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={handleKeyDown}
          className={cn(icon && "pl-9", text && "pr-9")}
        />

        {isFetching ? (
          <Loader2
            aria-hidden="true"
            className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted"
          />
        ) : text ? (
          <button
            type="button"
            onClick={clear}
            aria-label={`Clear ${label.toLowerCase()}`}
            className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted transition-colors hover:bg-slate-100 hover:text-navy"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>

      {error ? (
        <p id={describedBy} className="mt-1 text-xs text-[#DC2626]">
          {error}
        </p>
      ) : null}

      {showList ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-line bg-white py-1 shadow-lg rg-scroll"
        >
          {isFetching && results.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-muted">
              Searching locations...
            </li>
          ) : null}

          {queryError && results.length === 0 && !isFetching ? (
            <li className="px-3 py-2.5 text-sm text-muted">
              {queryError instanceof ApiError &&
              queryError.code === "provider_not_configured"
                ? "Geocoding is not configured on the server."
                : "No matching locations found."}
            </li>
          ) : null}

          {results.map((candidate, index) => (
            <li
              key={`${candidate.label}-${candidate.longitude}-${candidate.latitude}`}
              id={`${listId}-option-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              onMouseDown={(event) => {
                event.preventDefault();
                commit(candidate);
              }}
              onMouseEnter={() => setActiveIndex(index)}
              className={cn(
                "flex cursor-pointer items-start gap-2 px-3 py-2 text-sm",
                index === activeIndex
                  ? "bg-brand-soft text-brand"
                  : "text-navy hover:bg-slate-50",
              )}
            >
              <MapPin className="mt-0.5 size-3.5 shrink-0 opacity-60" />
              <span className="min-w-0 flex-1 leading-snug">
                {candidate.label}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
