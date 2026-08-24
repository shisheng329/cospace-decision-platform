# Proposal: Assistant change answers, unified metric units, and no silent planning dead ends

## Why

Formative testing (P1→P2 assistant) exposed three answer-quality failures that leave users confused:

1. Before/after questions ("视觉通透性比移动前提高了多少分？") are never recognized locally. They fall through to the model, which cannot know the pre-adjustment snapshot and answers evasively ("移动后建议重新分析该指标以确认具体提升分值"). The platform already computes a full before/after analysis for every committed layout transaction (the insight flow) but discards the numbers instead of retaining them for questions.
2. Visual-permeability change values are presented on a different scale and unit than the scoring dashboard: candidate cards show the raw 0–1 ratio rendered as a percentage (e.g. 51.8% → 55.0%), while the scoring table shows the official 0–100 indicator score (e.g. 25.6 分). The model additionally cites indicator scores, dimension scores, and raw ratios interchangeably, producing contradictory numbers in one conversation.
3. Optimize requests can dead-end silently: when the provider marks `executableRequested=false` and the pre-planning feasibility check is not actionable, the panel renders only the model's optimistic acknowledgement ("我将优化……") with no options, no CTA, and no explanation. The zero-option planner outcome can likewise leave no message when no infeasible issue was recorded.

Secondary robustness finding from dev-server logs: the provider frequently emits an invalid `claims[].claimType` enum, which is recovered by a repair round-trip but adds latency and a second model call.

## What Changes

- Retain a compact last-layout-change record (metric before/after/delta + overall score + operation label) in the decision-assistant store whenever an insight completes for a committed transaction (manual moves, candidate accepts, undo/redo).
- Add a local deterministic change-question route that recognizes quantity-change phrasings with optional metric anchors, answers with exact before/after values when a record exists, and answers honestly when no snapshot exists.
- Extend the candidate-question route so "方案 X 的视觉通透性提高了多少" is answered from the candidate's own goal-satisfaction data.
- Present goal-satisfaction change values for score-backed ratio indicators (visual-permeability) on the official 0–100 分 scale, including the assistant evidence preference (`visibleEvidenceFor` prefers the indicator score over the raw ratio for visual-permeability). Analysis-layer heatmaps keep their raw units.
- Make optimize dead ends non-silent: when the continuation pre-check is not actionable, return a local deterministic answer that states the concrete reason and the next step instead of the model's acknowledgement; when the planner returns zero operations, always emit a planner-outcome summary.
- Normalize well-known `claimType` synonyms to the schema enum and state the allowed enum values in the interpreter prompt to reduce repair round-trips.

## Boundaries

- No change to scoring formulas, analysis-layer units, study-event payloads (`assistant.plan_outcome`), or persisted research data. All presentation changes are display-layer only.
- No layout operations or coordinates are produced by the model; all planning remains in the deterministic engine.
- The retained change record lives in memory only; after a reload the assistant answers honestly that no snapshot exists.
- No new dependencies; no repository or persistence changes.

## User-visible result

- "视觉通透性比移动前提高了多少分？" → e.g. "上次「移动 A3」调整后：视觉通透性 25.6 分 → 26.3 分（+0.7 分），综合评分 68.2 → 68.5（+0.3 分）。" Without a snapshot: an honest current-value answer plus the promise that future adjustments are recorded.
- Candidate cards and assistant answers for visual-permeability use 分, matching the scoring dashboard.
- Optimize requests always end with either options, an actionable CTA, or a concrete explanation — never a bare acknowledgement.
