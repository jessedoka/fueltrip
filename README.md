# FuelTrip

Plan a road trip around your fuel tank, the way EV route planners plan around a battery.
Enter where you're going, how full your tank is, and how much you want left when you arrive.
FuelTrip tells you:

- how long the trip takes, including fuel stops
- which stations to stop at, using live UK pump prices
- **how many litres to put in at each stop** (not just "fill up") and what it will cost
- alternative routes, with time, stop count and fuel cost for each

UK first. Petrol (E10, falling back to E5) and diesel (B7).

## Getting started

Needs Node 20.9+ (installed here via Homebrew as `node@22`, which is keg-only, so add it to your PATH):

```bash
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
npm install      # also copies MapLibre's web worker into public/maplibre
npm run dev
npm test
```

No API keys are needed for development.

## How it works

```
Browser (Next.js page)
  └─ POST /api/plan ──► tripPlan.ts
                          ├─ routing.ts        OSRM: up to 3 route alternatives with per-segment timings
                          ├─ retailerFeeds.ts  live pump prices (cached 30 min)
                          ├─ stationsAlongRoute  stations within 2.5 km of each route, with detour estimates
                          └─ planner.ts        picks stops and litres per stop
  └─ GET /api/geocode ──► geocode.ts           postcodes.io for postcodes, Photon (OSM) for places
```

### The planner (`src/lib/planner.ts`)

This is a version of the classic "gas station problem". Stations are ordered by distance along the
route, and a forward dynamic program tracks `(station, fuel on arrival) → best score`. At each
stop, the best purchase is always either *just enough to reach the next stop* or *fill the tank*,
so those are the only two options it tries.

The score is `money + pencePerMin × extra minutes` (detour, time at the pump, and 5 minutes of
overhead per stop). That one setting gives the three plan types:

| Preference | Value of your time | Behaviour |
|---|---|---|
| Cheapest | 3p/min | Will add a stop or a detour to save a few pounds |
| Balanced | 20p/min (£12/h) | Saves money when it doesn't cost much time |
| Fastest | 300p/min | Fewest, quickest stops |

Constraints: you never arrive at a pump with less than a 10% reserve, and you reach the
destination with at least your chosen arrival level.

### Fuel price data

`src/lib/stations/retailerFeeds.ts` reads the open JSON feeds that UK retailers publish under
the CMA's open data scheme (Asda, Esso, JET, Moto, Motor Fuel Group, SGN and others). Feeds
older than 7 days are ignored. This currently covers about 2,300 forecourts with fresh prices.

## Known limitations / next steps

1. **Coverage:** the retailer feeds don't include every forecourt. Tesco, Sainsbury's and BP
   block or don't serve their feeds, and Shell, Rontec and Applegreen are stale. The statutory
   [Fuel Finder API](https://www.developer.fuel-finder.service.gov.uk/public-api) covers every
   UK forecourt (OAuth client credentials). Register for credentials and add it as a second
   station source.
2. **Detours are estimated** from straight-line distance to the route (×1.3 road factor, 40 km/h).
   A station beside a motorway with no junction will look closer than it is. Fix: run the
   shortlisted stops through an OSRM `table` request for real detour times.
3. **Public demo services:** OSRM's demo server, Photon and postcodes.io are fine for development
   but rate limited. Self-host OSRM (or use GraphHopper or Valhalla) and add caching before launch.
4. **Consumption model** is a flat mpg. Motorway speed, load and elevation all matter. The
   planner takes a litres-per-km figure, so a per-segment model can plug in later.
5. **Vehicle data:** presets are generic. A make/model lookup for tank size and real-world mpg
   would help a lot.
6. Other ideas: user accounts and saved cars, brand/loyalty preferences, "fill at home first"
   option, send route to Google Maps / Apple Maps, price history.
