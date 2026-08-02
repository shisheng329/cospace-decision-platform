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
- [ ] Add component and E2E coverage for operation feedback and cancellation.

## P2.2: Candidate review

- [x] Add operationStatuses, fingerprints, lastAppliedRevisionId, and DecisionProposalSnapshot persistence.
- [x] Normalize legacy operation states in the Repository compatibility layer.
- [x] Add Ghost preview, explicit per-item actions, all-available acceptance, reject, and abandon actions.
- [x] Allocate formal add numbers only during successful acceptance transactions.
- [x] Revalidate remaining operations and distinguish self-acceptance from external staleness.

## P2.3: dynamic comparison and release checks

- [ ] Recompute current-versus-projected analysis after each accepted operation.
- [ ] Restore submitted requirement and Candidate explanation after refresh.
- [ ] Run P0/P1 regression and the complete P2 quality matrix.
- [ ] Capture manual acceptance evidence and stop before OpenSpec archive, push, PR, or P3.
