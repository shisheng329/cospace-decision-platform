# CoSpace Decision Platform Prototype 0.1

CoSpace Decision Platform is a configurable participatory spatial decision platform built around `Project`. DTwin Student Community is the first built-in mock template, not the only supported scenario.

## Tech Stack

- Next.js
- React
- TypeScript
- Tailwind CSS
- Zustand
- Recharts
- lucide-react
- Three.js dependency reserved for future 3D work
- JSON mock data
- localStorage

## Local Commands

This environment did not have `pnpm` installed, so the project uses npm.

```bash
npm install
npm run dev
npm run build
npm test
```

Open `http://localhost:3000`.

`npm test` runs `tsc --noEmit` so it can be used non-interactively in this prototype.

## Main Routes

- `/`
- `/templates`
- `/projects`
- `/projects/new`
- `/projects/dtwin-student-community`
- `/projects/dtwin-student-community/studio`
- `/projects/dtwin-student-community/units`
- `/projects/dtwin-student-community/builder`
- `/projects/dtwin-student-community/rules`
- `/projects/dtwin-student-community/sim`
- `/projects/dtwin-student-community/gallery`
- `/projects/dtwin-student-community/members`
- `/projects/dtwin-student-community/settings`
- `/design/[designId]`

## Mock Data

All DTwin data under `data/templates/dtwin-student-community/` is mock data and is marked with `mock: true`. Real uploads, Supabase, login, realtime collaboration, Docker, and high-fidelity CFD are intentionally out of scope for Prototype 0.1.

## Architecture

- `domain/`: core TypeScript types.
- `repositories/`: JSON and localStorage data access.
- `engines/`: scoring, formula, simulation, and geometry logic.
- `features/`: route-level feature modules.
- `components/`: shared UI and layout components.
- `data/`: mock project templates.
- `docs/`: design, interaction, and deployment notes.

## GitHub and Vercel

See `docs/deployment.md` for GitHub upload and Vercel preview deployment steps.

## Baseline Recovery

After the first private GitHub publish, the repository should include the tag `prototype-0.1-baseline`.

To inspect that recovery point:

```bash
git checkout prototype-0.1-baseline
```

To create a recovery branch from it:

```bash
git checkout -b restore/prototype-0.1-baseline prototype-0.1-baseline
```

The intended GitHub repository is private and named `cospace-decision-platform`.
