# CoSpace Decision Platform Prototype 0.1 Implementation Plan

## Summary

Build a modular Next.js frontend prototype for CoSpace Decision Platform. The project is driven by `Project`; DTwin Student Community is only the first built-in `ProjectTemplate`.

## Phases

1. Create Next.js, TypeScript, Tailwind, React project structure.
2. Define core domain types for Project, SpaceUnit, scoring, simulation, and design layouts.
3. Create DTwin mock template data under `data/templates/dtwin-student-community/`.
4. Implement repository abstractions over JSON and localStorage.
5. Implement scoring, formula, simulation, and geometry engines outside React components.
6. Implement platform pages, project pages, Studio, Unit Builder, Gallery, and placeholder admin pages.
7. Add README and docs for design system, UI interactions, deployment, GitHub, and Vercel.
8. Run install and build checks, then fix TypeScript and Next build errors.

## Non-Goals

- No Supabase.
- No login.
- No real upload.
- No realtime collaboration.
- No Docker.
- No high-fidelity CFD.

## Data Policy

All built-in DTwin data is marked as mock and must not be presented as real design, survey, or simulation data.
