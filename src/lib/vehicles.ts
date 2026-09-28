import type { FuelGrade, FuelKind, Vehicle } from "./types";

const LITRES_PER_UK_GALLON = 4.54609;
const KM_PER_MILE = 1.609344;

export const KM_PER_MI = KM_PER_MILE;

/** Never plan to roll into a forecourt with less than this share of the tank. */
export const RESERVE_PCT = 10;

/** Litres used per km for a UK mpg figure. */
export function litresPerKm(mpg: number): number {
  return LITRES_PER_UK_GALLON / (mpg * KM_PER_MILE);
}

export function mpgToLPer100km(mpg: number): number {
  return litresPerKm(mpg) * 100;
}

/** Grades we'll accept for a vehicle, most preferred first. */
export function gradesFor(fuel: FuelKind): FuelGrade[] {
  return fuel === "diesel" ? ["B7"] : ["E10", "E5"];
}

/**
 * Starting points only: real-world figures vary a lot by model and driving style,
 * so the UI lets people edit tank size and mpg.
 */
export const VEHICLE_PRESETS: Vehicle[] = [
  { name: "Small petrol hatchback", fuel: "petrol", tankLitres: 45, mpg: 48 },
  { name: "Family petrol hatchback", fuel: "petrol", tankLitres: 50, mpg: 44 },
  { name: "Family diesel estate", fuel: "diesel", tankLitres: 55, mpg: 55 },
  { name: "Petrol SUV", fuel: "petrol", tankLitres: 60, mpg: 36 },
  { name: "Diesel SUV", fuel: "diesel", tankLitres: 70, mpg: 42 },
  { name: "Petrol hybrid", fuel: "petrol", tankLitres: 43, mpg: 58 },
  { name: "Performance petrol", fuel: "petrol", tankLitres: 64, mpg: 28 },
  { name: "Diesel van", fuel: "diesel", tankLitres: 80, mpg: 38 },
];

export function rangeKm(vehicle: Vehicle, pct: number): number {
  return (vehicle.tankLitres * (pct / 100)) / litresPerKm(vehicle.mpg);
}
