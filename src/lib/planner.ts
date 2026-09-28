/**
 * Fuel stop planner: picks where to stop along a route and how many litres to buy
 * at each stop.
 *
 * This is a variant of the "gas station problem". Candidates are ordered by
 * distance along the route, and we run a forward DP where a label is
 * (stop, fuel on arrival) -> best score. At each stop the optimal purchase is
 * always either "just enough to reach the next stop" or "fill the tank", so those
 * are the only two moves we branch on. Score = money + pencePerMin * extra minutes,
 * so one knob trades cheap fuel against stops and detours.
 */

export interface Candidate {
  id: string;
  kmAlong: number;
  /** Extra km driven to reach the pump and rejoin the route (round trip). */
  detourKm: number;
  detourMin: number;
  pricePpl: number;
}

export interface PlannerInput {
  routeKm: number;
  tankL: number;
  lPerKm: number;
  startL: number;
  /** Minimum fuel at the destination. */
  arrivalL: number;
  /** Minimum fuel when rolling into any stop. */
  reserveL: number;
  candidates: Candidate[];
  /** How much a minute of the driver's time is worth, in pence. */
  pencePerMin: number;
  /** Fixed time cost of any stop: pulling in, paying, pulling out. */
  stopOverheadMin?: number;
  pumpLPerMin?: number;
}

export interface PlannerStop {
  candidate: Candidate;
  arriveL: number;
  buyL: number;
  departL: number;
  costPence: number;
  stopMin: number;
}

export interface PlannerOutput {
  feasible: boolean;
  reason?: string;
  stops: PlannerStop[];
  costPence: number;
  extraMin: number;
  arriveDestL: number;
  litresUsed: number;
}

interface Node {
  kmAlong: number;
  detourKm: number;
  detourMin: number;
  pricePpl: number;
  candidate?: Candidate;
}

interface Label {
  arriveL: number;
  score: number;
  money: number;
  extraMin: number;
  parent: Label | null;
  parentNode: number;
  parentBuyL: number;
  parentDepartL: number;
}

const EPS = 1e-6;
const MIN_PURCHASE_L = 1;

