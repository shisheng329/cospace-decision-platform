# Design: Personal Spatial Decision Agent Core（P3.1）

## 0. Baseline Provenance

- 历史架构审计：`fd996a1` / `docs/AGENT_CORE_BASELINE.md`（2026-08-22）。**保持不动**，它是"当时审计了什么"的历史记录。
- P3 实际实现基线：`v0.2.1-pre-agent-stable` @ `67c641d`（P2.4 硬化完成后的 annotated tag，含 assistant answers/units、grounding、Candidate review 恢复等 10 个提交）。
- 本设计只描述 agent-core 新增层；P2.4 权威模块（Planner、Grounder、Candidate gate、Repository、Scoring/Analysis）不被重写。

## 1. 目标：从 Conversation-driven 到 Goal-driven

P2.4：每个 Turn 重新解释目标，目标无跨 Turn 身份。P3.1：目标成为有身份、有版本、有失效规则的领域对象。

```
User Turn
  → AgentSession（actorId + projectId + designId + sessionId scope）
  → AgentTurnRouter
      ├─ local fast path（capability/definition/change answers/cancel 措辞）
      ├─ WorkingMemory consume/resolve（clarification、referent 重绑定）
      └─ Language Interpreter（answer | clarification | intent，契约不变）
  → AgentTransitionProposal（new | refine | continue | cancel | system_revalidate）
  → GoalManager deterministic validation
      → GoalSetVersion（CAS：goalSetVersion + workingRevisionId + contextFingerprint）
  → AgentOperationCoordinator
      → typed AgentTool ports（单步管线，禁 loop）
      → 现有 deterministic engines（grounder / feasibility / planner / candidate-validation）
  → DomainOutcome → response-composer → presentation
```

## 2. 锁定决策 D1：语言边界与 Agent 生命周期的分层

- `AssistantDecisionResponse = answer | clarification | intent` **不变**。本 Change 不修改 `domain/decision-assistant.ts` 的响应 union、不修改 `assistant-schema.ts`、不修改 Provider prompt 契约。
- `AgentTransitionProposal = { transition: "new"|"refine"|"continue"|"cancel", ... }` 属于 **agent-core 领域**（新文件 `domain/agent-core.ts`），由 `AgentTurnRouter` 从以下输入**本地确定性**推导：当前 GoalSet、用户原始话语、当前 Project Context、WorkingMemory、Candidate 状态、`intent` 负载。
- Provider 可以提供非权威辅助判断字段（如 `DecisionIntent.turnRelationHint?: "new"|"refine"|"continue"|"cancel"`），但 P3.1 **默认不实现该字段**；仅当实现阶段证明现有契约无法表达需求时，才在单独 Change 中评估。Provider 提出的任何 transition 都只是 proposal/hint，最终由 GoalManager 验证。
- 目的：避免把 Agent lifecycle 反向耦合进 P2.4 Provider contract，避免再次增加 schema repair 复杂度。

## 3. AgentSession / AgentTurn / AgentOperation

```ts
type AgentSession = {
  sessionId: string;
  actorId: string;            // 取 LocalStorageDesignActorRepository.getCurrentActor()
  projectId: string;
  designId?: string;
  status: "active" | "closed";
  closedReason?: "scope_change" | "explicit" | "refresh";
  lastTurnId?: string;
  createdAt: string;
  closedAt?: string;
};

type AgentTurn = {
  turnId: string;
  sessionId: string;
  userMessage: string;        // 截断存储，不存模型原文
  observedRevisionId: string;
  observedFingerprint: string;
  transition?: AgentTransitionProposal;   // 经 GoalManager 验证后的最终 transition
  goalSetVersionBefore?: string;
  goalSetVersionAfter?: string;
  operations: AgentOperation[];
  outcome: "answer" | "clarification" | "proposal" | "candidate" | "failure";
};

type AgentOperation = {
  operationId: string;
  turnId: string;
  toolName: string;           // 仅 typed port 名
  toolInputDigest: string;    // 输入摘要，不存完整 DecisionContext
  outcome: "domain_outcome" | "runtime_failure";
  runtimeFailureKey?: string; // 复用 runtime-error.ts（不另建 Registry）
  startedAt: string;
  finishedAt: string;
};
```

- Session scope 规则（Scenario E）：key = `actorId + projectId + designId`；切换任一维度即 close 旧 session，新 session 不加载旧 GoalSet/memory。
- 存放位置：`engines/decision-engine/agent-core/`（纯 TS）。zustand 只做 UI projection，不承担 Agent 状态机。

## 4. 锁定决策 D2：AgentGoal 身份

```ts
type AgentGoal = {
  agentGoalId: string;        // GoalManager 创建，跨 refinement 稳定
  semanticKey: string;        // canonicalSerialize({ metricId, direction, scope, regionId }) —— 语义比较/dedupe 用，不是身份
  sourceMeaning: string;      // 用户原话摘录（截断）
  priority: "primary" | "secondary";
  status: "active" | "satisfied" | "infeasible" | "suspended" | "cancelled" | "superseded";
  parentAgentGoalId?: string;
  dependsOnAgentGoalIds: string[];
  provenance: { createdInTurnId: string; createdInVersion: string };
  supersedes?: { previousAgentGoalId: string; reason: string; sourceTurnId: string };
  groundedGoal?: GroundedDecisionGoal;     // 每个 GoalSetVersion baseline 下的投影
  coverage?: DecisionPlanningCoverage;
};
```

规则：

1. `agentGoalId` 由 GoalManager 分配（单调序号 + session 命名空间），**不因 priority / status / coverage / feasibility 变化而改变**（Scenario G 只改 priority+status，身份不变）。
2. `semanticKey` 只含 `{metricId, direction, scope, regionId}`——语义身份要素。用于：同义 refine 匹配（"西侧有点挤"与后续"西侧优化"命中同一语义键）、冲突检测、dedupe。
3. 目标语义被替换（西侧→南侧，Scenario F）→ 新建 AgentGoal B，`supersedes` 指向 A 并记录原因；A 置 `status: "superseded"`。不产生并存冲突目标。
4. **不复用 `GroundedDecisionGoal.goalId`**（现有 `sha256(semanticKey)` 内容寻址，会把 priority 变化误判为新身份）。`AgentGoal --ground--> GroundedDecisionGoal` 是两层投影：每次 GoalSetVersion 提交时按当前 Context 重新 grounding，grounded 层随 baseline 变化，agent 层身份稳定。

