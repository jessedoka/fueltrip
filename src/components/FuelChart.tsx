import { formatDistance, type Units } from "@/lib/format";
import type { FuelProfilePoint } from "@/lib/types";

interface Props {
  profile: FuelProfilePoint[];
  distanceKm: number;
  reservePct: number;
  units: Units;
}

const W = 340;
const H = 120;
const PAD = { top: 8, right: 8, bottom: 20, left: 32 };

/** Fuel level (%) against distance, with the reserve level marked. */
export default function FuelChart({ profile, distanceKm, reservePct, units }: Props) {
  if (profile.length < 2) return null;
  const x = (km: number) => PAD.left + (km / distanceKm) * (W - PAD.left - PAD.right);
  const y = (pct: number) => PAD.top + (1 - pct / 100) * (H - PAD.top - PAD.bottom);
  const line = profile.map((p, i) => `${i ? "L" : "M"}${x(p.km).toFixed(1)},${y(p.pct).toFixed(1)}`).join(" ");
  const area = `${line} L${x(distanceKm)},${y(0)} L${x(0)},${y(0)} Z`;

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Fuel level along the route">
        {[0, 50, 100].map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="#e5e5e5" />
            <text x={PAD.left - 6} y={y(t) + 3.5} textAnchor="end" className="fill-neutral-500 text-[10px]">
              {t}%
            </text>
          </g>
        ))}
        <line
          x1={PAD.left}
          x2={W - PAD.right}
          y1={y(reservePct)}
          y2={y(reservePct)}
          stroke="#dc2626"
          strokeDasharray="3 3"
          strokeWidth={1}
        />
        <path d={area} fill="#1d4ed8" fillOpacity={0.08} />
        <path d={line} fill="none" stroke="#1d4ed8" strokeWidth={2} strokeLinejoin="round" />
        <text x={PAD.left} y={H - 4} className="fill-neutral-500 text-[10px]">
          0
        </text>
        <text x={W - PAD.right} y={H - 4} textAnchor="end" className="fill-neutral-500 text-[10px]">
          {formatDistance(distanceKm, units)}
        </text>
      </svg>
      <figcaption className="mt-1 flex items-center gap-2 text-xs text-neutral-500">
        <span className="inline-block h-0 w-4 border-t border-dashed border-red-600" /> {reservePct}% reserve
      </figcaption>
    </figure>
  );
}
