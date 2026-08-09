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

The left unit/layer pair and right score/Assistant pair use the same 12 px normal-flow horizontal Splitter. Each stores a normalized percentage, re-constrains through ResizeObserver, and protects approximately 160 px per expanded pane. Pointer capture, pointer cancellation, window-blur cleanup, touch input, and ArrowUp/ArrowDown share one implementation. The former 45 percent score ceiling is removed. Version history remains outside the resize pair and defaults collapsed.

Right-module native dragging is attached only to the six-dot grip button; the module body is not draggable. This preserves native selection and editing in ordinary content and the Assistant textarea while retaining grip drag, keyboard ordering, and collapse controls.

The radar remains a five-dimension visualization. Accessible hit targets provide mouse, touch, Tab, Enter/Space, focus indication, and Escape behavior without turning the chart's SVG labels into fragile controls. Detail content stays inside the score module and hides formula identifiers. Toast types have explicit duration/close rules and cleanup. The fixed lower-left stack keeps the legend above vertical display controls and does not move with pan/zoom.

## Commit and verification boundary

The first commit contains runtime, persistence, registry, Provider, schemas, fingerprint, allocator, Candidate coordination, and their tests/spec delta. The second contains Studio workspace, analysis scales, radar, Toast/overlay, comparison presentation, component tests, and the Studio spec delta. Both commits are local only. Quality, E2E, independent build, strict OpenSpec validation, diff checks, and working-tree checks run before stopping; the manual acceptance task remains open.

## Manual-acceptance convergence

The Assistant is the only owner of the Proposal-to-Candidate review flow. A successful Provider call creates a Candidate only when at least one operation survives schema and layout validation. Clarifications and non-executable adjustments remain Proposal issues: they retain an explanation but never receive Ghosts, Candidate operation statuses, or accept/reject controls. Version history contains immutable versions and restore actions only.

Existing Design instance numbers continue to be allocated exclusively from `Design.nextInstanceNumberBySpaceUnitId`. WorkingRevision number data is a recovery/consistency snapshot, never an allocator. Candidate add acceptance drafts the Design allocator, numbered placement, WorkingRevision, and Candidate state and commits them in one Envelope write; failure advances none of them.

One TargetRegionResolver serves Provider ranking, request baselines, Candidate comparison, and tests. It prefers project regions, then template regions, then a middle-third interpretation over analysis-enabled site cells. An empty middle third resolves to the closest valid cell and its smallest stable valid neighbourhood; a site with no analysis-enabled cells produces a `region_unavailable` issue rather than silently using whole-site results. The resolved target cells are frozen in the request baseline.

Only Candidates with pending operations are active. Terminal Candidates never reopen Ghosts, block a new request, or restore `candidate_review` after refresh. Completion may leave a short non-interactive Assistant summary. Candidate review uses a sticky aggregate action bar and compact operation cards; secondary evidence, risks, assumptions, and global deltas are disclosure content.

The right rail no longer treats three module ratios as its primary layout. Score content is compact, Assistant is the flexible work area, and Version history defaults collapsed. Legacy ratios are read only for migration. A single optional normalized score/Assistant split may be retained, while Version history never participates in resizing. Candidate Ghosts add shape semantics in addition to color: add has a plus marker, move has origin/target/connector, rotate has before/after/rotation indication, and remove has a deletion mark.

The local Provider classifies normalized requirements before any operation scan. Analysis and hypothetical terms win over mutation terms and return current aggregate explanations only. Explicit move requires both an existing placement identity and a resolvable destination; unsupported optimization or unknown text returns a clarification. Green optimization evaluates landscape adds and retains only positive target or global deltas. This removes the previous fallback that mapped broad metric language to movement of the first unlocked placement. The Assistant renders executable operations as Candidate review, issues as clarification, and operation-free issue-free results as one analysis card.

## Final manual-acceptance hardening

Candidate mutations expose one product-facing status boundary. Component busy state is released in `finally`, while repository failures leave the prior Store, history, allocator, Candidate, and interaction mode intact. Revalidation derives activity from pending operations rather than the coarse Candidate status: no pending operation produces an accepted, rejected, or completed terminal Candidate, including when a remaining operation becomes invalid after an earlier acceptance. A later independent formal edit clears only the in-memory completion summary; it does not rewrite the persisted terminal Candidate history.

The simplified right rail has two distinct states. With no saved score/Assistant split, the score module uses compact intrinsic height with a bounded maximum and the Assistant consumes the remainder. Pointer or keyboard resizing measures the rendered score height, creates one normalized percentage preference, and thereafter applies that explicit split. Optional height and display-code metadata pass through presentation formatters so raw missing values and internal placement identities do not leak into the viewport.
