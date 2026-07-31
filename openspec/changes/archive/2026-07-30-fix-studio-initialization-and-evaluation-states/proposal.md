# Proposal: Fix Studio initialization and evaluation states

## Why

Studio currently restores the first compatible browser-saved layout on mount, so a normal visit does not start empty. Empty layouts are still evaluated, outdoor analysis is limited to explicitly classified cells, and the layer panel counts incomplete result objects as generated layers.

## What Changes

- Start ordinary Studio routes with an empty layout and load saved layouts only through an explicit `layoutId`.
- Keep the default example behind the existing user-triggered reset action.
- Add explicit idle, calculating, partial, complete, and failed evaluation states.
- Derive outdoor analysis cells from all legal unbuilt site cells.
- Add deterministic visibility viewpoints when explicit public/path cells are absent.
- Count and enable only evaluation layers that contain valid current-run data.
- Map engine warning codes to localized user-facing messages.

## Boundaries

- Do not change platform_v2 formulas, weights, Excel parameters, models, compositions, grid dimensions, or DesignLayout schema.
- Do not delete or automatically restore browser-saved layouts.
- Do not change Three.js loading or rendering behavior.

