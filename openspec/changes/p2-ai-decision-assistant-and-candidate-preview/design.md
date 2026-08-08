# Design

## Formal numbering and coordinated persistence

A Design owns nextInstanceNumberBySpaceUnitId; every PlacedSpaceUnit.instanceNumber in a saved Design is allocated from that map. A WorkingLayoutRevision may carry instanceNumberSnapshot only as a recovery/consistency snapshot. It has no allocation API and is never consulted as a competing counter.

A draft Project uses a persisted DraftInstanceAllocator keyed by project and draft identity. Draft add, Candidate acceptance, remove, reject, stale, and Undo/Redo never decrement that allocator. Saving a draft as a Design writes the draft placements, the safe maximum of the draft allocator and historical placements, the Design allocator, and the WorkingRevision snapshot in one Envelope write, then removes the draft allocator. Existing Designs continue reading only the Design allocator.

commitWorkingLayout prepares a revision, reconciled placements, allocator snapshot, and optional Candidate and writes them together. It verifies the expected previous revision and Candidate timestamp before writing. A storage failure leaves the previous Envelope, Store, and history untouched. An old envelope whose placement, revision snapshot, and Design counter disagree is repaired once by a monotonic safe upper bound and a migration diagnostic.

## Decision schemas, canonical data, and Web Crypto

DecisionContextSchema, DecisionProposalSchema, and DecisionProposalSnapshotSchema validate runtime and persisted data. Snapshot normalization supplies the current schema version while accepting the legacy optional version field. Canonical serialization sorts object keys, omits undefined object properties, rejects undefined array members, non-finite numbers, unsupported prototypes, and unsupported values. The business fingerprint API is asynchronous and uses Web Crypto SHA-256 only.

The runtime reports isSecureContext, crypto, crypto.subtle, and the failing phase through a structured development diagnostic. Product UI receives a generic actionable message. No hand-written SHA-256 fallback is included because the supported Node 22 and local browser paths provide crypto.subtle; a fallback would require a separate demonstrated environment gap and vector/parity tests.

## Target-aware deterministic Provider

The Provider first resolves explicit spatial intent into a deterministic target cell set: the middle third for central requests, a north-aware directional third, selected placement or display-code 10 m neighborhoods, and a clarification for entrance requests without trusted entrance data. It computes target and global layer aggregates and ranks target delta before global delta and stable coordinate order. Without an explicit target, it uses the global aggregate.

The first 24 legal positions are inspected in deterministic order and at most 12 run the available candidate evaluation path. Abort checks occur during the scan. A normal improvement request cannot produce remove. A remove request resolves a formal display code before selection state; unknown, duplicate, or locked targets produce clarification. Provider add operations never contain a formal instance number.

## Registry and analysis scales

Registry reconciliation considers built-in units, custom units, and historical Design references. Missing historical IDs retain their project code and reserve it. DTwin has an explicit migration that proposes P-T only after verifying each target code is unused by the stored registry and reserved codes; a conflict falls back to the generic next-available allocator. Other Projects always use project identity, existing registry, reserved codes, stable unit order, and nextAvailableCode.

AnalysisColorScale is the single scale contract. Green ratio is [0,100] percent, relative wind strength is [0,1], sunlight reads the stable simulation-rule range (DTwin [0,6] hours), and visibility is a visible/partial/blocked discrete scale. Missing data is a separate style. Viewport, Legend, current layout, and projected Candidate comparison use identical domains and stops.

## Studio workspace and accessibility

The right rail stores order, collapsed state, and normalized ratios for the score, assistant, and version modules. Collapsed modules consume header height only; expanded modules redistribute the available body height and enforce a 96 px expanded-body minimum. Handles exist only between adjacent expanded modules, pointer and keyboard resizing normalize ratios, and window resize re-constrains without replacing valid user ratios. Drag and keyboard reordering remain inside the rail.

The radar remains a five-dimension visualization. Accessible hit targets provide mouse, touch, Tab, Enter/Space, focus indication, and Escape behavior without turning the chart's SVG labels into fragile controls. Detail content stays inside the score module and hides formula identifiers. Toast types have explicit duration/close rules and cleanup. The fixed lower-left stack keeps the legend above vertical display controls and does not move with pan/zoom.

## Commit and verification boundary

The first commit contains runtime, persistence, registry, Provider, schemas, fingerprint, allocator, Candidate coordination, and their tests/spec delta. The second contains Studio workspace, analysis scales, radar, Toast/overlay, comparison presentation, component tests, and the Studio spec delta. Both commits are local only. Quality, E2E, independent build, strict OpenSpec validation, diff checks, and working-tree checks run before stopping; the manual acceptance task remains open.
