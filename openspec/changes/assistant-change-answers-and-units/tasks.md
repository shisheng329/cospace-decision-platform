# Tasks: Assistant change answers, unified metric units, and no silent planning dead ends

## Batch 1 — change answers and units

- [ ] 1A-1 Store: add `lastLayoutChange` state + `recordLayoutChange` setter; compute the record in `requestInsight` from the already-built before/after contexts (score deltas via `decisionScoreDeltas`, labels from the metric catalog, operation label from the transaction).
- [ ] 1A-2 Router: add `layoutChangeResponse(message, semanticContext, lastLayoutChange)` with quantity-change trigger patterns and metric-anchor matching; honest fallback when no record exists.
- [ ] 1A-3 Router: extend `candidateDecisionExplanation` (or add `candidateChangeResponse`) so "方案 X 的 <指标> 提高了多少" is answered from `activeCandidate` observations with display units.
- [ ] 1A-4 Session: thread `lastLayoutChange` through `DecisionAssistantSession.interpretAndMaybePlan` into `routeLocalConversationTurn`; store passes `get().lastLayoutChange` (both remote and local sessions).
- [ ] 1B-1 Shared display policy: `displayGoalObservation(goal)` in `metric-evaluation.ts` converts score-backed ratio indicators (visual-permeability) to 0–100 分; used by the panel observation mapping and `candidate-presentation.goalValue`; region scope labeled.
- [ ] 1B-2 Evidence preference: `visibleEvidenceFor` prefers the indicator score for visual-permeability so definition/current-value answers quote 分, never the raw ratio.
- [ ] 1B-3 Candidate card: `presentGoalSatisfaction` renders visual-permeability in 分 (raw ratios scaled ×100) while green-ratio keeps its current percent rendering.
- [ ] 1B-4 Tests: router change-question tests (with/without record, with/without metric anchor, fallback), display-policy unit tests, panel observation mapping test.

## Batch 2 — no silent dead ends and claimType robustness

- [ ] 2A-1 Session: when `!executableRequested` and the preparation is not actionable, return a local deterministic answer stating the feasibility reasons and the next step instead of the provider acknowledgement; keep the CTA when actionable.
- [ ] 2A-2 Policy: `plannerOutcomeConversationSummary` always returns a concrete summary for zero-operation proposals (fall back to "当前目标尚未形成可执行方案" + reasons or the no-safe-operation note), so the provider message is never shown alone after a planning run.
- [ ] 2A-3 Prompt: instruct that explicit imperative requests ("帮我优化/推荐方案/给出方案") set `executableRequested=true`; hypothetical/evaluative phrasings remain false.
- [ ] 2B-1 Schema: normalize a fixed table of `claimType` synonyms to the enum before validation (support→supports, positive/improve→strength, negative/weak→weakness, constrains→constraint, selected→selection); unknown values still fail.
- [ ] 2B-2 Prompt: list the allowed `claimType` enum values explicitly.
- [ ] 2B-3 Tests: claimType normalization unit tests; session dead-end tests (not actionable → local answer; zero-op proposal → summary present).

## Gate

- [x] Panel preview hygiene: sending a new assistant message while a partially-consumed candidate exists closes the canvas preview overlay (`exitCandidatePreview`) while keeping the candidate data for option questions.
- [ ] `tsc --noEmit`, targeted vitest files, then full `vitest run`, `eslint .`, `next-runtime-guard.mjs build` — all green; record results per batch.
