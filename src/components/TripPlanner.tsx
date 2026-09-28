"use client";

import dynamic from "next/dynamic";
import { useMemo, useState, useSyncExternalStore } from "react";
import PlaceInput from "./PlaceInput";
import PlanDetails from "./PlanDetails";
import { formatDistance, formatDuration, formatMoney, type Units } from "@/lib/format";
import type { Place, PlanResponse, Preference, Vehicle } from "@/lib/types";
import { mpgToLPer100km, rangeKm, VEHICLE_PRESETS } from "@/lib/vehicles";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-neutral-100" />,
});

const PANEL_WIDTH = 400;
const SETTINGS_KEY = "fueltrip:settings";

const PREFERENCES: { id: Preference; label: string; hint: string }[] = [
  { id: "cheapest", label: "Cheapest", hint: "Lowest fuel bill, even if it means an extra stop" },
  { id: "balanced", label: "Balanced", hint: "Saves money when it doesn't cost much time" },
  { id: "fastest", label: "Fastest", hint: "Fewest, quickest stops" },
];

interface Settings {
  vehicle: Vehicle;
  startFuelPct: number;
  arrivalFuelPct: number;
  preference: Preference;
  units: Units;
}

const DEFAULT_SETTINGS: Settings = {
  vehicle: VEHICLE_PRESETS[1],
  startFuelPct: 50,
  arrivalFuelPct: 15,
  preference: "balanced",
  units: "mi",
};

