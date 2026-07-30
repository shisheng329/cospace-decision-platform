# Proposal: Fix custom units, scoring labels, and 3D grid alignment

## Why

User-created SpaceUnit previews lose white model surfaces on white backgrounds, custom units cannot be safely deleted, scoring labels do not match the research workbook, and the square Three.js grid is offset from the rectangular site.

## What Changes

- Generate light-gray axonometric previews and allow explicit preview regeneration for custom units.
- Allow deletion of unreferenced custom SpaceUnits while protecting built-in units and saved layouts.
- Align the mock scoring rule structure and weights with workbook sheet `07_scoring`.
- Replace the square `GridHelper` with exact rectangular grid line segments.
- Remove the Studio 3D information overlay and hide performance controls outside the development audit page.

## Boundaries

- Do not modify GLB assets, collision rules, formal scoring formulas, target values, or built-in SpaceUnit records.
- Keep mock scoring visibly marked as test output.
