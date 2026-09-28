import FuelChart from "./FuelChart";
import {
  addMinutes,
  formatAgo,
  formatClock,
  formatDistance,
  formatDuration,
  formatMoney,
  formatPpl,
  type Units,
} from "@/lib/format";
import type { PlanResponse, PlannedStop, RouteOption } from "@/lib/types";
import { RESERVE_PCT } from "@/lib/vehicles";

interface Props {
  response: PlanResponse;
  route: RouteOption;
  startLabel: string;
  endLabel: string;
  startFuelPct: number;
  units: Units;
}

export default function PlanDetails({ response, route, startLabel, endLabel, startFuelPct, units }: Props) {
  const { plan } = route;
  const arrive = addMinutes(response.departAt, plan.durationMin);
  const legs = legsBetween(plan.stops, plan.distanceKm, plan.durationMin);

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-neutral-200 p-4 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-3xl font-medium tracking-tight">{formatDuration(plan.durationMin)}</p>
            <p className="mt-1 text-sm text-neutral-500">
              {formatDistance(plan.distanceKm, units)} · {plan.stops.length} stop{plan.stops.length === 1 ? "" : "s"}
            </p>
          </div>
          <span className="rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 text-sm">
            Arrive at {formatClock(arrive)}
          </span>
        </div>

        <Timeline stops={plan.stops} distanceKm={plan.distanceKm} />

        {plan.feasible ? (
          <dl className="mt-4 space-y-2 border-t border-neutral-100 pt-4 text-sm">
            <Row label="Fuel to buy" value={`${plan.litresBought.toFixed(1)} L · ${formatMoney(plan.fuelCostPence)}`} />
            <Row label="Fuel used on the trip" value={`${plan.litresUsed.toFixed(1)} L`} />
            <Row label="Time at the pumps" value={formatDuration(plan.stops.reduce((s, st) => s + st.stopMin, 0))} />
          </dl>
        ) : (
          <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{plan.reason}</p>
        )}
      </section>

      {response.warnings.map((w) => (
        <p key={w} className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {w}
        </p>
      ))}

      {plan.feasible && (
        <section aria-label="Route breakdown">
          <h2 className="mb-3 text-sm font-medium">Route breakdown</h2>
          <ol className="space-y-0">
            <li>
              <Endpoint kind="start" label={startLabel} fuelLabel="Fuel at departure" pct={startFuelPct} />
            </li>
            {plan.stops.map((stop, i) => (
              <li key={stop.station.id}>
                <Leg km={legs[i].km} min={legs[i].min} units={units} />
                <StopCard stop={stop} index={i + 1} departAt={response.departAt} />
              </li>
            ))}
            <li>
              <Leg km={legs[legs.length - 1].km} min={legs[legs.length - 1].min} units={units} />
              <Endpoint
                kind="end"
                label={endLabel}
                fuelLabel="Fuel on arrival"
                pct={plan.arrivalFuelPct}
                time={formatClock(arrive)}
              />
            </li>
          </ol>
        </section>
      )}

      {plan.feasible && (
        <section className="rounded-xl border border-neutral-200 p-4">
          <h2 className="mb-2 text-sm font-medium">Fuel level</h2>
          <FuelChart profile={plan.profile} distanceKm={plan.distanceKm} reservePct={RESERVE_PCT} units={units} />
        </section>
      )}

      <PriceSources response={response} />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-neutral-500">{label}</dt>
      <dd className="text-right tabular-nums">{value}</dd>
    </div>
  );
}

function Timeline({ stops, distanceKm }: { stops: PlannedStop[]; distanceKm: number }) {
  return (
    <div className="relative mt-5 mb-1 h-5" aria-hidden>
      <div className="absolute top-1/2 right-2 left-2 h-1 -translate-y-1/2 rounded bg-blue-200" />
      <span className="ft-icon-start absolute top-1/2 left-0 -translate-y-1/2" />
      {stops.map((s, i) => (
        <span
          key={s.station.id}
          className="absolute top-1/2 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-neutral-900 text-[10px] font-semibold text-white"
          style={{ left: `calc(8px + (100% - 16px) * ${s.kmAlong / distanceKm})` }}
        >
          {i + 1}
        </span>
      ))}
      <span className="ft-icon-end absolute top-1/2 right-0 -translate-y-1/2" />
    </div>
  );
}

function Leg({ km, min, units }: { km: number; min: number; units: Units }) {
  return (
    <div className="ml-5 flex items-center gap-3 border-l-2 border-dashed border-blue-500 py-3 pl-5 text-sm text-neutral-500">
      Drive {formatDuration(min)} · {formatDistance(km, units)}
    </div>
  );
}

