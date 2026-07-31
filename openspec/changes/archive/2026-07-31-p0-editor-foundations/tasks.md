# Tasks

## P0-A

- [x] Remove duplicate shortcut ownership and add single-listener component tests.
- [x] Fix count-limit behavior for move and rotate.
- [x] Enforce locked move, rotate, and remove constraints in pointer, shortcut, toolbar, and context-menu paths.
- [x] Add `LayoutOperation`, `LayoutTransaction`, validation, application, and inversion.
- [x] Add legacy snapshot and operation history adapters with parity tests.
- [x] Switch the production store to atomic transaction history while retaining the legacy adapter.
- [x] Add toolbar undo/redo and batch transaction coverage.
- [x] Run P0-A unit, component, E2E, typecheck, lint, Fallow, and build gates.

## P0-B

- [x] Add Design, DesignVersion, WorkingLayoutRevision, and CandidateLayout models.
- [x] Add a Zod-validated v1 envelope and non-destructive, idempotent v0 migration.
- [x] Add version-aware repository methods and legacy compatibility facade.
- [x] Add candidate preview rendering and persisted review state.
- [x] Add accept-one, accept-all, reject, exit, stale handling, and atomic undo.
- [x] Add version list, save-as-version, and restore-as-new-version behavior.
- [x] Add migration, repository, candidate, component, and E2E coverage.
- [x] Run the complete P0 quality, build, browser, console, refresh, and persistence matrix.
