# CoSpace AI Coding Rules

These rules apply to this repository. Follow them before making code changes.

## Read First

- Consult the documents that govern the change:
  - Architecture and ownership: `PROJECT_CONTEXT.md`.
  - Current scope and priorities: `TODO.md`.
  - Setup and commands: `README.md`.
  - Historical decisions and regressions: `开发记录.md`.
- Check `git status -sb` before editing. Do not revert or overwrite user changes.
- Use npm for this project. Keep `dev:cospace` in `package.json`.

## Project Boundaries

- Keep the current layers clear:
  - `domain/` owns shared TypeScript types.
  - `repositories/` owns data access.
  - `engines/` owns geometry, scoring, simulation, and formula logic.
  - `features/` owns page-level UI modules.
  - `app/` owns Next.js routes and route wiring.
- Do not hard-code scoring, simulation, or geometry algorithms inside React components.
- Keep `Project` as the core platform abstraction.
- DTwin Student Community is the first mock template, not the only supported scenario.
- Mock data and mock results must stay visibly marked as mock.

## Forbidden Shortcuts

- Do not add temporary root files, scratch scripts, copied prototypes, or local logs to Git.
- Do not add dependencies unless the task requires them and `package.json` proves they are not already available.
- Do not create duplicate components when an existing local component or pattern can be reused.
- Do not use broad abstractions for one-off UI needs.
- Do not use unsafe casts, TypeScript ignore comments, empty `catch`, commented-out code, or disabled lint rules to make checks pass.
- Do not delete routes, mock data, model data, project docs, Studio controls, or 2D/3D view modes to silence a tool.
- Do not move reference drafts back into the formal type-check/build surface.

## Agent Coordination

- 未经用户明确允许，禁止开启 subagent、委派子任务或并行代理工作。

## Change Discipline

- 对新增功能、明显行为变化或跨层重构，先在 openspec/changes/<change-id>/ 创建 proposal、spec、design 和 tasks；确认任务范围后再实现，完成验证后 archive。
- openspec/specs/ 是当前平台基线规格。变更不得突破其中的 Project、分层、数据真实性和 Studio 交互约束；需求尚未确认时，先用 /opsx:explore 记录选项，不直接写代码。
- Audit first, then configure, then make the smallest code fix needed.
- Prefer local edits in the owning module over cross-project rewrites.
- Preserve existing URLs, mock data shape, repository/engine/UI boundaries, and user-facing workflows unless explicitly asked.
- If a tool reports dead code or unused exports, treat it as review evidence first. Remove only clearly temporary junk in the same task.
- When a finding touches product behavior, mock data, routes, Studio toolbar, canvas modes, or saved designs, report it for user confirmation before deleting.

## Checks

- Select checks for the risks introduced by the change. Reuse passing results when their inputs are unchanged.
  - Documentation only: check the diff and any affected links.
  - Local UI or logic: check the affected behavior and run relevant tests.
  - Types or dependencies: run `npm run typecheck` or `npm run fallow:audit` as applicable.
  - Cross-layer, build-sensitive, or release changes: run `npm run quality` and a separate `npm run build` with a hard timeout.
- Also run checks required by the active OpenSpec change.
- `npm run build` must not run while `npm run dev` or `npm run dev:cospace` is also writing `.next`.
- If build appears stuck at `Creating an optimized production build ...`, stop it quickly and inspect SWC/native-load errors instead of waiting indefinitely.
- Use Node `22.23.1` for verification. The portable Node path used in this workspace is `C:\tmp\codex-node-22\node-v22.23.1-win-x64`.