export function planStops(input: PlannerInput): PlannerOutput {
  const {
    routeKm,
    tankL,
    lPerKm,
    startL,
    arrivalL,
    reserveL,
    pencePerMin,
    stopOverheadMin = 5,
    pumpLPerMin = 30,
  } = input;

  const infeasible = (reason: string): PlannerOutput => ({
    feasible: false,
    reason,
    stops: [],
    costPence: 0,
    extraMin: 0,
    arriveDestL: 0,
    litresUsed: 0,
  });

  if (arrivalL > tankL) return infeasible("Arrival fuel target is larger than the tank.");

  const candidates = input.candidates
    .filter((c) => c.kmAlong > 0 && c.kmAlong < routeKm)
    .sort((a, b) => a.kmAlong - b.kmAlong);

  const nodes: Node[] = [
    { kmAlong: 0, detourKm: 0, detourMin: 0, pricePpl: 0 },
    ...candidates.map((c) => ({
      kmAlong: c.kmAlong,
      detourKm: c.detourKm,
      detourMin: c.detourMin,
      pricePpl: c.pricePpl,
      candidate: c,
    })),
    { kmAlong: routeKm, detourKm: 0, detourMin: 0, pricePpl: 0 },
  ];
  const dest = nodes.length - 1;

  const need = (a: number, b: number) =>
    lPerKm * (nodes[b].kmAlong - nodes[a].kmAlong + nodes[a].detourKm / 2 + nodes[b].detourKm / 2);

  const labels: Label[][] = nodes.map(() => []);

  // Leaving home: no purchase. If already under the reserve, allow limping to a
  // pump on half of what's left rather than declaring the trip impossible.
  const originFloor = Math.min(reserveL, startL * 0.5);
  for (let j = 1; j <= dest; j++) {
    const floor = j === dest ? arrivalL : originFloor;
    const arrive = startL - need(0, j);
    if (lPerKm * nodes[j].kmAlong > startL) break;
    if (arrive + EPS < floor) continue;
    labels[j].push({
      arriveL: arrive,
      score: 0,
      money: 0,
      extraMin: 0,
      parent: null,
      parentNode: 0,
      parentBuyL: 0,
      parentDepartL: startL,
    });
  }

  const breakFloor = Math.min(reserveL, arrivalL);

  for (let i = 1; i < dest; i++) {
    const node = nodes[i];
    for (const label of pruneDominated(labels[i])) {
      for (let j = i + 1; j <= dest; j++) {
        if (lPerKm * (nodes[j].kmAlong - node.kmAlong) + breakFloor > tankL + EPS) break;

        const needL = need(i, j);
        const floor = j === dest ? arrivalL : reserveL;
        const minDepart = needL + floor;
        if (minDepart > tankL + EPS) continue;

        const departOptions = j === dest || tankL - minDepart < MIN_PURCHASE_L
          ? [minDepart]
          : [minDepart, tankL];

        for (const departL of departOptions) {
          const buyL = departL - label.arriveL;
          if (buyL < MIN_PURCHASE_L) continue;
          const stopMin = stopOverheadMin + node.detourMin + buyL / pumpLPerMin;
          const money = label.money + buyL * node.pricePpl;
          const extraMin = label.extraMin + stopMin;
          labels[j].push({
            arriveL: departL - needL,
            score: money + pencePerMin * extraMin,
            money,
            extraMin,
            parent: label,
            parentNode: i,
            parentBuyL: buyL,
            parentDepartL: departL,
          });
        }
      }
    }
  }

  let best: Label | null = null;
  for (const l of labels[dest]) {
    if (l.arriveL + EPS >= arrivalL && (!best || l.score < best.score)) best = l;
  }
  if (!best) return infeasible(explainInfeasible(input, nodes, originFloor));

  const stops: PlannerStop[] = [];
  // Walk back: each label's parent* fields describe the stop we departed from.
  let cursor: Label | null = best;
  while (cursor && cursor.parent) {
    const node = nodes[cursor.parentNode];
    const parentArrive = cursor.parent.arriveL;
    stops.push({
      candidate: node.candidate!,
      arriveL: parentArrive,
      buyL: cursor.parentBuyL,
      departL: cursor.parentDepartL,
      costPence: cursor.parentBuyL * node.pricePpl,
      stopMin: stopOverheadMin + node.detourMin + cursor.parentBuyL / pumpLPerMin,
    });
    cursor = cursor.parent;
  }
  stops.reverse();

  const detourKm = stops.reduce((s, st) => s + st.candidate.detourKm, 0);
  return {
    feasible: true,
    stops,
    costPence: best.money,
    extraMin: best.extraMin,
    arriveDestL: best.arriveL,
    litresUsed: lPerKm * (routeKm + detourKm),
  };
}

/** Drop labels that have both less fuel and a worse score than another label. */
function pruneDominated(list: Label[]): Label[] {
  const sorted = [...list].sort((a, b) => b.arriveL - a.arriveL || a.score - b.score);
  const kept: Label[] = [];
  let bestScore = Infinity;
  for (const l of sorted) {
    if (l.score < bestScore - EPS) {
      kept.push(l);
      bestScore = l.score;
    }
  }
  return kept;
}

function explainInfeasible(input: PlannerInput, nodes: Node[], originFloor: number): string {
  const { tankL, lPerKm, startL, reserveL } = input;
  if (nodes.length === 2) {
    return "No fuel stations found along this route.";
  }
  const fullRangeKm = (tankL - reserveL) / lPerKm;
  const startRangeKm = (startL - originFloor) / lPerKm;
  if (nodes.length > 2 && nodes[1].kmAlong > startRangeKm) {
    return `Not enough fuel to reach the first station on the route (${Math.round(nodes[1].kmAlong)} km away).`;
  }
  for (let i = 1; i < nodes.length - 1; i++) {
    const gap = nodes[i + 1].kmAlong - nodes[i].kmAlong;
    if (gap > fullRangeKm) {
      return `There's a ${Math.round(gap)} km stretch with no known stations, longer than a full tank's range.`;
    }
  }
  return "Couldn't find a set of stops that meets your arrival fuel target. Try a lower target.";
}