export default function TripPlanner() {
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [inputsKey, setInputsKey] = useState(0);
  const [departAt, setDepartAt] = useState<string>("");
  const [response, setResponse] = useState<PlanResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showResults, setShowResults] = useState(false);

  const [settings, setSettings] = useStoredSettings();
  const update = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSettings((s) => ({ ...s, [key]: value }));
  const updateVehicle = (patch: Partial<Vehicle>) =>
    setSettings((s) => ({ ...s, vehicle: { ...s.vehicle, ...patch } }));

  const { vehicle, startFuelPct, arrivalFuelPct, preference, units } = settings;
  const canPlan = !!from && !!to && !loading;

  async function plan(pref: Preference = preference) {
    if (!from || !to) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          from,
          to,
          vehicle,
          startFuelPct,
          arrivalFuelPct,
          preference: pref,
          departAt: departAt ? new Date(departAt).toISOString() : undefined,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Something went wrong.");
      const data = body as PlanResponse;
      setResponse(data);
      setSelectedId(data.recommendedId);
      setShowResults(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const selectedRoute = useMemo(
    () => response?.routes.find((r) => r.id === selectedId) ?? null,
    [response, selectedId],
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-neutral-100 md:block md:relative">
      <div className="relative h-[42dvh] shrink-0 md:absolute md:inset-0 md:h-auto">
        <MapView
          from={from}
          to={to}
          routes={showResults ? (response?.routes ?? []) : []}
          selectedId={selectedId}
          onSelectRoute={setSelectedId}
          paddingLeft={PANEL_WIDTH + 16}
        />
      </div>

      <aside className="relative z-10 flex min-h-0 flex-1 flex-col md:absolute md:top-4 md:bottom-4 md:left-4 md:flex-none">
        <div className="flex min-h-0 flex-1 flex-col md:max-h-full md:w-[400px] md:flex-initial">
          <header className="hidden items-center justify-between rounded-t-xl border-b border-neutral-100 bg-white px-5 py-4 md:flex md:rounded-xl md:border-0 md:shadow-md">
            <Brand />
            <UnitsToggle units={units} onChange={(u) => update("units", u)} />
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-white md:mt-3 md:flex-initial md:rounded-xl md:shadow-md">
            {showResults && response && selectedRoute ? (
              <div>
                <div className="sticky top-0 z-10 border-b border-neutral-100 bg-white px-5 py-4">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium">
                        {from?.label} → {to?.label}
                      </p>
                      <p className="truncate text-xs text-neutral-500">
                        {vehicle.name} · {startFuelPct}% → {arrivalFuelPct}% on arrival
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowResults(false)}
                      className="rounded-lg bg-neutral-100 px-3 py-2 text-sm hover:bg-neutral-200"
                    >
                      Edit
                    </button>
                  </div>
                  <div className="mt-3">
                    <PreferencePicker
                      value={preference}
                      disabled={loading}
                      onChange={(p) => {
                        update("preference", p);
                        void plan(p);
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-5 p-5">
                  {response.routes.length > 1 && (
                    <RouteChooser
                      response={response}
                      selectedId={selectedRoute.id}
                      onSelect={setSelectedId}
                      units={units}
                    />
                  )}
                  {error && <ErrorNote message={error} />}
                  <PlanDetails
                    response={response}
                    route={selectedRoute}
                    startLabel={from?.label ?? "Start"}
                    endLabel={to?.label ?? "Destination"}
                    startFuelPct={startFuelPct}
                    units={units}
                  />
                </div>
              </div>
            ) : (
              <form
                className="space-y-6 p-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void plan();
                }}
              >
                <div className="flex items-center justify-between md:hidden">
                  <Brand />
                  <UnitsToggle units={units} onChange={(u) => update("units", u)} />
                </div>

                <fieldset className="space-y-2">
                  <legend className="mb-2 text-sm font-medium">Where are you going?</legend>
                  <PlaceInput
                    key={`from-${inputsKey}`}
                    label="Start"
                    icon="start"
                    value={from}
                    onChange={setFrom}
                    placeholder="Start: postcode or place"
                    action={
                      <LocateButton
                        onLocate={(p) => {
                          setFrom(p);
                          setInputsKey((k) => k + 1);
                        }}
                      />
                    }
                  />
                  <PlaceInput
                    key={`to-${inputsKey}`}
                    label="Destination"
                    icon="end"
                    value={to}
                    onChange={setTo}
                    placeholder="Destination: postcode or place"
                    action={
                      <button
                        type="button"
                        aria-label="Swap start and destination"
                        title="Swap"
                        className="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                        onClick={() => {
                          setFrom(to);
                          setTo(from);
                          setInputsKey((k) => k + 1);
                        }}
                      >
                        <SwapIcon />
                      </button>
                    }
                  />
                </fieldset>

                <fieldset className="space-y-3">
                  <legend className="mb-2 text-sm font-medium">Your car</legend>
                  <select
                    aria-label="Car type"
                    className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-[15px]"
                    value={VEHICLE_PRESETS.findIndex((p) => p.name === vehicle.name)}
                    onChange={(e) => {
                      const preset = VEHICLE_PRESETS[Number(e.target.value)];
                      if (preset) updateVehicle(preset);
                    }}
                  >
                    {VEHICLE_PRESETS.findIndex((p) => p.name === vehicle.name) === -1 && (
                      <option value={-1}>{vehicle.name}</option>
                    )}
                    {VEHICLE_PRESETS.map((p, i) => (
                      <option key={p.name} value={i}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="text-xs text-neutral-500">
                      Fuel
                      <select
                        className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm text-neutral-900"
                        value={vehicle.fuel}
                        onChange={(e) => updateVehicle({ fuel: e.target.value as Vehicle["fuel"], name: "My car" })}
                      >
                        <option value="petrol">Petrol</option>
                        <option value="diesel">Diesel</option>
                      </select>
                    </label>
                    <NumberField
                      label="Tank (L)"
                      value={vehicle.tankLitres}
                      min={10}
                      max={200}
                      onChange={(v) => updateVehicle({ tankLitres: v, name: "My car" })}
                    />
                    <NumberField
                      label="Economy (mpg)"
                      value={vehicle.mpg}
                      min={5}
                      max={150}
                      onChange={(v) => updateVehicle({ mpg: v, name: "My car" })}
                    />
                  </div>
                  <p className="text-xs text-neutral-500">
                    {mpgToLPer100km(vehicle.mpg).toFixed(1)} L/100 km · about{" "}
                    {formatDistance(rangeKm(vehicle, 100), units)} on a full tank
                  </p>
                </fieldset>

                <fieldset className="space-y-4">
                  <legend className="mb-2 text-sm font-medium">Fuel</legend>
                  <FuelSlider
                    label="Fuel at departure"
                    value={startFuelPct}
                    min={1}
                    max={100}
                    onChange={(v) => update("startFuelPct", v)}
                    detail={`${((vehicle.tankLitres * startFuelPct) / 100).toFixed(0)} L · ~${formatDistance(
                      rangeKm(vehicle, startFuelPct),
                      units,
                    )}`}
                  />
                  <FuelSlider
                    label="Fuel on arrival"
                    value={arrivalFuelPct}
                    min={0}
                    max={90}
                    onChange={(v) => update("arrivalFuelPct", v)}
                    detail={`${((vehicle.tankLitres * arrivalFuelPct) / 100).toFixed(0)} L left in the tank`}
                  />
                </fieldset>

                <fieldset className="space-y-3">
                  <legend className="mb-2 text-sm font-medium">Trip</legend>
                  <PreferencePicker value={preference} onChange={(p) => update("preference", p)} />
                  <label className="flex items-center justify-between gap-3 text-sm text-neutral-600">
                    Leave at
                    <input
                      type="datetime-local"
                      className="rounded-lg border border-neutral-300 px-2 py-1.5 text-sm text-neutral-900"
                      value={departAt}
                      onChange={(e) => setDepartAt(e.target.value)}
                    />
                  </label>
                  {!departAt && <p className="-mt-1 text-right text-xs text-neutral-400">Leave empty to go now</p>}
                </fieldset>

                {error && <ErrorNote message={error} />}

                <button
                  type="submit"
                  disabled={!canPlan}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-neutral-950 py-3.5 text-[15px] font-medium text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-neutral-300"
                >
                  {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                  {loading ? "Planning your stops…" : "Plan trip"}
                </button>
                {response && !loading && (
                  <button
                    type="button"
                    className="w-full text-center text-sm text-neutral-500 underline-offset-2 hover:underline"
                    onClick={() => setShowResults(true)}
                  >
                    Back to last plan
                  </button>
                )}
              </form>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

/**
 * The car and trip preferences, remembered in this browser. Reads localStorage
 * through useSyncExternalStore so the server render (defaults) hydrates cleanly.
 */
function useStoredSettings(): [Settings, (fn: (s: Settings) => Settings) => void] {
  const saved = useSyncExternalStore(subscribeStorage, readStoredSettings, () => null);
  const [edited, setEdited] = useState<Settings | null>(null);
  const current = edited ?? parseSettings(saved);

  const set = (fn: (s: Settings) => Settings) => {
    const next = fn(current);
    setEdited(next);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable (private mode); settings just won't persist.
    }
  };
  return [current, set];
}

function subscribeStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

function readStoredSettings(): string | null {
  try {
    return localStorage.getItem(SETTINGS_KEY);
  } catch {
    return null;
  }
}

const parsedCache = new Map<string, Settings>();
function parseSettings(raw: string | null): Settings {
  if (!raw) return DEFAULT_SETTINGS;
  let parsed = parsedCache.get(raw);
  if (!parsed) {
    try {
      parsed = { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
    } catch {
      parsed = DEFAULT_SETTINGS;
    }
    parsedCache.set(raw, parsed);
  }
  return parsed;
}

function Brand() {
  return (
    <p className="flex items-center gap-2 text-lg font-semibold tracking-[0.2em] uppercase">
      <PumpIcon /> FuelTrip
    </p>
  );
}

function UnitsToggle({ units, onChange }: { units: Units; onChange: (u: Units) => void }) {
  return (
    <div className="flex rounded-lg bg-neutral-100 p-0.5 text-xs" role="group" aria-label="Distance units">
      {(["mi", "km"] as const).map((u) => (
        <button
          key={u}
          type="button"
          aria-pressed={units === u}
          onClick={() => onChange(u)}
          className={`rounded-md px-2.5 py-1 ${units === u ? "bg-white shadow-sm" : "text-neutral-500"}`}
        >
          {u}
        </button>
      ))}
    </div>
  );
}

function PreferencePicker({
  value,
  onChange,
  disabled,
}: {
  value: Preference;
  onChange: (p: Preference) => void;
  disabled?: boolean;
}) {
  const hint = PREFERENCES.find((p) => p.id === value)?.hint;
  return (
    <div>
      <div className="grid grid-cols-3 rounded-lg bg-neutral-100 p-1 text-sm" role="radiogroup" aria-label="Plan for">
        {PREFERENCES.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={value === p.id}
            disabled={disabled}
            onClick={() => value !== p.id && onChange(p.id)}
            className={`rounded-md py-1.5 transition ${value === p.id ? "bg-white font-medium shadow-sm" : "text-neutral-600 hover:text-neutral-900"}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-neutral-500">{hint}</p>
    </div>
  );
}

function RouteChooser({
  response,
  selectedId,
  onSelect,
  units,
}: {
  response: PlanResponse;
  selectedId: string;
  onSelect: (id: string) => void;
  units: Units;
}) {
  return (
    <div className="space-y-2" role="radiogroup" aria-label="Routes">
      {response.routes.map((r, i) => {
        const selected = r.id === selectedId;
        return (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(r.id)}
            className={`flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left text-sm transition ${
              selected ? "border-neutral-900 bg-neutral-50" : "border-neutral-200 hover:border-neutral-400"
            }`}
          >
            <span>
              <span className="font-medium">{formatDuration(r.plan.durationMin)}</span>
              <span className="text-neutral-500">
                {" "}
                · {formatDistance(r.distanceKm, units)} · {r.plan.stops.length} stop
                {r.plan.stops.length === 1 ? "" : "s"}
              </span>
            </span>
            <span className="flex items-center gap-2">
              {r.id === response.recommendedId && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                  Best
                </span>
              )}
              <span className="tabular-nums">
                {r.plan.feasible ? formatMoney(r.plan.fuelCostPence) : `Route ${i + 1}`}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="text-xs text-neutral-500">
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-2 text-sm text-neutral-900"
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.valueAsNumber)}
      />
    </label>
  );
}

function FuelSlider({
  label,
  value,
  min,
  max,
  onChange,
  detail,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  detail: string;
}) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-sm">
        <span className="text-neutral-600">{label}</span>
        <span className="font-medium tabular-nums">{value}%</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-2 w-full accent-neutral-900"
      />
      <span className="text-xs text-neutral-500">{detail}</span>
    </label>
  );
}

function LocateButton({ onLocate }: { onLocate: (p: Place) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      aria-label="Use my location"
      title="Use my location"
      disabled={busy}
      className="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 disabled:opacity-50"
      onClick={() => {
        if (!("geolocation" in navigator)) return;
        setBusy(true);
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            onLocate({ label: "My location", lat: pos.coords.latitude, lng: pos.coords.longitude });
            setBusy(false);
          },
          () => setBusy(false),
          { enableHighAccuracy: false, timeout: 10_000 },
        );
      }}
    >
      <LocateIcon />
    </button>
  );
}

function ErrorNote({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
      {message}
    </p>
  );
}

function PumpIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M3 22V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17M2 22h14M6 7h6M15 11h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V9l-3-3" />
    </svg>
  );
}

function SwapIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M7 4v16M7 4 3 8M7 4l4 4M17 20V4M17 20l-4-4M17 20l4-4" />
    </svg>
  );
}

function LocateIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </svg>
  );
}
