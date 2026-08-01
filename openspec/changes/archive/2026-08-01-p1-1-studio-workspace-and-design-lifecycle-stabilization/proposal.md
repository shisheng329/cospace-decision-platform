# Proposal: Stabilize the Studio workspace and local design lifecycle

## Why

P1.1 manual acceptance found that workspace reset still replaces design content, canvas labels are not stable or readable, product UI exposes internal implementation wording, and the local gallery cannot safely delete a complete Design. These are current P1 product defects and must be corrected without introducing P2–P4 capabilities.

## What Changes

- Separate project-scoped SpaceUnit type codes from Design-scoped instance numbering.
- Upgrade the v1 local Design envelope without losing or rewriting legacy data on failed writes.
- Make workspace reset affect only UI preferences and fit state.
- Reorganize the Studio toolbar and move auxiliary display controls inside the canvas.
- Replace canvas names with stable placement codes while retaining accessible full details.
- Add capability-checked, recoverable deletion of complete local Designs.
- Remove internal provenance, version, and development wording from normal product routes.

## Boundaries

- No P2 AI/OpenAI, P3 authentication/collaboration/Supabase, or P4 camera/raycasting work.
- No dependency or framework upgrades.
- No deletion of individual DesignVersions and no trash/restore product in this change.
- No push, pull request, main merge, or rewrite of existing P1 commits.
