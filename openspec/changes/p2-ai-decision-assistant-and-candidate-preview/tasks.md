# Tasks

## P2-PRE: analysis-state preservation

- [x] Upgrade Design Envelope schemas to 1.2.0 while accepting 1.0.0 and 1.1.0.
- [x] Preserve analysisState in DesignVersion and WorkingLayoutRevision.
- [x] Migrate missing historical analysisState using the fixed versioned legacy snapshot.
- [x] Deep-copy snapshots during save and restore; keep migration idempotent and failure-safe.
- [x] Add migration, schema, restore, and template-default-change regression tests.

## P2.0: deterministic decision foundation

- [x] Add DecisionContext, DecisionProvider, DecisionProposal, evidence, snapshot, and budget types.
- [x] Implement canonical serialization and one asynchronous Web Crypto SHA-256 fingerprint path.
- [x] Include every provider-relevant context field and exclude request/audit/UI-only fields.
- [x] Implement deterministic bounded local generation, cancellation, and explicit-delete safety rules.
- [x] Add the Change Spec Delta and strict validation evidence.

## P2.1: real-time decision assistant

- [x] Add assistant UI, requirement input, loading/cancel/error states, and product-facing copy.
- [x] Generate 1-3 asynchronous DecisionInsights after committed layout transactions.
- [x] Prevent stale or out-of-order insights from replacing newer feedback or Candidate review.
- [x] Add component and E2E coverage for operation feedback and cancellation.

## P2.2: Candidate review

- [x] Add operationStatuses, fingerprints, lastAppliedRevisionId, and DecisionProposalSnapshot persistence.
- [x] Normalize legacy operation states in the Repository compatibility layer.
- [x] Add Ghost preview, explicit per-item actions, all-available acceptance, reject, and abandon actions.
- [x] Allocate formal add numbers only during successful acceptance transactions.
- [x] Revalidate remaining operations and distinguish self-acceptance from external staleness.

## P2.3: dynamic comparison and release checks

- [x] Recompute current-versus-projected analysis after each accepted operation.
- [x] Restore submitted requirement and Candidate explanation after refresh.
- [x] Run P0/P1 regression and the complete P2 quality matrix.

## P2.4: revised runtime reliability

- [x] Enforce Design-only formal allocator authority and independent draft allocator migration.
- [x] Coordinate revision, Candidate, allocator, and Store/history progression after a successful Envelope write.
- [x] Add Decision schemas, canonical boundary checks, Web Crypto readiness diagnostics, and deliberate no-fallback policy.
- [x] Add target-region aggregate resolution, target-first ranking, display-code deletion, and bounded candidate evaluation.
- [x] Add historical Registry reconciliation and DTwin-only conflict-checked P-T migration.
- [x] Add runtime regression coverage for allocator, migration, target ranking, schemas, and fingerprint parity.

## P2.5: revised Studio workspace

- [x] Share stable AnalysisColorScale domains across Viewport, Legend, and Candidate comparison.
- [x] Persist normalized right-rail ratios, collapse state, order, pointer/keyboard resize, and short-window constraints.
- [x] Add keyboard, touch, focus, and Escape radar navigation without changing chart semantics.
- [x] Separate Toast and save errors, clean timers, and keep the legend/control overlay fixed and non-overlapping.
- [x] Add component coverage for radar, Candidate comparison, legend, and workspace behavior.

## P2.6: evidence and stop boundary

- [x] Run typecheck, lint, unit, component, E2E, independent build, strict OpenSpec validation, and diff checks with Node 22.23.1.
- [x] Record local Console/Network readiness diagnostics and browser evidence in an external temporary directory.
- [ ] Complete manual P2 acceptance and obtain the exact user confirmation before archive, governance commit, push, PR, or P3.

## P2.7: manual-acceptance decision flow convergence

- [x] Separate executable Proposal operations from clarification and infeasible issues.
- [x] Move all Candidate review actions into the Assistant and make terminal Candidates non-blocking.
- [x] Resolve move, rotate, and remove targets by formal display code and freeze target-region cells in the request baseline.
- [x] Preserve Design-only instance allocation and failure-atomic Candidate acceptance.

## P2.8: compact Studio acceptance UI

- [x] Replace three competing right-rail ratios with compact Score, flexible Assistant, and collapsed Version history.
- [x] Add sticky Candidate aggregate actions, compact disclosure cards, and operation-specific shape Ghosts.
- [x] Remove duplicate score details and LayerPanel legend; keep one business-labelled vertical viewport legend.
- [x] Re-run Node 22 quality, browser, responsive, Console, Network, and screenshot evidence without completing manual acceptance.

## P2.9: directed controls and local intent routing

- [x] Narrow the shared lower-left Legend and display-control width to 80 px without changing analysis color semantics.
- [x] Use one accessible normalized horizontal Splitter pattern for both sidebars, with pointer capture, keyboard input, persistence, and resize constraints.
- [x] Limit right-module native dragging to the grip handle and restore native Assistant textarea selection.
- [x] Classify analysis, explicit operations, green optimization, and clarification before deterministic proposal generation; remove the generic first-unit move fallback.
- [x] Keep analysis explanations and clarification issues outside Candidate creation, and distinguish analysis from adjustment Insight actions.
- [x] Re-run the Node 22 quality, E2E, independent build, strict OpenSpec, diff, and status gates for this directed repair.

## P2.10: final Candidate mutation hardening

- [x] Release Candidate busy state and normalize repository failures without advancing layout, allocator, Candidate, history, or interaction mode.
- [x] Derive terminal Candidate status from pending operations and clear completion summaries after independent formal edits.
- [x] Keep display-code identity, frozen target cells, and keyboard/focus Ghost linkage covered by regression tests.

## P2.11: final Studio presentation hardening

- [x] Use automatic compact score sizing until the user explicitly creates a normalized score/Assistant split.
- [x] Keep explicit split preferences constrained across refresh and window-height changes without inventing a default percentage.
- [x] Format optional height and display-code metadata so the viewport never exposes `undefinedm`, an empty label, or an internal placement ID.