function Endpoint({
  kind,
  label,
  fuelLabel,
  pct,
  time,
}: {
  kind: "start" | "end";
  label: string;
  fuelLabel: string;
  pct: number;
  time?: string;
}) {
  return (
    <div className="rounded-xl border border-neutral-200 p-3">
      <div className="flex items-center gap-3">
        <span className={kind === "start" ? "ft-icon-start" : "ft-icon-end"} aria-hidden />
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{label}</p>
        {time && <span className="text-sm text-neutral-500">{time}</span>}
      </div>
      <div className="mt-3 flex items-center justify-between rounded-lg bg-neutral-50 px-3 py-2 text-sm">
        <span className="text-neutral-600">{fuelLabel}</span>
        <FuelGauge pct={pct} />
      </div>
    </div>
  );
}

function FuelGauge({ pct }: { pct: number }) {
  const low = pct <= RESERVE_PCT + 0.5;
  return (
    <span className="flex items-center gap-2 tabular-nums">
      <span className="relative h-2.5 w-7 overflow-hidden rounded-full bg-neutral-200">
        <span
          className={`absolute inset-y-0 left-0 rounded-full ${low ? "bg-red-500" : "bg-emerald-500"}`}
          style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
        />
      </span>
      {Math.round(pct)}%
    </span>
  );
}

function StopCard({ stop, index, departAt }: { stop: PlannedStop; index: number; departAt: string }) {
  const { station } = stop;
  const maps = `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}`;
  return (
    <div className="overflow-hidden rounded-xl border border-neutral-200">
      <div className="flex items-center justify-between bg-neutral-50 px-3 py-2 text-sm">
        <span className="font-medium">Stop {index}</span>
        <span className="text-neutral-500">Arrive at {formatClock(addMinutes(departAt, stop.etaMin))}</span>
      </div>
      <div className="space-y-3 p-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xs font-semibold text-white">
            {station.brand.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">
              {station.brand} · {station.postcode}
            </p>
            <p className="truncate text-xs text-neutral-500">{station.address}</p>
          </div>
          <a
            href={maps}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 rounded-md border border-neutral-200 px-2 py-1 text-xs hover:bg-neutral-50"
          >
            Directions
          </a>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat label="Add" value={`${stop.litres.toFixed(1)} L`} strong />
          <Stat label={stop.grade} value={formatPpl(stop.pricePpl)} />
          <Stat label="Cost" value={formatMoney(stop.costPence)} />
        </div>

        <div className="flex items-center justify-between text-xs text-neutral-500">
          <span>
            Arrive with {Math.round(stop.arriveFuelPct)}% → leave with {Math.round(stop.departFuelPct)}%
            {stop.departFuelPct >= 99.5 ? " (fill up)" : ""}
          </span>
          <span>{stop.detourMin >= 1 ? `+${Math.round(stop.detourMin)} min detour` : "On route"}</span>
        </div>
        <p className="text-xs text-neutral-400">Price updated {formatAgo(station.updatedAt)}</p>
      </div>
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-lg bg-neutral-50 px-2 py-2">
      <p className="text-[11px] uppercase tracking-wide text-neutral-500">{label}</p>
      <p className={`tabular-nums ${strong ? "font-semibold" : ""}`}>{value}</p>
    </div>
  );
}

function PriceSources({ response }: { response: PlanResponse }) {
  if (!response.priceFreshness.length) return null;
  return (
    <details className="rounded-xl border border-neutral-200 p-4 text-sm">
      <summary className="cursor-pointer font-medium">About these prices</summary>
      <p className="mt-2 text-neutral-500">
        Live pump prices from UK retailers&apos; open data feeds. Stations not in these feeds aren&apos;t considered yet.
      </p>
      <ul className="mt-2 space-y-1 text-neutral-600">
        {response.priceFreshness.map((f) => (
          <li key={f.source} className="flex justify-between">
            <span>
              {f.source} ({f.stations})
            </span>
            <span className="text-neutral-400">{formatAgo(f.updatedAt)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Driving distance and time between consecutive stops (last entry ends at the destination). */
function legsBetween(stops: PlannedStop[], distanceKm: number, durationMin: number) {
  const legs: { km: number; min: number }[] = [];
  let prevKm = 0;
  let prevMin = 0;
  for (const s of stops) {
    legs.push({ km: s.kmAlong - prevKm, min: s.etaMin - prevMin });
    prevKm = s.kmAlong;
    prevMin = s.etaMin + s.stopMin;
  }
  legs.push({ km: distanceKm - prevKm, min: durationMin - prevMin });
  return legs;
}
