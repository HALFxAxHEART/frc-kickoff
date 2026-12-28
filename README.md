# 5090 Season Tools (FRC Kickoff)

A yearly-refreshed FRC kickoff planning tool: game breakdown, cycle-time calculator,
robot design matrix, and a mechanism (intake/shooter/indexer/climber) reference library.

No login — single shared workspace.

## Site shell (theme, navigation, season calendar)

- **Theme.** Dark is the default for every visitor (the OS setting is ignored). The header toggle switches to light and the
  choice is kept in `localStorage` under `frc-theme`. A tiny inline script in `apps/web/index.html` and
  `apps/web/wiring/index.html` sets `data-theme` before first paint, and the wiring editor reads the same key
  (`apps/web/src/wiring/ui/theme.ts`). CSS variables for both themes are at the top of `apps/web/src/styles/index.css`.
- **Navigation.** One config file, `apps/web/src/nav.ts`, feeds the desktop dropdowns, the phone drawer and the home page tiles.
  To add a page: add an entry to a group in `nav.ts` and a `<Route>` in `App.tsx`. The Team Hub group shows only when
  `VITE_HUB_URL` is set at build time (set it as a build-time variable in Coolify; the Dockerfile passes it through).
- **Intake Lab.** `/intake-lab` has four tabs picked by `?tab=`: rollers (default), `slapdown`, `straightener` and `path`. The old
  `/preview/...` addresses redirect there. Each lab can export a dimensioned PDF drawing or a full-size DXF in inches: the labs build
  a `DrawingSpec`, `packages/shared/src/sim/drawing.ts` lays it out, and `apps/web/src/features/drawing` writes the files. Frame
  height (for a lift kit or taller wheels) is added to the stored layout in one place per lab before anything is simulated or drawn.
- **Season calendar.** `packages/shared/src/season/2027.ts` holds the public dates (kickoff, weeks, milestones,
  events). It is a copy of the team's planning files; change it there when the plan changes. Meeting times, places and
  day-by-day plans belong in `season/2027-private.ts`, which is committed empty because this repository is public.
  `calendar.ts` has the date maths (week number, days to go, next meeting) and `calendar.test.ts` the tests.
  Home (`/`) and `/season` read from it.

## Updating for a new game each Kickoff

1. Add `packages/shared/src/games/<year>.ts` following the `GameBreakdown` shape in
   `packages/shared/src/games/types.ts`.
2. Register it in `packages/shared/src/games/index.ts`'s `GAME_BREAKDOWNS` map and bump
   `CURRENT_GAME_YEAR`.
3. Redeploy.

## Dev

```
bun install
bun run db:migrate   # needs DATABASE_URL
bun run dev
```

## 5090 Wiring (`/wiring/`)

A robot wiring-diagram editor (power, CAN, network, air) built on
[Paradox Diagram](https://github.com/Paradox2102/ParadoxDiagram) by FRC Team 2102 Paradox (MIT License,
see `apps/web/src/wiring/LICENSE-ParadoxDiagram.txt`). Device icons are 2102's CC0 collection in
`apps/web/public/wiring/icons/`, plus three 5090 icons in `icons/5090/` (Brainboxes SW-005, Thriftiest Cam,
power hat).

What 5090 added on top of Paradox Diagram 1.3.4:
- **Team diagrams**: Team menu → save/open/delete on the kickoff server (`wiring` tRPC router,
  `wiring_diagrams` table). A save over someone else's newer save asks before overwriting.
- **5090 templates** (New menu): standard base and the 2026 robot, following the 5090 Electrical Reference
  (`apps/web/src/wiring/team/templates.ts`).
- 5090 branding, dark theme by default, no usage tracking, no MCP/API page.

It is a separate Vite page (`apps/web/wiring/index.html`) so Paradox Diagram's global CSS never touches the
kickoff app, and it type-checks with its own `tsconfig.wiring.json` (upstream's strictness). To update from
upstream: copy `src/` over `apps/web/src/wiring/` (keep `team/`, and re-apply the small edits in `ui/App.tsx`,
`ui/Header.tsx`, `ui/Gallery.tsx`, `ui/theme.ts`, `usage/track.ts`, `export/svg.ts`, `main.tsx`).
