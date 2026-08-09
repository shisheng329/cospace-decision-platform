# Proposal: Deterministic spatial decision assistant and candidate preview

## Why

The first P2 implementation demonstrated the local decision assistant and Candidate preview, but manual acceptance found persistence, spatial-targeting, visual-comparison, and workspace interaction risks. The next repair keeps the product local and deterministic while making the runtime and UI evidence reliable.

## What Changes

- Keep the Design allocator as the only formal instance-number authority. Add an independent draft allocator, read-only WorkingRevision number snapshots, recovery migration, and one coordinated Envelope commit for layout, candidate, revision, and allocator state.
- Validate DecisionContext, DecisionProposal, and persisted proposal snapshots with Zod. Harden canonical serialization and Web Crypto readiness/error diagnostics without adding an unneeded hash fallback.
- Add deterministic target-region aggregates and target-first candidate ranking, complete bounded candidate evaluation, stable display-code deletion, and clarification for unknown, ambiguous, locked, or unsupported targets.
- Reconcile project-scoped display codes with historical references and a DTwin-only explicit P-T migration. Keep the generic allocator unchanged for other Projects.
- Share stable business color domains between Viewport, Legend, current analysis, and projected Candidate comparison.
- Stabilize the right workspace rail, accessible radar navigation, Toast lifecycle, and the fixed lower-left overlay.
- Add regression, component, E2E, OpenSpec, Console, and Network evidence while leaving the final manual acceptance task open.

## Boundaries

- No OpenAI, remote provider, API route, network model call, API key, authentication, collaboration, P3, P4, archive, push, or pull request.
- The current local deterministic Provider remains the only Provider. It never mutates WorkingLayoutRevision, assigns formal instance numbers, changes registries or scoring rules, or bypasses LayoutTransaction.
- The Change updates only the unarchived P2 Change. The formal openspec/specs/ai-decision-assistant/spec.md is not created before human acceptance.
- The manual acceptance item remains unchecked; implementation stops after the two local commits and evidence.
