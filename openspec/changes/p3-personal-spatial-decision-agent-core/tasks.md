# Tasks

## T0: Baseline and environment gates

- [ ] Gate 0：冻结 annotated tag `v0.2.1-pre-agent-stable` @ `67c641d`（已本地创建并校验指向 67c641d；**push 待用户在本机执行**——DeepSeek Harness 环境无法连接 github.com:443）。
- [ ] Gate 0B：确认开发 Git 环境为 Windows native `git.exe`（git-lfs 3.6.0，`git.exe status -sb` 干净）；P3 期间所有 git 读写仅经 `git.exe`，显式路径 add，禁止 `-c filter.lfs.process=` 绕过与批量 normalize。
- [ ] 本 Change 分支 `codex/feat-p3-personal-spatial-decision-agent-core` 从 `v0.2.1-pre-agent-stable` 创建（已完成）。

## T1: Freeze Agent Core contracts（纯类型，零行为）

- [ ] 新增 `domain/agent-core.ts`：AgentSession、AgentTurn、AgentOperation、AgentTransitionProposal、AgentGoal、AgentConstraint、AgentGoalSetVersion、WorkingMemoryItem、AgentToolPort 签名与输入/输出 schema（Zod）。
- [ ] 复用现有 canonicalSerialize/sha256 约定定义 `semanticKey`；`agentGoalId` 为 GoalManager 分配标识，不依赖内容寻址。
- [ ] 新增 `CandidateLayout.generatedAgainstGoalSetVersionId?: string`（值只能是 `AgentGoalSetVersion.versionId`），并在 `candidateSchema` 显式声明 `generatedAgainstGoalSetVersionId: z.string().optional()`，不依赖 `.passthrough()`。
- [ ] Repository round-trip 测试：旧 Candidate 缺字段 → 加载为 `undefined`；新 Candidate 带字段 → save → reload 字段保留。provenance 解析（`undefined` → `unknown`）留待 Agent Core resolver 测试，不在 T1 提前实现。
- [ ] 验证：`npm run typecheck` 通过；不改任何现有行为路径。

## T2: AgentSession + AgentTurnRouter（纯 TS）

- [ ] `engines/decision-engine/agent-core/agent-session.ts`：session 生命周期（scope = actorId+projectId+designId；切换即 close；refresh 语义）。
- [ ] `engines/decision-engine/agent-core/agent-turn-router.ts`：本地 fast path（capability/definition/change/cancel 措辞）→ interpreter 边界（契约不变）→ 本地确定性推导 `AgentTransitionProposal`（new/refine/continue/cancel）→ 输出到 GoalManager 校验。
- [ ] Provider 不新增任何字段；transition 权威完全在本地（锁定决策 D1）。
- [ ] 单元测试：fast path 路由、transition 推导矩阵（含 Scenario A/F/G 话语）、stale identity guard 复用。

## T3: Session-only WorkingMemoryStore

- [ ] `agent-core/working-memory-store.ts`：六类 item 的 add/consume/invalidate；逐 kind 失效规则实现（§7.2 表）。
- [ ] pending_clarification consume 协议（D4）：resolved→cleared；未回答保持 active；新意图取代→superseded。单元测试覆盖 Scenario J 变体。
- [ ] revision/fingerprint 变化 → 相关 item stale/revalidate（Scenario D 测试：手动修改 layout 后旧 memory 失效）。
- [ ] 隐私边界测试：item 序列化不含密钥/Prompt/模型原文/完整 Context/Candidate snapshot。

## T4: GoalManager（versioned GoalSet + deterministic transitions）

- [ ] `agent-core/goal-manager.ts`：AgentGoal 创建与身份规则（D2）、constraint 管理、transition 五态实现、CAS（goalSetVersion + workingRevisionId + contextFingerprint）。
- [ ] refine 语义匹配：semanticKey 匹配既有 goal；语义替换走 supersede（Scenario F/G 测试）。
- [ ] continue 规则：baseline revision 变化时强制 system_revalidate 先于 continue。
- [ ] cancel：单 Goal 与整 GoalSet；NLP 歧义 → clarification（本地路由）。
- [ ] 普通 answer/analysis 不清 GoalSet（Scenario A 回归测试）。
- [ ] grounding 投影：每个 GoalSetVersion 提交时调用现有 `groundDecisionIntent` 生成 `groundedGoalSet`，不改 Grounder。

## T5: AgentToolRegistry + AgentOperationCoordinator

- [ ] `agent-core/agent-tools.ts`：§8 11 个 named typed ports，输入/输出 schema，只包装现有引擎（不复制算法）。
- [ ] `agent-core/agent-operation-coordinator.ts`：每 Turn 单条确定性管线（本地 Router 选择工具路径）；无自主 loop；operation 结果摘要入 WorkingMemory 与 AgentTurn。
- [ ] 单元测试：每个 port 的 schema 校验、错误映射复用 `runtime-error.ts`（不另建 Registry）。
- [ ] 移除 `agent-turn-router.ts` 中 `specificCancelPattern` 硬编码的 `绿化` metric 概念；lifecycle phrase 保持通用，metric-specific cancel 经当前 Project metric/GoalSet 语义解析（窄改 `agent-turn-router.ts` + `tests/agent-turn-router.test.ts`）。

## T6: AgentActionPolicy + AgentEventLog

- [ ] `agent-core/agent-action-policy.ts`：actor 来源 `LocalStorageDesignActorRepository`；权限来自 platform policy；destructive remove 复用 session-only 确认；Active Candidate 冲突复用 `CandidatePlanningGate`。
- [ ] `agent-core/agent-event-log.ts`：安全事件投影（session/transition/tool/domain_outcome/candidate_provenance/runtime_failure）；不记录敏感字段。
- [ ] 测试：事件字段白名单、gate 复用不破坏 Candidate 状态机。

## T7: UI projection（minimal）

- [ ] Studio 决策助手面板：timeline 增加 goal transition 条目 + 一行当前目标摘要（D8）。
- [ ] 「清空对话」只清 conversation projection，保留 GoalSet；新增「结束当前目标」显式 cancel 入口，文案区分（D7）。
- [ ] 旧目标 Candidate 显示"基于旧目标生成"标记（D3 的 UI 侧）。
- [ ] 组件测试：清理语义、目标摘要渲染、旧目标标记。

## T8: AgentRepositoryPort（in-memory adapter）

- [ ] `repositories/agent/agent-repository.ts`：port 定义 + session-only in-memory adapter；只存引用（revisionId/fingerprint/candidateId/versionId）。
- [ ] 不修改 `LocalStorageDesignRepository` 任何写路径；测试验证边界。

## T9: Acceptance scenarios + P2.4 regression

- [ ] Scenario A–K 验收测试（H/I/J/K 为本 Change 新增场景）。
- [ ] P2.4 全量 unit/component/route/E2E 回归绿。
- [ ] `npm run typecheck`、`npm run lint`、`npm test`、`npm run fallow:audit`、`npm run quality` 通过；Node 22.23.1 下 `npm run build` 硬超时单独验证。
- [ ] 不 push / 不 archive / 不 merge；待人工验收后进入下一阶段。

## Out of Scope (this Change)

持久化长期记忆、用户画像、跨设备 session、多人协作、shared memory/goals、presence、comments、voting、approval、multi-agent negotiation、自主 reflection loop、无限 tool loop、任意项目上传、远端协作仓库、Project-Agnostic Manifest/Registry/Ontology。
