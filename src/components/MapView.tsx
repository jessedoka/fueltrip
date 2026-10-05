"use client";

import { GeoJSONSource, LngLatBounds, Map as MapLibreMap, Marker, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { measureLine, projectOntoLine } from "@/lib/geo";
import { formatDuration, formatMoney, formatPpl } from "@/lib/format";
import type { LngLat, Place, RouteOption } from "@/lib/types";

setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const DATA_ATTRIBUTION = [
	'<a href="https://maplibre.org/" target="_blank">MapLibre</a>',
	'Prices: <a href="https://www.gov.uk/guidance/access-the-latest-fuel-prices-and-forecourt-data-via-api-or-email" target="_blank">Fuel Finder</a> (Open Government Licence) and retailer open data feeds',
	'Postcodes: <a href="https://postcodes.io/" target="_blank">postcodes.io</a>; contains OS data © Crown copyright and database right, Royal Mail data © Royal Mail copyright and database right, ONS data © Crown copyright',
];
const UK_BOUNDS: [LngLat, LngLat] = [
	[-8.2, 49.9],
	[1.8, 58.7],
];

interface Props {
	from: Place | null;
	to: Place | null;
	routes: RouteOption[];
	selectedId: string | null;
	onSelectRoute: (id: string) => void;
	/** Extra left padding so fitted routes aren't hidden under the side panel. */
	paddingLeft: number;
}

export default function MapView({ from, to, routes, selectedId, onSelectRoute, paddingLeft }: Props) {
	const container = useRef<HTMLDivElement>(null);
	const mapRef = useRef<MapLibreMap | null>(null);
	const [ready, setReady] = useState(false);
	const markers = useRef<Marker[]>([]);
	// Map event handlers are bound once, so they read the latest callback via a ref.
	const onSelect = useRef(onSelectRoute);
	useEffect(() => {
		onSelect.current = onSelectRoute;
	}, [onSelectRoute]);

	useEffect(() => {
		if (!container.current) return;
		const map = new MapLibreMap({
			container: container.current,
			style: STYLE_URL,
			bounds: UK_BOUNDS,
			fitBoundsOptions: { padding: 40 },
			// The tiles' TileJSON supplies the OpenFreeMap / OpenMapTiles / OpenStreetMap credit
			// (routes and place search are OSM data too). Compact mode starts expanded and only
			// collapses once the user drags the map.
			attributionControl: { compact: true, customAttribution: DATA_ATTRIBUTION },
		});
		mapRef.current = map;
		map.on("load", () => {
			map.addSource("routes", { type: "geojson", data: emptyCollection() });
			map.addLayer({
				id: "routes-casing",
				type: "line",
				source: "routes",
				layout: { "line-join": "round", "line-cap": "round", "line-sort-key": ["get", "order"] },
				paint: { "line-color": "#ffffff", "line-width": ["case", ["get", "selected"], 9, 7] },
			});
			map.addLayer({
				id: "routes-line",
				type: "line",
				source: "routes",
				layout: { "line-join": "round", "line-cap": "round", "line-sort-key": ["get", "order"] },
				paint: {
					"line-color": ["case", ["get", "selected"], "#1d4ed8", "#93b4f5"],
					"line-width": ["case", ["get", "selected"], 5.5, 4.5],
				},
			});
			map.on("click", "routes-line", (e) => {
				const id = e.features?.[0]?.properties?.id;
				if (typeof id === "string") onSelect.current(id);
			});
			map.on("mouseenter", "routes-line", () => (map.getCanvas().style.cursor = "pointer"));
			map.on("mouseleave", "routes-line", () => (map.getCanvas().style.cursor = ""));
			setReady(true);
		});
		return () => {
			map.remove();
			mapRef.current = null;
			setReady(false);
		};
	}, []);

	// Keep route lines and markers in sync with the plan.
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !ready) return;

		map.getSource<GeoJSONSource>("routes")?.setData({
			type: "FeatureCollection",
			features: routes.map((r) => ({
				type: "Feature",
				properties: { id: r.id, selected: r.id === selectedId, order: r.id === selectedId ? 1 : 0 },
				geometry: { type: "LineString", coordinates: r.geometry },
			})),
		});

		markers.current.forEach((m) => m.remove());
		markers.current = [];
		const add = (el: HTMLElement, at: LngLat, anchor: "center" | "bottom" = "center") => {
			markers.current.push(new Marker({ element: el, anchor }).setLngLat(at).addTo(map));
		};

		if (from) add(pinElement("start"), [from.lng, from.lat]);
		if (to) add(pinElement("end"), [to.lng, to.lat]);

		const selected = routes.find((r) => r.id === selectedId);
		selected?.plan.stops.forEach((stop, i) => {
			add(stopElement(i + 1, formatPpl(stop.pricePpl)), [stop.station.lng, stop.station.lat], "bottom");
		});

		if (routes.length > 1) {
			const anchors = labelAnchors(routes);
			routes.forEach((r, i) => {
				const el = routeChip(r, r.id === selectedId);
				el.addEventListener("click", () => onSelect.current(r.id));
				add(el, anchors[i], "bottom");
			});
		}
	}, [ready, routes, selectedId, from, to]);

	// Frame the trip whenever the set of routes (or the endpoints) change.
	useEffect(() => {
		const map = mapRef.current;
		if (!map || !ready) return;
		const points: LngLat[] = routes.flatMap((r) => r.geometry);
		if (from) points.push([from.lng, from.lat]);
		if (to) points.push([to.lng, to.lat]);
		if (points.length === 0) return;
		const bounds = points.reduce((b, p) => b.extend(p), new LngLatBounds(points[0], points[0]));
		const narrow = window.innerWidth < 768;
		map.fitBounds(bounds, {
			padding: narrow
				? { top: 40, bottom: 40, left: 30, right: 30 }
				: { top: 60, bottom: 60, left: paddingLeft + 60, right: 80 },
			maxZoom: 13,
			duration: 700,
		});
	}, [ready, routes, from, to, paddingLeft]);

	// MapLibre's (unlayered) CSS sets `position: relative` on the map element, which
	// beats Tailwind's layered utilities, so position the wrapper instead.
	return (
		<div className="absolute inset-0">
			<div ref={container} className="h-full w-full" />
		</div>
	);
}

