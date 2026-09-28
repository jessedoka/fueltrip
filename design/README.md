# FuelTrip design

A record of the v0.1 UI (28 Sep 2026). It's inspired by Porsche's Chargetrip planner: a full-screen map with a floating white panel, black and white controls, and blue routes.

Example trip in the screenshots: NE16 5PU → SM1 2SY, family petrol hatchback, 50% → 15%, Balanced.

## Screens

| | Desktop (1440×900) | Mobile (390×844) |
|---|---|---|
| Trip form | ![](screenshots/desktop-1-trip-form.png) | ![](screenshots/mobile-1-trip-form.png) |
| Plan overview | ![](screenshots/desktop-2-plan-overview.png) | ![](screenshots/mobile-2-plan-overview.png) |
| Stop details | ![](screenshots/desktop-3-stop-arrival-and-fuel-chart.png) | ![](screenshots/mobile-3-stop-details.png) |
| Arrival and fuel chart | (same screenshot as above) | ![](screenshots/mobile-4-arrival-and-fuel-chart.png) |

Regenerate these with the dev server running (see "Updating screenshots" below).

## Layout

- **Desktop (≥768px):** the map fills the viewport. A 400px panel floats 16px from the top, left and bottom edges. It has two cards: the brand bar, and the content card, which scrolls. When fitting a route to the screen, the map adds left padding (panel width + 76px) so the route isn't hidden behind the panel.
- **Mobile:** the map takes the top 42% of the screen (`dvh`) and the panel scrolls below it. The brand bar moves inside the form.
- **Two panel states:**
  - **Form:** "Where are you going?", "Your car", "Fuel", "Trip", and the Plan trip button.
  - **Results:** a sticky header with the route summary, an Edit button and the preference toggle. Below it: route choices, the summary card, the route breakdown, the fuel chart, and the price sources.

## Visual language

| Token | Value | Used for |
|---|---|---|
| Ink | `#0a0a0a` (neutral-950) | Primary button, start pin, stop markers, selected route label |
| Surface | `#ffffff` | Panel, cards, unselected route labels |
| Subtle surface | neutral-50 / neutral-100 | Stat tiles, segmented controls, fuel rows |
| Border | neutral-200 (cards), neutral-300 (inputs) | |
| Muted text | neutral-500 | Secondary lines, hints |
| Route (selected) | `#1d4ed8` (blue-700), 5.5px line with 9px white casing | |
| Route (alternative) | `#93b4f5`, 4.5px line | Clickable |
| Fuel OK / low | emerald-500 / red-500 | Fuel gauges; "low" means at or below the 10% reserve |
| Reserve line | red-600, dashed | Fuel chart |
| Best badge | emerald-100 bg / emerald-800 text | Recommended route |

- **Type:** Geist Sans. The brand is set in uppercase with 0.2em letter-spacing. The trip duration is 30px medium weight. Body text is 14–15px, metadata 11–12px. Numbers use `tabular-nums`.
- **Shape:** cards use `rounded-xl` (12px), inputs and buttons `rounded-lg` (8px), pins and badges are fully round. Floating cards use `shadow-md`.
- **Map style:** OpenFreeMap Positron (light grey) so the blue routes and black markers stand out.

## Components

| Component | File | Notes |
|---|---|---|
| Start / end icons | `globals.css` `.ft-icon-*`, `.ft-pin-*` | Black circle with a play icon; checkered circle. Shared by the panel and the map. |
| Stop marker | `.ft-stop` | Black pill: numbered white dot plus price per litre, with a pointer tail. |
| Route label | `.ft-chip` | Duration, then "N stops · £cost". Black when selected. Placed where the route is furthest from the other routes. |
| Place input | `components/PlaceInput.tsx` | Combobox with suggestions; supports keyboard. |
| Segmented control | `PreferencePicker`, `UnitsToggle` | Grey track with a white raised pill for the selected option. |
| Summary card | `PlanDetails.tsx` | Duration, "Arrive at" pill, a timeline with stop dots, and fuel to buy / used / time at the pumps. |
| Stop card | `StopCard` | Grey header (stop number and ETA), brand avatar, and three stat tiles: **Add L** (bold), price per litre, cost. |
| Leg connector | `Leg` | Dashed blue line on the left with "Drive Xh Ym · N mi". |
| Fuel chart | `FuelChart.tsx` | SVG area chart of fuel % against distance, with the reserve line. |

## Updating screenshots

The script uses `playwright-core` with your installed Chrome (not a project dependency):

```bash
npm i --no-save playwright-core && node design/shoot.mjs
```
