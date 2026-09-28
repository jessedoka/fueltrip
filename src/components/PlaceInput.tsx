"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Place } from "@/lib/types";

interface Props {
  label: string;
  icon: "start" | "end";
  value: Place | null;
  onChange: (place: Place | null) => void;
  placeholder: string;
  action?: React.ReactNode;
}

/**
 * Text input with place suggestions. The text box owns its own state after mount;
 * when the parent sets a place from outside (swap, "use my location") it remounts
 * the input with a new `key`.
 */
export default function PlaceInput({ label, icon, value, onChange, placeholder, action }: Props) {
  const id = useId();
  const [text, setText] = useState(value?.label ?? "");
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const lastPicked = useRef(value?.label ?? "");

  useEffect(() => {
    const q = text.trim();
    if (q.length < 2 || q === lastPicked.current) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        const body = (await res.json()) as { results: Place[] };
        setResults(body.results ?? []);
        setActive(0);
        setOpen(true);
      } catch {
        // Aborted or offline; keep whatever we had.
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text]);

  const pick = (place: Place) => {
    lastPicked.current = place.label;
    setText(place.label);
    setResults([]);
    setOpen(false);
    onChange(place);
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="flex items-center gap-3 rounded-lg border border-neutral-300 bg-white px-3 py-2.5 focus-within:border-neutral-900 focus-within:ring-1 focus-within:ring-neutral-900">
        <span className={icon === "start" ? "ft-icon-start" : "ft-icon-end"} aria-hidden />
        <input
          id={id}
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-neutral-400"
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (value) onChange(null);
          }}
          onFocus={() => results.length && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (!open || results.length === 0) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => (a + 1) % results.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a - 1 + results.length) % results.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(results[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {loading && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-700" />}
        {action}
      </div>
      {open && results.length > 0 && (
        <ul
          id={`${id}-list`}
          role="listbox"
          className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-neutral-200 bg-white py-1 shadow-lg"
        >
          {results.map((r, i) => (
            <li
              key={`${r.label}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`cursor-pointer px-3 py-2 text-sm ${i === active ? "bg-neutral-100" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(r);
              }}
              onMouseEnter={() => setActive(i)}
            >
              {r.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