function emptyCollection(): GeoJSON.FeatureCollection {
	return { type: "FeatureCollection", features: [] };
}

/** For each route, a vertex that sits as far as possible from the other routes. */
function labelAnchors(routes: RouteOption[]): LngLat[] {
	const lines = routes.map((r) => measureLine(r.geometry));
	return routes.map((r, i) => {
		const pts = r.geometry;
		let best = pts[Math.floor(pts.length / 2)];
		let bestD = -1;
		const step = Math.max(1, Math.floor(pts.length / 60));
		for (let k = Math.floor(pts.length * 0.15); k < pts.length * 0.85; k += step) {
			const d = Math.min(
				...lines.filter((_, j) => j !== i).map((line) => projectOntoLine(line, pts[k]).offRouteKm),
			);
			if (d > bestD) {
				bestD = d;
				best = pts[k];
			}
		}
		return best;
	});
}

function pinElement(kind: "start" | "end"): HTMLElement {
	const el = document.createElement("div");
	el.className = kind === "start" ? "ft-pin ft-pin-start" : "ft-pin ft-pin-end";
	el.setAttribute("aria-label", kind === "start" ? "Start" : "Destination");
	return el;
}

function stopElement(n: number, price: string): HTMLElement {
	const el = document.createElement("div");
	el.className = "ft-stop";
	el.innerHTML = `<span class="ft-stop-n">${n}</span><span>${price}</span>`;
	return el;
}

function routeChip(r: RouteOption, selected: boolean): HTMLElement {
	const el = document.createElement("button");
	el.type = "button";
	el.className = selected ? "ft-chip ft-chip-selected" : "ft-chip";
	const stops = r.plan.stops.length;
	const detail = r.plan.feasible
		? `${stops} stop${stops === 1 ? "" : "s"}${r.plan.fuelCostPence ? ` · ${formatMoney(r.plan.fuelCostPence)}` : ""}`
		: "No plan";
	el.innerHTML = `<strong>${formatDuration(r.plan.durationMin)}</strong><span>${detail}</span>`;
	return el;
}