## 5. GoalSet 版本与 transition

```ts
type AgentConstraint = {
  constraintId: string;
  kind: "protected_object" | "forbidden_operation" | "score_bound" | "explicit";
  sourceMeaning: string;
  status: "active" | "superseded" | "cancelled";
  provenance: { createdInTurnId: string };
};

type AgentGoalSetVersion = {
  versionId: string;           // 稳定不可变身份；所有 Candidate provenance 唯一引用此 ID
  goalSetId: string;
  version: number;
  previousVersionId?: string;
  transition: "new" | "refine" | "continue" | "cancel" | "system_revalidate";
  goals: AgentGoal[];
  constraints: AgentConstraint[];
  sourceTurnId: string;
  baselineRevisionId: string;
  baselineFingerprint: string;
  groundedGoalSet?: GroundedGoalSet;   // 由 GoalManager 调用 groundDecisionIntent 产出
  createdAt: string;
};
```

Transition 语义：

- `versionId` 是 `AgentGoalSetVersion` 的唯一稳定身份；Candidate provenance 与事件日志唯一引用此 ID，调用方不得从 `goalSetId + version` 重建身份。
- `new`：创建新 GoalSet。存在 Active Candidate 时复用现有 `CandidatePlanningGate` replacement 流程，不静默覆盖。
- `refine`：只修改用户明确修订的部分；语义未变的 goal 保留 `agentGoalId`；语义替换走 supersede。
- `continue`：继续当前 GoalSet，不重新解释已确认目标。**若 baseline revision 已变，必须先 `system_revalidate`，continue 不能带旧 baseline 执行**。
- `cancel`：只来自明确用户生命周期命令（本地路由判定措辞；NLP 歧义时 clarification，不猜）。支持取消单个 Goal 与取消整个 GoalSet。
- `system_revalidate`：正式 layout/revision 变化后重新 Grounding/Coverage/Feasibility；**不改变用户原始 priority**；derived status（active/satisfied/infeasible）由权威指标与 coverage 决定（D6）。
- 普通 answer/analysis/失败 **永不**清空当前 GoalSet。
- 每次 transition 提交携带 `goalSetVersion + workingRevisionId + contextFingerprint` CAS；不匹配则 transition 失败并回到权威 Context。

## 6. 锁定决策 D3：GoalSet 与 Candidate provenance

- `CandidateLayout` 新增可选字段 `generatedAgainstGoalSetVersionId?: string`，其值**只能是** `AgentGoalSetVersion.versionId`。调用方不得从 `goalSetId + version` 重建 provenance 身份。
- `candidateSchema`（Zod）是 plain `z.object({...})`（无 `.strict()` / `.passthrough()` / catchall），undeclared 字段会被 Zod 默认 unknown-key 行为 strip；Repository write（`writeEnvelope` → `envelopeSchema.parse`）与 read（`envelopeSchema.parse` / `safeParse`）都经过 `candidateSchema`。因此 provenance 字段**必须显式声明**为 `generatedAgainstGoalSetVersionId: z.string().optional()`，不能用 `.passthrough()` 掩盖领域 schema 演进。
- Goal refinement 确认（GoalSetVersion 提交）与"是否接受具体 Candidate"是两件事：**取消 Candidate B replacement 不回滚 GoalSet v4**。
- 场景：GoalSet v3 → Candidate A（记 `generatedAgainstGoalSetVersionId: v3.versionId`）；用户 refine → v4；Agent 基于 v4 经 replacement gate 生成 Candidate B（记 `v4.versionId`）；用户取消 B → v4 保留，A 仍可查看，但 Agent/UI 必须能识别 A 基于 v3 生成，**不得伪装为符合最新目标**（UI 标记"基于旧目标生成"，Agent 解释与 ranking 不得引用其为当前目标满足）。
- 用户接受旧目标 Candidate A 属于显式用户决策：允许，但事件日志记录 `candidateAcceptedAgainstStaleGoalSetVersion`。
- Candidate provenance 状态由纯 domain resolver 推导，canonical 四态为 `aligned` | `unresolved` | `unknown` | `different`（规范权威定义在 `agent-core/spec.md`）。人读描述可用 current/historical/older，领域与测试术语只用四态。

## 7. WorkingMemory

### 7.1 数据模型

```ts
type WorkingMemoryItem = {
  memoryId: string;
  kind: "referent" | "constraint" | "goal_reference"
      | "planning_outcome" | "candidate_reference" | "pending_clarification";
  scope: "turn" | "session";
  value: unknown;               // 最小 owned data，无 Host/Repository 引用对象
  provenance: { source: "user" | "provider_interpretation" | "local_engine" | "repository"; turnId?: string; operationId?: string };
  observedRevisionId?: string;
  observedFingerprint?: string;
  status: "active" | "stale" | "superseded" | "cleared";
  invalidationRule: string;     // 可测试的失效规则描述 + 实现
  createdAt: string;
  expiresAt?: string;
};
```

### 7.2 逐 kind 失效规则（可测试）

| kind | 失效条件 |
| --- | --- |
| referent | 当前 semanticContext 不存在该 displayCode → stale；重新绑定当前 Context 后可恢复 |
| constraint | 所属 GoalSetVersion 变更时 → superseded（新版本重述才重新 active） |
| goal_reference | 引用的 GoalSetVersion 变化 → superseded |
| planning_outcome | layoutFingerprint 变化 → stale（Scenario D） |
| candidate_reference | Candidate 进入 terminal/stale → stale；被替换 → superseded |
| pending_clarification | 见 D4 consume 协议 |

> `user_preference` 在 P3.1 不实现（Deferred）；WorkingMemory 不承载用户画像或跨 session 偏好。

