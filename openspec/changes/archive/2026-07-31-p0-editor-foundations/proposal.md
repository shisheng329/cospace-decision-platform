# Proposal: P0 editor foundations

## Why

The Studio currently registers overlapping global shortcuts, applies the add-only
`maxPlacedUnits` rule to move and rotate validation, ignores the `locked` flag,
and stores undo/redo as whole-layout snapshots. Saved layouts are also flat v0
records without version history, migration isolation, or a safe candidate review
workflow.

These gaps make later AI and collaboration changes unsafe because a batch of
proposed edits cannot be reviewed, committed, reverted, or persisted as one
well-defined transaction.

## What Changes

P0-A:

- Route Studio keyboard commands through one listener.
- Enforce locked placement constraints for move, rotate, and remove.
- Apply `maxPlacedUnits` only to operations that increase placement count.
- Introduce typed `LayoutOperation` and `LayoutTransaction` domain models.
- Add deterministic apply, validate, invert, and atomic transaction execution.
- Replace production snapshot history with operation history after parity tests,
  while retaining a legacy snapshot adapter as a rollback path through P0.
- Add toolbar undo/redo and automated unit, component, and browser tests.

P0-B:

- Introduce `Design`, immutable `DesignVersion`, and working revision metadata.
- Migrate legacy `cospace.design-layouts.v0` records into a validated v1 envelope
  without modifying or deleting the v0 key.
- Isolate malformed legacy records instead of dropping an entire collection.
- Introduce `CandidateLayout` and a general preview workflow for add, move,
  rotate, and remove operations.
- Support accepting one operation, accepting all remaining operations as one
  transaction, rejecting, and exiting preview.
- Restore a historical version by creating a new `source: restore` version.
- Persist version and candidate state across refresh.

## Boundaries

- Preserve `Project` as the platform aggregate and preserve existing routes.
- Do not change scoring formulas, environmental analysis, Three.js precision,
  Supabase, authentication, AI providers, or collaboration behavior.
- Do not delete `cospace.design-layouts.v0`.
- Do not delete the legacy snapshot history adapter during P0.
- Candidate operations never modify the working layout until explicitly accepted.
- P0 stops after its own verification and commit; P1 is not started.
