# FuelTrip rewrite brief

Read this first. It is the starting point for the v0.2 rewrite.

## Where things stand

The v0.1 implementation was deleted on purpose. The design records were kept.

| | |
|---|---|
| `a2117d0` | the wipe (this commit's parent is the last commit with v0.1 code) |
| `41d8c9f` | full v0.1 implementation, also on `main` and tagged `v0.1-implementation` |

Retrieve any deleted file without checking anything out:

```bash
git show v0.1-implementation:src/lib/planner.ts
```

What is on disk now:

```
docs/technical-design.html     26 sections. The real spec of v0.1.
docs/FuelTrip-Technical-Design.pdf
docs/rewrite-brief.md          this file
design/README.md               UI spec: layout, colour tokens, components
design/screenshots/            7 shots, desktop + mobile, v0.1 UI
README.md                      product summary
src/app/                       layout.tsx, globals.css, placeholder page.tsx
```

The toolchain is intact and verified: `npm run build` and `npm run lint` are clean.
`npm test` exits 1 until the first test file lands. Stack is unchanged:
Next 16.3.6 (App Router), React 19, Tailwind 4, MapLibre GL 6, vitest.

## What this session is for

**Write the v0.2 spec. Do not write application code yet.**

The v0.1 technical design is not a blank page — it documents a system that worked,
and its sections 22 (Limitations), 23 (Roadmap) and 24 (Open issues) already list
what was wrong with it. The job is to decide what changes, and to write that down
before any code exists.

Output should be a spec in `docs/`, not prose in the chat.

## Reference material, and what to take from it

| Source | Take from it |
|---|---|
| `docs/technical-design.html` §5 Domain model | the units decision (km, minutes, litres, pence internally) — this was right, keep it |
| §11 The stop planner algorithm | the DP: labels of (stop, fuel on arrival), two purchase moves, `score = money + pencePerMin × extraMin`, dominance pruning |
| §10 Finding stations along a route | the funnel: bbox → 2.5 km corridor → 5 km bins, best 3 → real OSRM detours |
| §22 Limitations and risks | 9 known weaknesses, each with a mitigation already identified |
| §23 Roadmap | 19 tracked issues, suggested order #1 → #8 → #10 → #11 → #16, and a target architecture (Postgres + PostGIS, scheduled ingestion, self-hosted OSRM) |
| §26 Appendix: tunable constants | every magic number in one table |
| `design/README.md` | the UI is specified down to tokens and components; the rewrite does not need to redesign it |

## Decisions the spec has to settle

These are open. The brief does not answer them — the spec conversation should.

1. **Why rewrite at all?** Name the specific thing v0.1 got structurally wrong.
   Without this the rewrite will reproduce v0.1 with different file names.
2. **Scope of v0.2.** Is this a like-for-like rebuild on better foundations, or does
   it pull roadmap items forward? §23 suggests #1 (Fuel Finder, full station coverage)
   and #3 (off public services) are the ones that change the architecture.
3. **Data layer.** v0.1 fetched retailer feeds per request with a 30-minute per-process
   cache, which breaks on serverless cold starts. §23's target is scheduled ingestion
   into Postgres + PostGIS. Does v0.2 start there, or stay fetch-per-request?
4. **Where the planner lives.** It was a pure function with its inputs supplied by
   callers — that part held up well. Keep that boundary, and decide what else becomes
   a pure core with adapters around it.
5. **Module boundaries.** v0.1 was `src/lib/*.ts` flat files plus `src/lib/stations/`.
   Decide the seams before writing, not after.
6. **Testing.** v0.1 had 8 test files, all unit tests against pure functions, no
   integration or end-to-end tests. Decide what level of test the rewrite commits to.
7. **Fuel model.** §22 flags flat mpg as a real risk: motorway driving uses more, so
   plans can run close to the reserve. Is speed-based consumption (#4) in v0.2?

## Suggested order

1. Read `docs/technical-design.html` — at minimum §5, §10, §11, §22, §23, §26.
2. Answer decision 1 above. Everything else follows from it.
3. Settle decisions 2–7 in conversation, recording each as it is agreed.
4. Write `docs/v0.2-spec.md`: domain model, module boundaries, data flow, the
   planner contract, what is explicitly out of scope, and the open questions left.
5. Only then start on code, spec in hand.

## Conventions

- `AGENTS.md` warns that this Next.js version differs from training data. Read the
  relevant guide in `node_modules/next/dist/docs/` before writing code.
- Tabs for indentation (see `.editorconfig`); two prior commits exist purely to
  enforce this.
- Internal units are km, minutes, litres and pence. Convert at the edges only.