### 7.3 锁定决策 D4：pending_clarification consume 协议

- **不在"下一个 user turn"自动清除**。每 Turn 由 `AgentTurnRouter` 尝试 consume：
  1. 用户话语真正回答了澄清问题 → `resolved` → `cleared`；
  2. 用户转向其他问题（未回答澄清）→ 保持 `active`，可并存于新 Turn（Scenario J）；
  3. 被新的明确意图取代（例如用户改口给出完整目标）→ `superseded`。
- 消费判定是本地确定性的（结合 LocalConversationFastPath 与 intent 负载），不由 Provider 决定。

### 7.4 权威与隐私边界

- Project / Repository 当前事实永远高于 memory；memory 不覆盖 placement、metric、permission、Candidate 状态。
- 不写入：API Key、完整 Prompt、模型原始输出、完整 DecisionContext、完整 Candidate snapshot、全量逐格分析、Repository envelope。
- Provider 只接收按当前任务检索出的 bounded projection，不接收全量 memory。

## 8. Typed Agent Tool ports（第一阶段）

工具不是 LLM 自由函数。P3.1 每 Turn 由 `AgentOperationCoordinator` 执行**一条确定性工具管线**（由本地 Router 选择），禁止自主 tool loop。

Agent Tool Layer 是**项目能力驱动**的：工具只从当前 authoritative Project Context / capability projection 解析 metric、region、SpaceUnit、displayCode、操作与能力，**不得硬编码 CoSpace 特定 ID/别名/能力假设**。不同项目可暴露完全不同语义而无需改 Agent Core 生产代码。

正式冻结为 **11 个 named typed ports**（不合并以迁就错误计数）：

| # | Port | 现有引擎适配 | 产出 |
| --- | --- | --- | --- |
| 1 | getProjectCapabilities | 从 snapshot `DecisionContext` 派生（`allowedOperations` + `metricCatalog[].planningSupport` + `analysisResults` / `availableSpaceUnits`） | 三态 capability projection |
| 2 | getCurrentProjectContext | 经 `AgentProjectContextSource`（host adapter 可复用 `buildDecisionContext`） | `DecisionContextBundle`（session 内） |
| 3 | getCurrentSchemeSummary | 从 snapshot 派生 bounded semantic summary | semantic summary |
| 4 | queryMetric | 只读 `context.metricCatalog` | 单条 metric 事实 |
| 5 | queryRegion | 只读 `context.targetRegions` | 单条 region 事实 |
| 6 | resolveReference | 当前正式对象（placement / space_unit_type） | 保留 kind 的引用绑定 |
| 7 | analyzeCurrentScheme | 从 snapshot `evaluation` + `analysisResults` 派生 | 当前方案 bounded 分析 |
| 8 | checkPlanningFeasibility | `groundDecisionIntent` + `analyzeDecisionFeasibility`，或当前 `GoalSetVersion.groundedGoalSet` | GroundedGoalSet + Feasibility |
| 9 | requestCandidatePlan | `DeterministicDecisionPlanner.generate` | DecisionProposal（materialize 仍走 gate） |
| 10 | explainCandidate | `candidate-validation.ts` + CandidateLayout（只读） | 解释 |
| 11 | getCandidateState | CandidateLayout（只读） | 状态/provenance |

`AgentToolRegistry` 只接受上述带输入/输出 schema 的端口；Provider 无法调用任意内部函数。

### 8.1 AgentProjectContextSource（窄 runtime 边界）

Agent Core 只依赖一个注入的权威 Context 源，不直接依赖 LocalStorage / 上传格式 / 任意 Repository API：

```ts
type AgentProjectScope = {
  sessionId: string;
  actorId: string;
  projectId: string;
  designId?: string;
};

type AgentProjectSnapshot = {
  sessionId: string;
  actorId: string;
  projectId: string;
  designId?: string;
  workingRevisionId: string;
  contextFingerprint: string;
  context: DecisionContext;
};

type AgentProjectContextSource = {
  getCurrentSnapshot(scope: AgentProjectScope, signal: AbortSignal): Promise<AgentProjectSnapshot>;
};
```

`AgentProjectSnapshot` 仅 operation-local：不持久化到 WorkingMemory / AgentRepository，不整体发送给 Provider。当前 CoSpace host adapter 内部可复用 `buildDecisionContext`；未来 uploaded-project adapter 只需实现同一 `AgentProjectContextSource` 契约。

### 8.2 一条管线 = 一个权威 snapshot

所有需要 Project 事实的工具在同一 operation pipeline 内消费**同一个 snapshot**，禁止各自重读当前状态：

```text
capabilities:         getCurrentProjectContext -> getProjectCapabilities
scheme_summary:       getCurrentProjectContext -> getCurrentSchemeSummary
metric_query:         getCurrentProjectContext -> queryMetric
region_query:         getCurrentProjectContext -> queryRegion
reference_resolution: getCurrentProjectContext -> resolveReference
analysis:             getCurrentProjectContext -> analyzeCurrentScheme
planning:             getCurrentProjectContext -> checkPlanningFeasibility -> requestCandidatePlan
candidate_read:       getCurrentProjectContext -> getCandidateState -> explainCandidate
```

当 candidate read 需要当前 scope/provenance/context 时，优先走 `getCurrentProjectContext -> getCandidateState -> explainCandidate`。若某个 candidate-read port 有意 context-free，必须显式记录为 exception，且仍需 session/project/candidate identity 与 stale guard。

### 8.3 capability 三态

缺失数据不等于「不支持」。capability projection 采用：

```ts
type CapabilitySupport = "supported" | "unsupported" | "unknown";
```

- `supported`：有明确权威证据。
- `unsupported`：当前 Project 明确声明不支持。
- `unknown`：当前 Context 证据不足（未计算/未映射/manifest 未提供），不得误判为 unsupported。

### 8.4 adapter audit（证据结论）

