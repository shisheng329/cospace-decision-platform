# Design System

## UI Direction

The UI translates the Gemini Canvas reference into a maintainable product system, not a single-file copy. The visual tone is clean, light, dashboard-like, and suitable for repeated design review work.

## Tokens

- Background: `slate-50`.
- Surfaces: white cards and panels with `slate-200` borders.
- Primary accent: blue `#2563eb`.
- Supporting colors: emerald for positive states, amber for mock/warnings, rose for destructive actions.
- Radius: mostly `8px`; avoid oversized decorative cards.
- Shadows: light panel shadow only for layered tools and modal surfaces.

## Layout

- Global top bar with platform identity, template library, projects, help, language switch, and guest mode.
- Project pages add breadcrumb and project navigation.
- Studio uses a three-column tool layout: SpaceUnit library, viewport, scoring dashboard.
- The viewport is the main working surface, not a marketing hero or decorative preview.

## Component Rules

- Use lucide-react icons for common commands.
- Keep scoring and simulation data in engines and repositories, not UI components.
- Use cards for repeated items and panels; do not nest decorative cards.
- Text must remain compact and scannable for professional design workflows.

## Mock Data Marking

Mock content uses visible labels or `mock: true`. DTwin data is a template placeholder and must not be treated as real design data.
