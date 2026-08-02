# Proposal: Deterministic spatial decision assistant and candidate preview

## Why

Studio users need two connected forms of decision support: an explicit request for a structured layout suggestion and concise feedback after a committed layout operation. The current candidate flow is fixed-demo behavior and does not preserve enough context to remain trustworthy after revisions.

## What Changes

- Add a vendor-neutral local `DecisionProvider` driven by a real normalized `DecisionContext`.
- Add asynchronous, deterministic context fingerprints and bounded cancellable local search.
- Add `DecisionInsight` feedback after committed layout transactions without changing the layout automatically.
- Persist submitted proposal snapshots and make Candidate operation status, revision baselines, and revalidation explicit.
- Accept Candidate operations through the existing transaction/history/revision pipeline, including dynamic current-versus-projected analysis.
- Preserve analysis state across DesignVersion and WorkingLayoutRevision migrations before the assistant reads it.

## Boundaries

- No OpenAI, remote provider, API route, network call, API key, authentication, Supabase, P3 collaboration, or P4 3D viewpoint.
- No provider, prompt, schema, JSON, engine, phase, or mock terminology in normal user UI.
- Existing P0/P1 editing, analysis, version, deletion, migration, Gallery, and Three.js behavior remains compatible.
- The Change contains only a Spec Delta; the formal `openspec/specs/ai-decision-assistant/spec.md` is created only when this Change is archived after human acceptance.