- `buildDecisionCapabilityCatalog(locale)`：**C 不适合** —— 硬编码 CoSpace 5 项能力，非项目派生。
- `buildDecisionAssistantSemanticContext(...)`：**B 包装后受限复用** —— 内嵌静态 capabilityCatalog 与 central/north/south/east/west/… 八个 cardinal region；作为 `getCurrentSchemeSummary` 会泄漏 demo capability 与内建方位语义，T5 改用 snapshot 派生。
- `generateDecisionInsights(...)`：**C 不适合** —— 需要 `LayoutTransaction` before/after，transaction-scoped，不适配 stateless 当前方案分析。
- `DeterministicDecisionPlanner.generate(...)`：**A 可复用** —— 无项目硬编码。

当前 `context.ts` 仍是平台默认 `allowedOperations`，因此本阶段只承诺「Agent Tool Layer 对 DecisionContext 泛化」，**不承诺**任意上传项目已完整可导入（属下一阶段 Project Manifest / Import Adapter）。

### 8.5 既有 project-agnostic 合规债

当前 `engines/decision-engine/agent-core/agent-turn-router.ts` 的 `specificCancelPattern` 仍硬编码 `绿化`（`/(取消|放弃|不做|不用|停止|算了).*(目标|绿化|方案|计划)/`），违反刚冻结的 project-agnostic 要求。T5 implementation 必须：

- 从 lifecycle routing 移除硬编码的项目特定 metric 概念；
- 保持 lifecycle phrase 通用；
- metric-specific cancel 必须经当前 Project metric/GoalSet 语义解析，绝不内建 metric alias。

因此 T5 implementation 允许**窄范围**修改 `agent-turn-router.ts` 与其测试 `tests/agent-turn-router.test.ts`，除新增 T5 文件外。

## 9. AgentActionPolicy / AgentEventLog（T6 权威与审计契约）

T6 只建立「未来可扩展」的安全边界，不实现完整协作权限系统、不引入角色 ACL。核心不变式：**LLM 决定语言，不决定 authority**。

### 9.1 权威审计（以 `7224c7a` 代码为准）

| 权威 | 现状 | T6 定性 |
| --- | --- | --- |
| `LocalStorageDesignActorRepository.getCurrentActor()` | 返回 `DesignActor{ id, kind, manageProjectIds? }` | **当前本地宿主 actor 权威**；经 host 认证的 actor/scope 投影接入 policy，**不作为 Agent Core 直接存储依赖** |
| `getDesignPermissions()` / `canDelete`（`design-permissions.ts`） | `DesignPermissions = { canDelete }`，只决定「删除整个 Design」 | **Design deletion 的正式权限权威**；但 Design deletion 不属于当前 T6 Agent action surface |
| `Design.role?: ParticipantRole` | `"student"\|"designer"\|"manager"\|"public"\|"other"` | **NOT authorization authority**，不映射为 Agent 权限 |
| `updateDestructiveIntentState` / `hasConfirmedDestructiveIntent`（`conversation-policy.ts`） | target-specific remove 确认 | **reuse**：继续作 target-confirmation authority |
| `CandidatePlanningGate` + `candidateMutationBlocked`（`candidate-planning-gate.ts`） | 五 phase 状态机 + lease/generation | **defer_to_host_gate**：policy 只读窄投影，不拥有/移动状态机 |
| `AgentOperation` / `onOperation`（coordinator） | T5 已产出 operation + runtime_failure 投影 | **reuse**：EventLog 不再二次 instrument 11 个工具 |
| `AgentOperation`/`AgentSession`/`AgentTurn`（`domain/agent-core.ts`） | 已冻结 | **不改 domain** |

### 9.2 actor 权威分层

`LocalStorageDesignActorRepository.getCurrentActor()` 是当前本地宿主的 actor 权威，但 `AgentActionPolicy` 不得直接 `import` 该 Repository 或读取 LocalStorage。正确分层是：

```text
当前本地宿主 LocalStorageDesignActorRepository
  ↓ getCurrentActor() 认证
verified actor/scope projection
  ↓
AgentActionPolicy
```

Policy 接受已由 host 认证的 `AgentActionScope { sessionId, actorId, projectId, designId? }`；actor/session/project/design scope mismatch 必须确定性 `blocked`。未来 authenticated/collaborative actor source 可替换本地宿主而不改 policy 语义。

### 9.3 权限边界

`getDesignPermissions()`/`canDelete` 是「删除整个 Design」的正式权限权威，但 Design deletion 不在当前 T6 Agent action surface。`canDelete` 不得泛化为 `canEdit / canPlan / canUseAgent / canAcceptCandidate`；T6 不得发明 Agent `delete_design` action；`ParticipantRole` 不是 ACL。

### 9.4 advisory vs formal mutation

- **advisory / non-mutating**（读 facts、analyze、resolve reference、generate proposal、explain Candidate）不产生正式 Design mutation。
- **formal mutation**（accept Candidate、replace active Candidate、commit revision、delete formal state）仍由既有 host/repository/Candidate gate 控制。
- Policy 对 proposal generation 的 `allow` 不等于「可修改正式 Layout」。

### 9.5 ActionPolicy 结果语义

`allow / requires_confirmation / blocked / defer_to_host_gate`：
- `allow`：可执行非变更 Agent action。
- `requires_confirmation`：破坏性意图缺少有效确认 provenance。
- `blocked`：scope/安全状态确定性阻止。
- `defer_to_host_gate`：正式 Candidate/Layout mutation 由既有 host gate 控制。

### 9.6 破坏性 remove 确认

复用 `DestructiveIntentState` / `hasConfirmedDestructiveIntent` 作 target-specific 确认权威。当前 `DestructiveIntentState` 本身**不含** sessionId/actorId/projectId/designId，因此不得声称它单独提供跨 scope 隔离。T6 policy 在本地 wrapper 中将该确认绑定到当前 verified session scope（如 `{ sessionId, actorId, projectId, designId?, state? }`）：scope 不匹配 → 确认无效；scope 匹配 + `hasConfirmedDestructiveIntent` → confirmed。不改 `domain/decision-assistant.ts` 的既有确认契约。缺失确认 → `requires_confirmation`，Planner 不运行。

