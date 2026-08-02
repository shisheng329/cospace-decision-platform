# Design

## Domain contracts

`SpatialAnalysisResult` is a discriminated union:

- `ScalarGridResult` (`kind: "scalar-grid"`) for `green-ratio` and `sunlight`.
- `VectorGridResult` (`kind: "vector-grid"`) for `wind`, with a direction and magnitude per valid analysis cell.
- `VisibilityAnalysisResult` (`kind: "visibility-analysis"`) for one confirmed user probe, with classified rays, coverage cells, and the dominant blocking SpaceUnit.

Every result carries status, numeric range, unit, localized legend, warnings, and `SimulationProvenance`. Provenance distinguishes `platform_v2`, `heuristic`, `mock`, and `external`, and carries an explicit precision statement.

The existing S44 `visual_permeability_v2` indicator remains the site-level evaluation input. It is not exposed as the user-probe result. Visibility spatial output exists only when the user creates a probe.

## Coordinates and heading

- Grid row increases toward screen/world south; grid column increases toward screen/world east.
- World X is east and equals grid-column distance; world Z is south and equals grid-row distance; world Y is elevation.
- Cell positions use cell centers: `x = (col + 0.5) * cellSizeM`, `z = (row + 0.5) * cellSizeM`.
- Heading is clockwise from grid/world north: 0° north, 90° east, 180° south, 270° west.
- 2D screen coordinates map east to the right and south down.

These contracts are shared and frozen for P4, but P1 performs only deterministic 2D envelope-level ray sampling.

## Deterministic engines

Green ratio and sunlight retain the values that feed platform v2 scoring. Wind retains the same weighted blockage/corridor calculation and exposes the weighted direction vector plus local magnitude. No random source is used.

The probe engine samples a fixed angular sequence across the horizontal FOV. It traces at a deterministic step against allowed cells and simplified occupied-cell envelopes. Rays are classified as visible, partially visible, or blocked; blockers are aggregated to determine the dominant SpaceUnit. The result explicitly states that it is heuristic envelope analysis, not regulation- or survey-grade analysis.

## Studio state and persistence

The store owns one `activeAnalysisLayer`, one opacity value, and a probe editor state. Visibility activation without a current confirmed probe enters placement mode. Probe selection accepts only legal allowed, unblocked, and unoccupied cells. The draft is confirmed explicitly; edit and delete remain available.

Analysis preferences and the confirmed/draft probe are persisted in a project-scoped, versioned localStorage envelope. Corrupt or unavailable storage falls back safely without affecting P0 design storage.

## Rendering

The 2D viewport renders in this order:

1. site base;
2. grid;
3. ordinary SpaceUnit fill;
4. active analysis overlay;
5. SpaceUnit outlines and readable labels;
6. selection, candidates, probe editor, and future markers.

When an analysis is active, ordinary fills become transparent enough to reveal the result while outlines and labels remain legible. Wind vectors are deterministically downsampled. Visibility uses a divergent fan and distinct visible/partial/blocked colors.

## Rollback

The P1 commit is independently revertible with `git revert`. P0 design data is untouched. The new project-scoped analysis envelope can remain harmlessly in localStorage after rollback and is never destructively migrated.
