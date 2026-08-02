# Design: Studio workspace, placement codes, and local Design lifecycle

## Project and Design code ownership

`ProjectSpaceUnitCodeRegistry` owns the letter assigned to each SpaceUnit in one Project. Template mappings are explicit; custom mappings are persisted per project and reserved codes are never reused. The same SpaceUnit may use a different letter in another Project.

`Design.nextInstanceNumberBySpaceUnitId` is the only formal mutable instance-number authority. A `PlacedSpaceUnit` stores its confirmed `instanceNumber`; versions store immutable placement snapshots, working revisions do not own counters, and candidate proposals reserve numbers against a copy until accepted.

## Storage evolution

The existing `cospace.designs.v1` key accepts both envelope 1.0.0 and 1.1.0. Migration assigns stable placement numbers by Design history and placement identity, derives each Design counter from confirmed history, and writes 1.1.0 only after validation. A failed write leaves the original payload and repository cache unchanged.

Complete Design deletion is one validated replacement of the core envelope containing Designs, versions, working revisions, candidates, and a pending auxiliary-cleanup record. Auxiliary cleanup runs after the core commit. An interrupted or failed cleanup is retried from the persisted marker and never resurrects the deleted Design.

## Workspace and presentation

Workspace layout preferences are stored separately from Design content. Reset restores panel sizes, split ratios, collapse state, display-control state, interaction mode, and fit state while preserving the current view mode and every Design/history/evaluation value.

The 2D canvas derives a display code from the project type code plus the placement instance number. The label is anchored to the first composition BaseUnit and follows the same rotation transform as the footprint. Full names and details remain available through tooltip, selection details, and accessibility labels.

## Local permissions

A persistent local-browser actor represents ownership until P3 supplies authenticated actors. UI visibility and repository mutation both use the same `canDeleteDesign` capability. Local and migrated Designs owned by the actor are manageable; example, system, or foreign-owned Designs are protected.

## Verification

The first functional commit covers workspace, presentation, codes, migration, and copy. The second covers permissions, recoverable deletion, Gallery, and route synchronization. Full unit, component, E2E, build, Fallow, and strict OpenSpec checks precede a documentation-only archive commit.