### 9.7 Active Candidate 冲突

复用 `CandidatePlanningGate` 作为冲突状态机 authority。policy 只接收窄注入投影（candidate present/id、gate active/phase、mutationBlocked），不拥有/重建/移动状态机，不把 Zustand/UI 搬进 agent-core。冲突不静默替换 → `defer_to_host_gate`；policy 不 reject/replace/mutate Candidate、不清 gate。

### 9.8 AgentEventLog 目的与事件 taxonomy

`AgentEventLog` 是 audit-safe、session-only/in-memory、actor-private 的事实投影；不是 conversation/dump/transcript/snapshot/warehouse。T6 不持久化（T8 才处理 repository 边界）。

事件类型闭集：`session_opened / session_closed / transition_proposed / transition_validated / tool_invoked / domain_outcome / candidate_provenance / runtime_failure`。禁止 `eventType + payload: unknown`。

### 9.9 事件来源映射（authoritative source）

```text
session_opened / session_closed  ← AgentSession lifecycle facts
transition_proposed              ← AgentTransitionProposal
transition_validated             ← committed AgentGoalSetVersion
tool_invoked                     ← AgentOperation
runtime_failure                  ← AgentOperation(outcome=runtime_failure) + bounded runtimeFailureKey
domain_outcome                   ← 权威 pipeline/host 结果显式提供 bounded outcome；不单凭 AgentOperation 推断具体 code
candidate_provenance             ← candidateId + generatedAgainstGoalSetVersionId? + canonical state
```

`AgentOperation` 只有 `domain_outcome | runtime_failure`，不含具体 domain code，因此 `domain_outcome` 事件必须由权威 pipeline/host 显式传入，不得从 `AgentOperation` 反推。

### 9.10 事件身份 / scope / 不可变

EventLog 构造时绑定 `sessionId + actorId + projectId + designId?`，所有 append/projection 校验 scope，mismatch 拒绝。事件通用身份：`eventId / eventType / sessionId / actorId / projectId / designId? / turnId? / requestId? / createdAt`，适用处附 `operationId / toolName / toolInputDigest / goalSetVersionId / candidateId / candidateGoalProvenanceState / runtimeFailureKey / bounded outcome code`。

- `eventId = agent-event:${sessionId}:${sequence}:${eventType}`（单调 session-local sequence，注入 `now()` 生成 `createdAt`，禁用 `Date.now()+Math.random()`）。
- append-only；已追加事件不被后续状态改变；`list/get` 返回克隆只读投影；无任意事件 mutation API。

### 9.11 隐私字段白名单

EventLog 永不包含：API key / secret / Prompt / Provider raw response / model raw output / 完整 user message / 完整 conversation / 完整 DecisionContext / AgentProjectSnapshot / Repository envelope / 完整 CandidateLayout / 完整 DecisionProposal / 完整 WorkingMemory / analysis cell arrays / 任意 metadata/payload。仅 ID + bounded status/result code + `toolInputDigest` 可入。Goal 引用只用 canonical `AgentGoalSetVersion.versionId`（不重建 `goalSetId+version`）；Candidate provenance 只用 `candidateId + generatedAgainstGoalSetVersionId? + aligned/unresolved/unknown/different`，不存快照。

### 9.12 AgentRepositoryPort（T8 repository boundary）

T8 只建立 session-scoped Agent-owned state 的 repository boundary。它不是第二个 DesignRepository / Candidate repository / DecisionContext snapshot store / conversation store / Provider transcript store，也不是第二 Agent runtime / state machine。

#### 9.12.1 权威审计（HEAD 0938f82）

- `AgentSessionManager`：scope 生命周期权威（`ensureSession` / `close`）。
- `AgentHostRuntime`：唯一组合 `AgentSessionManager` + `GoalManager` + `WorkingMemoryStore` + `AgentEventLog` 的 host；持有 committed-turn idempotency 与 proposal provenance sidecar。
- `WorkingMemoryStore`：`WorkingMemoryItem` 生命周期 + 隐私边界权威（`WorkingMemoryPrivacyError` + forbidden-key guard）。
- `AgentGoalSetVersion.versionId`：GoalSetVersion 唯一 canonical 身份；不得由 `goalSetId + version` 重建。
- `LocalStorageDesignRepository`：正式 Design / Candidate / Revision 唯一权威。
- 当前生产不存在 `repositories/agent/` / `AgentRepository` / hydrate-restore 生命周期。

#### 9.12.2 精确 port surface（bounded repository records）

```ts
type AgentRepositoryScope = {
  sessionId: string; actorId: string; projectId: string; designId?: string;
};

type AgentGoalRepositoryRecord = {
  agentGoalId: string;
  semanticKey: string;                 // canonical，不含用户文本
  priority: "primary" | "secondary";
  status: AgentGoalStatus;
  parentAgentGoalId?: string;
  dependsOnAgentGoalIds: string[];
  provenance: { createdInTurnId: string; createdInVersion: string };
  supersedes?: { previousAgentGoalId: string; reasonCode: "semantic_replacement"; sourceTurnId: string };
};

type AgentConstraintRepositoryRecord = {
  constraintId: string;                // 已编码 canonical 身份
  kind: AgentConstraint["kind"];
  status: "active" | "superseded" | "cancelled";
  provenance: { createdInTurnId: string };
};

type AgentGoalSetRepositoryRecord = {
  versionId: string;                   // verbatim，禁止 goalSetId+version 重建
  goalSetId: string;
  version: number;
  previousVersionId?: string;
  transition: AgentTransitionKind;
  goals: AgentGoalRepositoryRecord[];
  constraints: AgentConstraintRepositoryRecord[];
  sourceTurnId: string;
  baselineRevisionId: string;          // reference
  baselineFingerprint: string;         // reference
  createdAt: string;
};

interface AgentRepositoryPort {
  saveSession(scope: AgentRepositoryScope, session: AgentSession): void;
  loadSession(scope: AgentRepositoryScope): AgentSession | undefined;
  saveGoalSet(scope: AgentRepositoryScope, record: AgentGoalSetRepositoryRecord): void;
  loadGoalSet(scope: AgentRepositoryScope): AgentGoalSetRepositoryRecord | undefined;
  saveMemory(scope: AgentRepositoryScope, records: AgentMemoryRepositoryRecord[]): void;
  loadMemory(scope: AgentRepositoryScope): AgentMemoryRepositoryRecord[] | undefined;
}
```

