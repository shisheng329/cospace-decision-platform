# Tasks

## P1-A: Analysis data and engines

- [x] Define discriminated scalar, vector, and visibility result contracts with provenance.
- [x] Freeze grid/world coordinate and heading conventions for P4 reuse.
- [x] Refactor green ratio and sunlight into scalar grid results.
- [x] Refactor wind into a deterministic vector grid with direction and magnitude.
- [x] Keep S44 site-level visibility scoring separate from user probe analysis.
- [x] Implement deterministic 2D probe validation, FOV sampling, obstruction, and dominant-blocker analysis.
- [x] Keep public-space and circulation score-only.
- [x] Add and pass P1-A unit tests before P1-B.

## P1-B: Studio visualization and interaction

- [x] Replace primary analysis checkboxes with a single-select control including Off.
- [x] Keep grid, unit outlines/names, candidates, and selection as auxiliary overlays.
- [x] Implement required render order and analysis-mode unit transparency.
- [x] Add legend, range, unit, opacity, provenance, precision, loading, empty, and error presentation.
- [x] Render downsampled wind direction arrows and magnitude.
- [x] Implement probe selection, heading drag, parameter controls, confirmation, modification, and deletion.
- [x] Render visible, partial, and blocked fan regions plus the dominant blocker.
- [x] Add a visibly disabled pre-P4 3D viewpoint entry.
- [x] Persist project-scoped analysis preferences and probe state safely.
- [x] Add component tests and E2E coverage.

## Verification and release

- [x] Run P0 core regression tests.
- [x] Run typecheck, lint, unit, component, E2E, Fallow audit, and isolated build.
- [x] Complete browser Console, refresh/persistence, and visual checks.
- [x] Capture sunlight, wind, probe selection, visibility fan/blocking, and label-readability screenshots outside Git.
- [x] Archive this change only after implementation, tests, and documentation agree.
- [x] Create one independent P1 commit and stop before P2.
