import { describe, expect, it } from "vitest";
import { planStops, type Candidate, type PlannerInput } from "./planner";

// 0.1 L/km with a 50 L tank = 500 km on a full tank. Easy numbers to reason about.
const base: Omit<PlannerInput, "routeKm" | "startL" | "candidates"> = {
  tankL: 50,
  lPerKm: 0.1,
  arrivalL: 5,
  reserveL: 5,
  pencePerMin: 2,
  stopOverheadMin: 5,
  pumpLPerMin: 30,
};

const station = (id: string, kmAlong: number, pricePpl: number, detourMin = 0): Candidate => ({
  id,
  kmAlong,
  pricePpl,
  detourKm: 0,
  detourMin,
});

describe("planStops", () => {
  it("makes no stops when the tank already covers the trip", () => {
    const out = planStops({ ...base, routeKm: 300, startL: 40, candidates: [station("a", 100, 150)] });
    expect(out.feasible).toBe(true);
    expect(out.stops).toHaveLength(0);
    expect(out.arriveDestL).toBeCloseTo(10);
  });

  it("buys only enough to hit the arrival target", () => {
    const out = planStops({ ...base, routeKm: 400, startL: 20, candidates: [station("a", 100, 150)] });
    expect(out.stops).toHaveLength(1);
    const [stop] = out.stops;
    expect(stop.arriveL).toBeCloseTo(10);
    // 300 km left = 30 L, plus 5 L arrival target.
    expect(stop.departL).toBeCloseTo(35);
    expect(stop.buyL).toBeCloseTo(25);
    expect(out.arriveDestL).toBeCloseTo(5);
  });

  it("skips an expensive station when a cheaper one is still reachable", () => {
    const out = planStops({
      ...base,
      routeKm: 400,
      startL: 25,
      candidates: [station("pricey", 50, 200), station("cheap", 150, 140)],
    });
    expect(out.stops.map((s) => s.candidate.id)).toEqual(["cheap"]);
  });

  it("fills up at a cheap station before a stretch of expensive ones", () => {
    const out = planStops({
      ...base,
      routeKm: 900,
      startL: 20,
      candidates: [station("cheap", 150, 140), station("motorway", 450, 200), station("late", 700, 200)],
    });
    expect(out.stops.map((s) => s.candidate.id)).toEqual(["cheap", "motorway"]);
    expect(out.stops[0].departL).toBeCloseTo(50);
    expect(out.stops[1].buyL).toBeCloseTo(30);
    expect(out.costPence).toBeCloseTo(45 * 140 + 30 * 200);
  });

  it("trades a small saving for fewer stops when time is valuable", () => {
    const candidates = [station("a", 100, 150), station("b", 200, 149)];
    const cheapest = planStops({ ...base, routeKm: 600, startL: 15, candidates, pencePerMin: 0 });
    const fastest = planStops({ ...base, routeKm: 600, startL: 15, candidates, pencePerMin: 500 });
    expect(cheapest.feasible && fastest.feasible).toBe(true);
    expect(fastest.stops.length).toBeLessThanOrEqual(cheapest.stops.length);
    expect(fastest.extraMin).toBeLessThanOrEqual(cheapest.extraMin);
    expect(cheapest.costPence).toBeLessThanOrEqual(fastest.costPence);
  });

  it("avoids long detours when time matters", () => {
    const candidates = [station("detour", 120, 130, 25), station("on-route", 130, 150, 0)];
    const out = planStops({ ...base, routeKm: 400, startL: 20, candidates, pencePerMin: 30 });
    expect(out.stops.map((s) => s.candidate.id)).toEqual(["on-route"]);
  });

  it("explains when a gap between stations is longer than a full tank", () => {
    const out = planStops({
      ...base,
      routeKm: 1200,
      startL: 50,
      candidates: [station("a", 100, 150), station("b", 800, 150)],
    });
    expect(out.feasible).toBe(false);
    expect(out.reason).toMatch(/stretch/);
  });

  it("rejects an arrival target bigger than the tank", () => {
    const out = planStops({ ...base, routeKm: 100, startL: 50, arrivalL: 60, candidates: [] });
    expect(out.feasible).toBe(false);
  });
});
