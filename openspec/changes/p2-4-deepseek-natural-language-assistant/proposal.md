# Proposal: Add a bounded natural-language decision interpreter

## Why

The P2 Assistant safely produces deterministic Candidates, but its local keyword classifier cannot reliably understand ordinary, contextual language. Broad or conversational requests either require command-like wording or fall back to clarification, so users must learn the parser instead of describing design concerns naturally.

## What Changes

- Add a replaceable server-only model-provider boundary, with DeepSeek V4 Flash as the current preset, that converts natural language into a strict, high-level semantic turn or a non-executable answer/clarification.
- Keep coordinates, layout operations, candidate validation, numbering, persistence, and Undo/Redo entirely inside CoSpace's deterministic engines.
- Send only a compact semantic summary, capability catalog, and system-owned evidence catalog to the remote interpreter; keep internal IDs, fingerprints, full layouts, grids, repositories, and history local.
- Split the existing local Provider into a language-interpreter boundary and a deterministic planner while retaining the current local parser as an explicit user-selected basic mode.
- Add bounded conversation context, destructive-intent provenance, stale-context guards, local dynamic examples, capability answers, and an explicit remote-AI data notice.
- Add route, engine, component, and E2E coverage without making real DeepSeek calls in automated tests.
- Add a general `MetricCatalog`, explicit metric anchors, goal grounding, feasibility analysis, operation sensitivity, bounded planning strategies, and mutually exclusive `CandidateOption` results so requested metrics drive the real calculation and presentation.
- Replace the split response/input UI with one bounded Conversation Timeline and sticky composer while preserving Candidate and layout repositories as the only formal state authorities.
- Classify every Assistant runtime failure by one authoritative stage/code/recovery contract, and preserve every explicit user goal through grounding, planning coverage, Candidate comparison, refresh, and compact presentation.
- Close the audited stability gaps with a shared local answer/clarification/intent interpreter, operation-scoped runtime-failure registry, precise request/response stages, deterministic set-only fingerprint canonicalization, and a Node 22 shared-`.next` launcher guard.

## User-visible result

Users can ask questions, describe imprecise non-destructive goals, request executable adjustments, and continue a short clarification conversation. A validated executable intent still becomes a Candidate that requires explicit acceptance; questions and hypothetical requests never modify the formal layout.

The first regression is public-open-space ratio being incorrectly presented and ranked as greenery. It is treated as evidence of a general grounding defect, not as a metric-specific exception.

## Boundaries

- Do not allow the model to emit coordinates, placement IDs, `LayoutOperation`, Candidate statuses, formal instance numbers, or repository mutations.
- Do not introduce Tool Calls, an agent loop, browser-direct model traffic, a hidden local fallback, or a SHA-256 fallback.
- Do not send complete project/layout data, full analysis grids, user storage envelopes, API keys, prompts, raw model responses, or user text to logs.
- Current same-origin, size, concurrency, and memory/IP limits are best-effort demonstration safeguards, not production identity, authorization, or quota controls.
- Do not modify the archived P2 Change or the three unrelated active Changes.
- Do not archive this Change, push it, create a PR, or begin P3/P4 without explicit P2.4 manual-acceptance approval.

## Acceptance

- DeepSeek responses are repaired at most once within one 25-second request budget and accepted only after strict schema and semantic validation.
- Obvious safe non-destructive interpretations use explicit assumptions instead of unnecessary clarification.
- The same normalized `DecisionIntent` and `DecisionContext` always produce the same deterministic Proposal.
- Browser code never contacts DeepSeek directly, automated tests make no live model calls, and no secret or request body appears in client bundles or logs.
- A real-key browser check remains a separate manual gate after code, mock tests, OpenSpec, and Node 22 verification complete.
