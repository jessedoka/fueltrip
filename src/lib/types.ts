/** Shared domain types. Internal units: km, minutes, litres, pence. */

export type LngLat = [lng: number, lat: number];

export interface Place {
  label: string;
  lat: number;
  lng: number;
}

/** Retail fuel grades as published by UK forecourts. */
export type FuelGrade = "E10" | "E5" | "B7" | "SDV";

export type FuelKind = "petrol" | "diesel";

export interface Vehicle {
  name: string;
  fuel: FuelKind;
  tankLitres: number;
  /** Real-world economy in UK miles per gallon. */
  mpg: number;
}

export interface Station {
  id: string;
  brand: string;
  address: string;
  postcode: string;
  lat: number;
  lng: number;
  /** Pence per litre, keyed by grade. */
  prices: Partial<Record<FuelGrade, number>>;
  /** ISO timestamp of when the retailer last published prices. */
  updatedAt: string;
  source: string;
}

export type Preference = "cheapest" | "balanced" | "fastest";

export interface PlanRequest {
  from: Place;
  to: Place;
  vehicle: Vehicle;
  startFuelPct: number;
  arrivalFuelPct: number;
  preference: Preference;
  /** ISO timestamp; defaults to now. */
  departAt?: string;
}

export interface PlannedStop {
  station: Station;
  grade: FuelGrade;
  pricePpl: number;
  kmAlong: number;
  /** Minutes after departure that you reach the stop. */
  etaMin: number;
  detourMin: number;
  arriveFuelPct: number;
  departFuelPct: number;
  litres: number;
  costPence: number;
  stopMin: number;
}

export interface FuelProfilePoint {
  km: number;
  pct: number;
}

export interface TripPlan {
  feasible: boolean;
  reason?: string;
  stops: PlannedStop[];
  distanceKm: number;
  /** Driving time plus detours and time at the pump. */
  durationMin: number;
  fuelCostPence: number;
  litresBought: number;
  litresUsed: number;
  arrivalFuelPct: number;
  profile: FuelProfilePoint[];
}

export interface RouteOption {
  id: string;
  geometry: LngLat[];
  distanceKm: number;
  driveMin: number;
  plan: TripPlan;
  /** Stations inside the corridor that the planner considered. */
  candidateCount: number;
}

export interface PlanResponse {
  routes: RouteOption[];
  /** The route that best fits the chosen preference. */
  recommendedId: string;
  departAt: string;
  priceFreshness: { source: string; updatedAt: string; stations: number }[];
  warnings: string[];
}