`AgentGoalSetRepositoryRecord` 排除 `groundedGoalSet` 与 per-goal `sourceMeaning` / `groundedGoal` / `coverage`（派生投影 + 用户文本）；`AgentConstraintRepositoryRecord` 排除 `sourceMeaning`。`supersedes.reasonCode` 是 bounded code（`"semantic_replacement"`），不复用 domain 的任意 `reason: string`。这些 repository 专用类型留在 `repositories/agent/agent-repository.ts`，不改 `domain/agent-core.ts`。

#### 9.12.3 WorkingMemory repository representation

T8 repository memory boundary 不接受任意 `WorkingMemoryItem[]`（`value: unknown`）。按 kind 的 bounded union：

```ts
type AgentMemoryRepositoryValue =
  | { kind: "referent"; value: { referenceKind: "placement" | "space_unit_type"; stableId: string; displayCode?: string } }
  | { kind: "constraint"; value: { goalSetVersionId: string } }
  | { kind: "goal_reference"; value: { goalSetVersionId: string } }
  | { kind: "planning_outcome"; value: { feasible: boolean } }
  | { kind: "candidate_reference"; value: { candidateId: string; generatedAgainstGoalSetVersionId?: string } }
  | { kind: "pending_clarification"; value: { missingField: string } };

type AgentMemoryRepositoryRecord = {
  memoryId: string;
  scope: "turn" | "session";
  provenance: { source: WorkingMemorySource; turnId?: string; operationId?: string };
  observedRevisionId?: string;
  observedFingerprint?: string;
  status: WorkingMemoryStatus;
  invalidationRule: string;
  createdAt: string;
  expiresAt?: string;
} & AgentMemoryRepositoryValue;
```

`referent.value.referenceKind` 对应 `ResolvedReference.kind`（当前闭集 `placement | space_unit_type`）。`planning_outcome.value` 只保留 `feasible`；baseline 引用由 common metadata `observedRevisionId?` / `observedFingerprint?` 承载，不复制进 `value`。

> 既有 `AgentOperationCoordinator` 写入的 `planning_outcome.value.goalSetVersionId` 字段是历史误命名：其值实际是 `input.baseline.contextFingerprint`，不是 canonical `AgentGoalSetVersion.versionId`。T8-0 不改该 producer；该误命名字段被排除在 bounded repository representation 之外。任何进入 AgentRepository 的 true GoalSetVersion 引用都必须是 canonical `AgentGoalSetVersion.versionId` verbatim，不得让 contextFingerprint 冒充 goalSetVersionId。

#### 9.12.4 边界规则

- **scope isolation**：access 绑定 verified `sessionId + actorId + projectId + designId?`；scope mismatch 永不 read/overwrite 另一 scope；Provider/model/user text 永不 select/authorize scope。
- **references only**：Agent-owned metadata 可入库；指向 formal business object 的关系只存 `revisionId / fingerprint / candidateId / versionId`；禁存 `Project / Design / Revision / CandidateLayout / DecisionProposal / DecisionContext / AgentProjectSnapshot / Repository envelope / analysis cells / Provider raw / model output / prompt / secret`。
- **runtime exact-shape enforcement**：TypeScript record 类型不是 privacy boundary。InMemory adapter 必须在写入前做 runtime 校验，invalid record fail-closed；reject extra/unapproved nested fields，不 silently persist；validation 失败时不发生 partial write；不 `structuredClone` 任意 caller 对象；不依赖 TS excess-property checking。`AgentGoalSetRepositoryRecord` 必须 reject（含 `as any` / structural spread 绕过）：`groundedGoalSet`、`goal.sourceMeaning`、`goal.groundedGoal`、`goal.coverage`、`constraint.sourceMeaning`、arbitrary payload/metadata、full DecisionContext / Candidate / Proposal / Repository 对象、prompt / model raw / secret。`AgentMemoryRepositoryRecord` 必须按 kind enforce exact value keys（见 §9.12.3），reject `value: unknown` / payload / metadata / extra object graph。
- **session-only in-memory**：首实现仅 in-memory；禁 `localStorage / sessionStorage / IndexedDB / filesystem / remote`；新实例空。
- **defensive copy**：save 后改原对象不改 repo；load 返回副本，改返回值不改 repo；无跨边界可变引用别名。
- **non-goals**：不持久化 EventLog / conversation / timeline / UI projection / CandidatePlanningGate；不迁移 AgentHostRuntime ownership；不新增第二 runtime；不发明 hydrate/restore 生命周期。
- **authority untouched**：不改 `LocalStorageDesignRepository` 写路径 / Candidate acceptance / gate / Provider schema / ActionPolicy / capability / scoring / analysis / planner。

#### 9.12.5 必测边界（T8 implementation）

session round-trip、goalSet round-trip（canonical `versionId` verbatim）、memory round-trip（bounded union）、scope isolation、scope mismatch fail-closed、defensive copy save/load、fresh empty、禁止 full-object/prompt/secret、禁 `LocalStorageDesignRepository` import、禁 `localStorage/sessionStorage/IndexedDB`、禁 `goalSetId+version` 重建。**runtime-bypass tests**：以 `as any` / structural spread 构造 malformed record（含 `groundedGoalSet`、`goal.sourceMeaning`、`goal.groundedGoal`、`goal.coverage`、`constraint.sourceMeaning`、`planning_outcome.value.goalSetVersionId`、extra payload/metadata、full business object），断言 adapter 仍 fail-closed reject 且无 partial write。

## 10. UI projection（T7 minimal，D7 / D8）

T7 是纯 presentation/projection，不建立第二个 Agent 状态机、不把 GoalManager 所有权移入 Zustand、不改 Provider/Candidate 权威、不启动 T8 持久化。核心方向恒定：

