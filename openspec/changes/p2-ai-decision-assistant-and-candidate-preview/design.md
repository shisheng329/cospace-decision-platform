# Design

## Decision context and determinism

`DecisionContextBuilder.build()` is asynchronous. It returns the exact normalized context read by the local provider and a SHA-256 `contextFingerprint` produced with `crypto.subtle.digest`. Canonical serialization sorts object keys and all business collections. `requestId`, `requestedAt`, abort signals, and presentation preferences are outside the fingerprint and cannot affect business output.

The fingerprint payload includes the active design/revision, placements and locks, resolved footprints and instance information, selected placement and SpaceUnit, SpaceUnit/BaseUnit property versions, surface revision and constraints, actual sunlight/wind parameters, complete active VisibilityProbe state, allowed operations, available units, scoring version, and the analysis inputs/summaries actually passed to the provider.

## Provider and insights

The local provider uses deterministic rule filtering, a bounded shortlist, and limited full evaluations. A request envelope carries cancellation and audit metadata, while proposal content depends only on normalized requirement and context. `DecisionInsight` is a separate read-only result generated after a committed transaction; it is capped at three items, has evidence and related placement IDs, and is discarded when design, revision, fingerprint, task identity, or cancellation no longer matches.

## Candidate lifecycle

New Candidate data uses `operationStatuses` as its sole persisted state source, with revision/layout/context baselines, `lastAppliedRevisionId`, and a persisted `DecisionProposalSnapshot`. Legacy `operations[].state` is read-only compatibility input and is deterministically normalized. Pending add instance numbers are preview-only; formal numbers are allocated only inside the accepting repository transaction.

Candidate self-acceptance updates the WorkingRevision, formal counter, accepted status, Candidate baseline, and remaining-operation validation in one coordinated Envelope write. Manual edits, undo/redo, restores, design changes, parameter changes, definition changes, and external-tab updates stale unfinished Candidates. Comparison always uses the current layout against a projection of remaining valid and pending operations.

## Persistence and migration

The local Design Envelope advances to 1.2.0 while accepting 1.0.0 and 1.1.0. Historical versions without analysis state receive the immutable versioned legacy snapshot; migration creates new deep-copied objects and never mutates or overwrites the original data on failure. Submitted user requirements are persisted in proposal snapshots; input drafts, controllers, loading state, provider diagnostics, and full derived grids are not persisted.

## Studio layout

The right side retains the compact score summary above a collapsible, vertically resizable workspace. P2 exposes `智能建议` and `版本记录` tabs. The assistant shows insights, requirement input, proposal evidence, Candidate preview, and current-versus-projected comparison. It never automatically modifies layout and does not replace an active Candidate review.
