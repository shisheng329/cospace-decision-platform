# Design

## P0-A operation kernel

`domain/layout.ts` owns discriminated unions for `LayoutOperation` and
`LayoutTransaction`. Operations contain enough before/after state to be inverted
without reading mutable UI state:

- add carries the complete added placement;
- remove carries the complete removed placement;
- move carries complete before and after placements;
- rotate carries complete before and after placements.

Duplicate and paste are normalized to add. Candidate acceptance and future AI or
collaboration batches use the same transaction type.

`engines/layout-operation-engine` validates and applies operations. Validation is
sequential inside a transaction, and the transaction commits only if every
operation succeeds. Locked units reject move, rotate, and remove. Count limits
apply only when an add increases the number of placements.

## History migration

`engines/layout-history` exposes a small history adapter contract.

- `LegacySnapshotHistory` wraps the previous snapshot behavior for parity and
  rollback.
- `OperationHistory` stores committed transactions and uses transaction inversion
  for undo.
- Store initialization resets both histories and never creates a history entry.
- Tests run identical operation sequences through both adapters and compare final
  layouts.
- The production store switches to `OperationHistory` only after P0-A tests pass.
- The legacy adapter remains in the repository through all P0-B verification.

## Keyboard ownership

`StudioLayout` owns one `useStudioShortcuts` hook. `Viewport2D` retains pointer,
hover, and drag behavior but no global keyboard listener. The hook ignores
editable targets and maps copy, paste, undo, redo, escape, remove, and rotate
exactly once.

## P0-B version persistence

`domain/design.ts` owns:

- `Design` metadata and `currentVersionId`;
- immutable `DesignVersion` records with parent, number, source, layout, and
  evaluation metadata;
- `WorkingLayoutRevision`;
- `CandidateLayout` with base revision, ordered operations, per-operation state,
  and lifecycle status.

`LocalStorageDesignRepository` becomes a compatibility facade over a new v1
repository. The v1 key contains a Zod-validated envelope with designs, versions,
working revisions, and candidates. On first access:

1. parse v1 if valid;
2. otherwise read the v0 array without mutating it;
3. validate and migrate each v0 item independently;
4. skip malformed records and report migration diagnostics;
5. write v1 only after a complete envelope is ready;
6. keep v0 unchanged on success or write failure.

The legacy `DesignLayout` facade remains readable by Gallery, details, saved-unit
reference checks, and old links while UI modules migrate to version-aware methods.
Legacy mock result fields are preserved only as legacy metadata and never promoted
to current Platform v2 evaluation.

## Candidate preview

The Studio store keeps a persisted candidate separate from `placedUnits`.
Preview rendering derives ghost cells from the candidate operation list.

- Accept one validates that operation against the current working layout, commits
  one transaction, and revalidates remaining operations.
- Accept all validates all remaining operations and commits one transaction.
- Reject marks the candidate rejected without modifying the working layout.
- Exit closes preview without accepting operations.
- A base revision mismatch marks the candidate stale and blocks acceptance.

The first production entry point is a deterministic “优化示例 / Demo candidate”
action that creates a candidate using the same general operation API. It is
visibly local/demo behavior and is not presented as AI.

## Version creation and restore

Saving creates a new immutable version under the current design, or a new design
and version when no design is active. Accepting candidate operations updates the
working revision but does not silently overwrite history. Restoring an old
version applies its layout as one transaction and creates a new version with
`source: restore` and `restoredFromVersionId`.

## Testing

- Unit tests cover operation apply/invert/validation, history parity and atomicity,
  v0 migration edge cases, repository version rules, and candidate acceptance.
- Component tests use Testing Library with jsdom for shortcuts, toolbar history,
  candidate controls, and version restore UI.
- Playwright covers the Studio workflow, refresh persistence, Gallery/detail
  navigation, candidate partial/all acceptance, and version restore.
- Node 22.23.1 runs typecheck, lint, unit/component tests, Playwright, Fallow, and
  an isolated production build.