```text
Agent authoritative state
  → bounded UI projection
  → Studio presentation
```

反向（UI/Zustand → Agent 权威）永远禁止。

### 10.1 权威审计

- **Goal 权威**：`AgentGoalSetVersion` / `GoalManager` 是唯一目标权威；当前目标摘要必须来自当前已提交 `AgentGoalSetVersion`。conversation 文本、`retainedIntent`、Provider 输出、timeline 消息文本、UI-local state 均不得成为当前目标权威。
- **Whole-goal cancel 权威**：GoalManager 的确定性 `cancel` transition 是「结束当前目标」的唯一 authority；不得删除 GoalSet 状态、不得直接 `currentGoal: undefined`、不得清 conversation/WorkingMemory 冒充结束。
- **Conversation 权威**：当前 `DecisionAssistantTimelineEntry` 是 P2.4 conversation projection；不得把 conversation 历史重定义为 Agent Goal 历史。
- **Candidate 权威**：`CandidateLayout` / `CandidatePlanningGate` 仍是既有权威；T7 只展示 Candidate goal provenance。

### 10.2 分离 Agent UI projection 与 P2.4 timeline

T7 不得为加 goal-transition 类型而修改 `domain/decision-assistant.ts` 的 `DecisionAssistantTimelineEntry`。使用独立的 bounded Agent UI projection：

```ts
type AgentUiProjection = {
  currentGoalSummary?: AgentCurrentGoalSummary;
  goalTransitions: AgentGoalTransitionPresentation[];
};
```

权威来源是 `AgentGoalSetVersion` / Agent events，不是 `DecisionAssistantTimelineEntry`。可视觉上与 assistant timeline 合并，但不建立第二个 goal 历史/状态机。

### 10.3 当前目标摘要

- 来源：当前已提交 `AgentGoalSetVersion` only；不得来自 last user message / Provider response / `retainedIntent` / Candidate proposal text / conversation history。
- project-agnostic、一行、bounded、read-only；非独立 Goal 管理面板。
- 语义身份继续来自 `AgentGoal.semanticKey`；不得硬编码 metric/region/displayCode/CoSpace 标签（green-ratio / west / south 等）。
- presentation 标签必须从当前提供的 project/context label projection 解析；无法解析时可用 bounded generic 标识，但不得猜测语义标签。
- 排除终态 `cancelled` / `superseded`；`suspended` / `satisfied` / `infeasible` 可 bounded 呈现。
- header 摘要：primary non-terminal 优先，其次 secondary non-terminal；限制渲染标签数量（如 first 3 + "+N"）。
- 不得把 `sourceMeaning` / 用户原文作为 canonical summary。

### 10.4 Goal transition timeline projection

- 可见 transition 条目只来自 committed `AgentGoalSetVersion` / `transition_validated` 事实；不得来自 `AgentTransitionProposal` 单独、Provider 文本、rejected transition、`clarification_required`。
- 每次 committed 可见 transition 最多一条可见 UI item。
- 可见用户语义 transition：`new` / `refine` / `cancel`。
  - `new` → 「已设定目标：…」
  - `refine` → 「目标已更新：…」
  - `cancel` → 「当前目标已结束」或 bounded 剩余目标摘要
- 不展示内部噪音 lifecycle：`continue` / `system_revalidate`（仍是 Agent/EventLog 事实，但不作为用户可见目标变更条目）。

### 10.5 清空对话语义

「清空对话」只清 conversation/presentation/recovery state，不得：

- mutate GoalManager / 改变当前 `AgentGoalSetVersion`
- 清 Agent WorkingMemory / AgentEventLog / close AgentSession
- reject / accept / replace Candidate / 改变 Candidate status
- 仅因清空聊天而清 Candidate
- formal Layout mutation

清空后：同一 `AgentGoalSetVersion` 仍为当前；同一 active Candidate 仍完整可审。

> 当前实现存在耦合：`DecisionAssistantPanel.tsx` Clear 按钮与 `decision-assistant-store.clearConversation()` 会一并 reject Candidate / clear CandidatePlanningGate session。T7 implementation 必须移除该耦合。

### 10.6 请求 / gate 活跃时清空

- assistant interpreting/planning 或 CandidatePlanningGate 活跃协调 replacement 时，Clear Conversation disabled/unavailable；不得静默取消活跃请求/gate。
- 请求取消仍走既有显式 cancel-request 流程；gate 取消仍走既有 host gate authority。
- Clear 可用性必须来自窄的只读 host projection of `CandidatePlanningGate`：
  - `interpreting` / `planning` → unavailable
  - `turn_pending` → unavailable
  - `pending_replacement` → unavailable
  - `replacement_stale` → replacement 决定仍 host-owned 时 unavailable
  - `turn_failed` / `planning_blocked`：T7 implementation 需审计 host 是否仍视为 live gate，再定 Clear 可用性。
- T7 不得为了让 Clear 可用而 clear/mutate CandidatePlanningGate。

### 10.7 清空对话与 Goal UI

清空后：user/assistant 消息消失、recovery/presentation artifacts 可消失、当前 Goal summary 仍可见、Goal transition projection 仍可用（非 conversation 历史）、当前 `GoalSetVersion` 不变、WorkingMemory 不变、active Candidate 不变。不得从 AgentEventLog 回填旧聊天消息（EventLog 是 audit projection，不是 conversation 恢复源）。

### 10.8 结束当前目标

新增独立 UI action「结束当前目标 / End current goal」，与 Clear Conversation 不同：

```text
AgentTransitionProposal { transition: "cancel", ... }
  → GoalManager.applyTransition(...)
  → committed AgentGoalSetVersion
```

