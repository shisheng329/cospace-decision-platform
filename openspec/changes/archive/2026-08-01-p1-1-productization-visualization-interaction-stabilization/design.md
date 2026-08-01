# Design: P1.1 stabilization

## Layer ownership

- `domain/` owns static grid-surface contracts and canvas interaction types.
- `engines/` derives dynamic occupancy, analysis eligibility, and visibility obstruction from project data and placed units.
- `repositories/` persists project-scoped analysis and view preferences without storing them in a design version.
- `features/` renders the resulting state and never embeds scoring or visibility algorithms.

## Static versus dynamic geometry

Static grid cells are `road`, `ground`, `restricted`, or `outside`. DTwin explicitly records its historical blocked-road coordinates as `road`; no engine infers road semantics from `blockedCells`. Dynamic occupancy and obstruction are computed from the current placed SpaceUnits, footprint, rotation, height, and evaluation attributes on each operation.

Eligible analysis cells must be in-site and either road/ground or explicitly enabled restricted cells. They receive layer-specific calculated values; no neighboring-value interpolation is used. Visibility rays traverse roads and ground, while only dynamic entities with a valid height and blocking attribute can block them.

## View state

The persisted project workspace view preference is validated on load. The 3D runtime switches projection on one scene/renderer/controls lifecycle. An axonometric preference selects an orthographic camera and standard fitted preset; a WebGL failure falls back to 2D and updates the preference.

## Verification

P1.1-A validates entry/copy governance, P1.1-B validates analysis and canvas changes, and P1.1-C validates Three.js behavior. Each checkpoint records targeted tests before the next starts. Functional commits precede a dedicated OpenSpec archive/documentation commit.
