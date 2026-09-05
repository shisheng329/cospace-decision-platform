# Proposal: Personal Spatial Decision Agent Core

## Why

P2.4 交付的是一个 Conversation-driven Assistant：每个 Turn 独立完成"解释 → grounding → 规划 → Candidate"链路，具备严格的语言边界、确定性 Planner、Candidate 安全门和运行时稳定性。但目标状态不跨 Turn 存在——`retainedIntent`、`PlanningContinuation` 只是单 Turn 延续原型，刷新即失；用户在多轮交互中说出的目标、约束、区域修正和规划结论没有身份、没有版本、没有失效规则。

P3 第一阶段的目标是把系统从 Conversation-driven Assistant 升级为 **Goal-driven Decision Agent**：一个用户在一个项目的一次持续会话中，其空间决策目标能够被稳定保持、增量修订、明确取消和基于事实重新验证。

验收核心不是"更多轮聊天、更多历史上下文、更多模型调用"，而是：

> **用户目标在多轮交互、方案变化和 Candidate replacement 中保持一致、可解释、可验证。**

## What Changes

- 新增 Agent Core 领域契约：`AgentSession`、`AgentTurn`、`AgentOperation`、`AgentTransitionProposal`、`AgentGoal`、`AgentConstraint`、`AgentGoalSetVersion`、`WorkingMemoryItem`、typed `AgentTool` ports，全部为纯 TypeScript 领域层，不放入 React Store。
- 新增 `AgentTurnRouter`：本地 fast path 与 transition 判定（`new / refine / continue / cancel / system_revalidate`）唯一入口。
- 新增 `GoalManager`：GoalSet 版本化与确定性 transition 验证；AgentGoal 身份稳定规则（见 design.md）。
- 新增 session-only `WorkingMemoryStore`：六类 memory item，provenance + observedRevision/Fingerprint + 逐 kind 失效规则 + clarification consume 协议。
- 新增 `AgentOperationCoordinator`：每 Turn 单条确定性工具管线（禁止自主 tool loop），工具只包装现有引擎。
- 新增 `AgentActionPolicy` 与 `AgentEventLog`：权限来自 platform policy；安全字段事件投影。
- 新增 `AgentRepositoryPort`：session-only in-memory adapter 边界，只保存业务对象引用。
- `CandidateLayout` 增加可选 provenance 字段 `generatedAgainstGoalSetVersionId`（唯一引用 `AgentGoalSetVersion.versionId`），并在 `candidateSchema` 显式声明该可选字段以保证 Repository write/read round-trip 持久化（向后兼容，不用 `.passthrough()`）。

## Historical Baseline

- **Initial architecture audit**：`fd996a1` / `docs/AGENT_CORE_BASELINE.md`（审计日期 2026-08-22）。该文件是历史审计文档，本 Change **不修改**它。
- **Actual P3 implementation baseline**：`v0.2.1-pre-agent-stable` @ `67c641d`（P2.4 硬化完成后冻结的 annotated tag）。
- 本 Change 分支从 `v0.2.1-pre-agent-stable` 创建，不从 `v0.2.0-p2.4-stable` 或落后的 `main` 创建。

## Boundaries

- **语言边界保持不变**：`AssistantDecisionResponse` 保持 `answer | clarification | intent`，本 Change 不修改其顶层 union，不修改 Provider schema，不增加 schema repair 复杂度。Agent lifecycle 是独立领域契约（见 design.md D1）。
- AgentGoal 拥有独立、稳定的 `agentGoalId`，**不复用**现有 `GroundedDecisionGoal.goalId`（内容寻址 hash）作为身份；`priority / status / coverage / feasibility` 变化不改变 AgentGoal 身份。
- Goal refinement 一经 GoalManager 确认即形成新 `GoalSetVersion`，**不与 Candidate replacement 事务性回滚**；取消新 Candidate 不回滚已确认的目标 refinement；旧 Candidate 必须可识别其基于旧 GoalSetVersion 生成。
- `pending_clarification` 不因"下一个 user turn"自动清除，必须经 consume/resolve 协议。
- LLM / Model Provider 只负责语言理解、结构化语义解释、提出 transition hint/proposal 和解释性文本。它不得：直接创建 LayoutOperation、返回 row/col、直接修改 GoalSet、直接写 WorkingMemory、直接接受 Candidate、直接写 Repository、决定权限、绕过 Candidate 用户确认。
- Candidate 接受产生正式 revision 后触发 `system_revalidate`，不直接把 Goal 标记为 satisfied。
- 本阶段只做 session-scoped memory 与 GoalSet；不实现持久化长期记忆、跨设备 session、多人协作、shared memory/goals、approval、voting、自主 tool loop。
- 不修改 geometry / scoring / simulation / analysis 引擎与 Repository 权威；P2.4 的 Candidate gate、CAS、Undo/Redo、allocator 不变量保持。

## Acceptance

- Scenario A：新目标 → 追加约束 refine → 对象保护 refine → 普通问答不清 GoalSet → continue 不重新解释已确认目标。
- Scenario B：已有 Candidate A 时 refine 形成新 GoalSetVersion，经 replacement gate 生成 Candidate B，不静默覆盖。
- Scenario C：planner 曾 infeasible，追问"为什么没有方案"使用 planning_outcome memory 回答，不创建新 Goal。
- Scenario D：用户手动修改正式 layout → 旧 memory 进入 stale/revalidate，Repository 事实覆盖 memory，触发 system_revalidate。
- Scenario E：切换 Project/Design → 当前 AgentSession scope 结束，旧项目 Goal 不应用。
- Scenario F："不是西侧，是南侧" → refine 既有 region goal（supersede），不产生 west + south 两个并存冲突目标。
- Scenario G："绿化先不用管了，开放度优先" → 同一 AgentGoal 身份下更新 priority/status，不新建 Goal。
- Scenario H（新增）：GoalSet v3 + Candidate A；refine → v4 → Candidate B；用户取消 B → v4 保留，A 标记"基于 v3 生成"，不得伪装为符合最新目标。
- Scenario I（新增）：接受 Candidate 产生正式 revision → 自动 system_revalidate → 由权威指标/coverage 决定 derived status（active/satisfied/infeasible）。
- Scenario J（新增）：pending clarification 后用户转向其他问题 → clarification 保持 active；用户最终回答 → resolved/cleared。
- Scenario K（新增）：同一 GoalSetVersion 在相同 Context + validated intent 下产生相同 deterministic Proposal（与 P2.4 不变量一致）。
- P2.4 全量回归（unit/component/route/E2E）持续通过。