- 无需 Provider interpretation。
- 点击必须作为**当前 active AgentSession 内的一次新 local Agent lifecycle turn** 执行：host 分配 fresh authoritative `turnId`，成为 `AgentTransitionProposal.sourceTurnId` 与 committed `AgentGoalSetVersion.sourceTurnId`。UI 不得复用上一条 conversation turnId；React/Zustand 不得自行编造权威 lifecycle identity。
- 本地路径（复用 AgentTurnRouter fast path 或窄的 canonical lifecycle command）是实现细节，GoalManager 仍是 commit authority。
- 必须使用当前 authoritative revision/fingerprint baseline；保留 GoalSet 历史；产生新 version。
- 不得 mutate Layout / accept-reject Candidate / 作为副作用清 CandidatePlanningGate / 删 AgentEventLog / 删 AgentSession。
- GoalManager 返回 rejected 或 clarification_required 时不得假装目标已结束。显式 whole-goal 按钮用确定性 whole-goal cancel path，不做 targeted ambiguous NLP。

### 10.9 取消后 UI 状态

成功 whole-goal cancel 后：所有先前 non-terminal goals 按既有 GoalManager 语义置 cancelled；current `GoalSetVersion` 为新 committed cancel version；若无非终端 current goals，header 显示「当前无进行中的目标 / No active goal」；可投影一条可见 cancel transition；conversation 不被自动清空（结束目标与清空对话独立）。

### 10.10 Candidate goal provenance

只认四态：`aligned / unresolved / unknown / different`。

- `generatedAgainstGoalSetVersionId` absent → `unknown`
- 有 `generatedAgainstGoalSetVersionId` 且当前无 resolvable GoalSetVersion → `unresolved`
- `=== current.versionId` → `aligned`
- `!== current.versionId`（当前有 version）→ `different`

不得引入 `current / old / stale / historical` 作为 domain state（仅 human presentation 措辞）。

### 10.11 旧目标 Candidate 标记

- `different` → 「基于旧目标生成 / Generated for previous goals」
- `aligned` → 不显示 old-goal 警告
- `unknown` / `unresolved` → 不得标为「旧」；可选中性「目标来源无法确认 / Goal provenance unavailable」
- T7 的 old-goal 标记只针对 canonical `different`；不得猜测。

### 10.12 Candidate 标记仅 informational

old-goal 标记不自动 reject / 不 disable review / 不 disable acceptance / 不 mutate Candidate / 不改 operation status / 不改 CandidatePlanningGate。既有 acceptance/revalidation authority 不变。`different` Candidate 不得因旧 proposal 仍优而伪装为满足最新 GoalSet。

### 10.13 project-agnostic UI

T7 production source 不得硬编码 green-ratio / spatial-efficiency / target-open-cell-ratio / west / south / A3 等 fixture/project 标识。Goal labels 经 generic project/context label resolution。T7 UI projection 必须对无关 metric/region 的 synthetic project 无需改源码即可工作。

### 10.14 Host / Zustand 边界

Zustand 可持有/渲染 bounded UI projection，但不得成为 AgentSession / GoalManager / AgentGoalSetVersion advancement / WorkingMemory invalidation / AgentEventLog 的 owner。不得在 decision-assistant store 里实例化平行 GoalManager state machine。host 向 UI 提供当前 authoritative Agent projection。若当前 production host 尚无能提供 current AgentSession / fresh lifecycle turn identity / authoritative revisionId-fingerprint / current GoalSetVersion 的 boundary，STOP 并报 T7 integration blocker；不得在 Zustand 里新建第二个 Agent runtime。窄 host adapter 可提议评审，但未批准前不实现。

### 10.15 不扩大 Provider / domain 契约

T7 不要求改 `AssistantDecisionResponse` / `DecisionAssistantTimelineEntry` / Provider prompt-schema / DeepSeek response contract。模型不负责 current-goal summary / goal transition 文本 / Candidate provenance 状态 / end-current-goal 授权（全部本地确定性）。

### 10.16 T7 stop conditions

T7 implementation 若需：改 Provider schema/prompt、给 AssistantDecisionResponse 加 Agent lifecycle 字段、仅为 goal lifecycle 扩 DecisionAssistantTimelineEntry、让 Zustand own GoalManager/AgentSession/WorkingMemory/EventLog、建第二个 goal lifecycle store、改 CandidatePlanningGate 状态机、改 Candidate acceptance authority、改 Repository 写语义、启动 T8、建 ACL/permissions、硬编码 project metric/region/reference、仅为 UI 方便改 GoalManager 语义 —— STOP 并报 blocker。

## 11. 与 P2.4 模块的依赖图（P2.4 → P3 复用边界）

| P2.4 模块 | P3 角色 |
| --- | --- |
| `domain/decision-assistant.ts`（answer/clarification/intent） | 语言边界，契约不变 |
| `conversation-router.ts` local fast path | AgentTurnRouter 的本地快路径层 |
| `assistant-session.ts`（身份/stale guard） | AgentTurn/AgentOperation 的 stale 协议原型 |
| `context.ts` + `fingerprint.ts` | AgentContextAssembler 的事实源 + 基线指纹 |
| `goal-grounder.ts` + `metric-catalog.ts` | GoalManager 的 grounding 投影层（AgentGoal → GroundedGoalSet） |
| `generalized-planner.ts` / `local-provider.ts` | `requestCandidatePlan` port 后的确定性引擎 |
| `candidate-planning-gate.ts` + `p0b-actions.ts` | AgentOperationCoordinator 的受保护业务端口（不变量保持） |
| `LocalStorageDesignRepository`（CAS） | 正式对象唯一权威；Agent 只持有引用 |
| `runtime-error.ts` | AgentOperation 失败事实模型（扩展 scope，不另建体系） |
| `response-composer.ts` | deterministic presentation adapter |
| `model-provider.ts` / `deepseek-server.ts` / route | 语言服务端口，不接触 agent-core 领域 |

## 12. 验收不变量

- 相同 Context + validated intent 的本地决策确定性（Scenario K）。
- 未经用户确认不修改正式布局；stale operation 不写入。
- GoalSet 在多轮 refinement、Candidate replacement、revision 变化后身份与 priority 一致、可解释、可验证。
- Agent 只通过 typed tools 调用现有引擎，不能绕过权限、CAS 或 Candidate 审核。
- P2.4 Provider/Candidate/Runtime 回归持续通过。
