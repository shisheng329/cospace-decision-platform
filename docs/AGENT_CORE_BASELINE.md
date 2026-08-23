# CoSpace Agent Core Baseline

> 基线：`v0.2.0-p2.4-stable`（annotated tag，指向提交 `fd996a1`）
> 审计日期：2026-08-22
> 状态：架构分析与下一阶段建议，不代表 Agent Core 已实现

## 1. 文档目的与边界

本文记录 P2.4 稳定基线上的 AI Assistant 架构，并为下一阶段 Project-Agnostic Agent Core 提供设计起点。

- `Project`、`Design`、`WorkingRevision` 和本地 Repository 仍是业务事实源。
- 语言模型只负责受约束的语言解释，不负责直接修改正式布局。
- Grounding、Feasibility、Planner、Candidate 校验和正式事务继续由 CoSpace 本地确定性模块负责。
- 本文不把 P2.4 的 session state 描述为 WorkingMemory，也不把当前成员页面描述为实时协作。
- Agent Core 应新增统一生命周期与记忆/目标管理，但不重写现有 geometry、analysis、scoring、Candidate 或 Repository 权威。

## 2. 当前 AI Assistant 数据流

### 2.1 主链路

```text
DecisionAssistantPanel / Composer
  -> CandidatePlanningGate（Active Candidate 存在时先锁 mutation）
  -> useDecisionAssistantStore.requestAssistant
  -> buildDecisionContext
       Project + placements + WorkingRevision + analysis + selection
       -> DecisionContext + contextFingerprint
  -> buildDecisionAssistantSemanticContext
       -> 面向模型的最小 Metric / Evidence / Capability / Region / Object catalog
  -> DecisionAssistantSession
       -> LocalConversationFastPath
       -> 未命中时 DecisionLanguageInterpreter
            Remote -> /api/decision-assistant
                      -> request validation / rate limit
                      -> DecisionModelProvider
                      -> OpenAI-compatible / DeepSeek transport
                      -> decode / schema repair / semantic validation
            Local recovery -> LocalDecisionLanguageInterpreter（不访问 remote route）
  -> AssistantDecisionResponse: answer | clarification | intent
  -> intent 才进入本地链路
       GoalGrounder
       -> PlanningCoverage
       -> Feasibility
       -> DeterministicDecisionPlanner
       -> operation evaluation / ranking
       -> DecisionProposal 1.3.0
  -> Store 更新 bounded conversation / timeline / continuation / failure state
  -> executable Proposal
       -> Candidate materialization
       -> LocalStorageDesignRepository
       -> Candidate Review / Ghost
       -> 用户明确接受
       -> LayoutTransaction + WorkingRevision + Undo
       -> remaining Candidate options refresh
```

### 2.2 普通问答、规划与失败分支

- `answer`：进入 timeline 和最多六轮的 session conversation，不进入 Planner。
- `clarification`：保留澄清文本和可选 `intentDraft`，不构造 Candidate。
- 非立即执行的 `intent`：本地 Grounding/Feasibility 后可生成 `PlanningContinuation` CTA。
- 可执行 `intent`：本地 Planner 生成 Proposal；零安全候选是黄色 domain result，不是 RuntimeError。
- `planner_outcome`：无安全候选时生成确定性的本地摘要，进入下一轮 bounded conversation；原 Provider response 仅作为 session-only timeline metadata。
- Runtime failure：按 operation scope 写入 `RuntimeFailureRegistry`；Retry 沿用 turnId 并创建新 requestId，Local fallback 不访问远端。
- Stale：project/design/revision/fingerprint/request identity 不一致时丢弃结果，不允许旧请求写 Candidate 或正式布局。

### 2.3 Active Candidate 冲突链路

```text
Active Candidate A
  -> 新 Assistant Turn 提交
  -> turn_pending：A 可查看但不可 mutation/refresh
  -> 普通 answer / clarification：匹配 lease 解锁 A
  -> executable Proposal B：保存 immutable snapshot
  -> pending_replacement：A 只读，B 不 materialize、不显示 Ghost
  -> 用户取消：丢弃 B，恢复 A
  -> 用户确认：Candidate/Revision/fingerprint CAS
       -> 成功：原子终结 A，激活 Candidate B
       -> 冲突：replacement_stale，只能重新生成或取消
```

## 3. Agent 相关模块地图

| 层 | 当前模块 | 当前职责 | Agent Core 中的定位 |
| --- | --- | --- | --- |
| Domain contract | `domain/decision-assistant.ts` | Turn、语义上下文、Provider response、timeline 契约 | 保留为语言边界；Agent lifecycle 使用独立领域契约 |
| Decision domain | `domain/decision.ts` | Context、GoalSet、Coverage、Proposal、CandidateOption | 继续作为确定性决策领域模型 |
| Studio session state | `features/studio/decision-assistant-store.ts` | request/turn、conversation、timeline、continuation、recovery | 逐步变为 Agent Core 的 UI adapter，不继续扩成全局 Agent 状态机 |
| Conversation routing | `conversation-router.ts`、`conversation-policy.ts` | 本地 fast path、bounded history、删除确认、planner outcome | 演进为 Agent Turn Router 和 memory projection |
| Language interpretation | `language-interpreter.ts`、`local-language-interpreter.ts` | Remote/Local 共用 `answer | clarification | intent` 契约 | 保持可替换 interpreter adapter |
| Provider boundary | `model-provider.ts`、API route、`deepseek-server.ts` | Provider registry、transport、repair、限流、脱敏诊断 | 作为 Agent Core 外部语言服务端口 |
| Context | `context.ts`、`semantic-context.ts`、`fingerprint.ts` | 构建完整事实 Context、最小模型 Context、稳定指纹 | 由新的 AgentContextAssembler 编排，事实源不变 |
| Grounding | `goal-grounder.ts`、`metric-catalog.ts` | 显式目标、Coverage、Feasibility | 由 GoalManager 调用，不被模型替代 |
| Planning | `local-provider.ts`、`generalized-planner.ts` | 确定性 operation search、evaluation、ranking | 作为 Agent tool/port，而非 Agent 自由生成器 |
| Presentation | `response-composer.ts` | 将本地结果转为准确产品表达 | 保留为 deterministic presentation adapter |
| Candidate lifecycle | `candidate-planning-gate.ts`、`p0b-actions.ts`、`studio-store.ts` | Candidate mutation gate、CAS、accept/refresh | 作为 Agent Action Coordinator 的受保护业务端口 |
| Runtime failure | `runtime-error.ts`、`runtime-failure-store.ts` | stage/code/recovery 和按 operation 隔离的失败记录 | Agent operation 应复用该事实模型并扩 scope，不另建错误体系 |
| Persistence | `LocalStorageDesignRepository.ts` | Design/Revision/Candidate/allocator envelope 与 CAS | 当前单机 adapter；未来可替换为协作 Repository |

## 4. P2.4 已实现能力

### 4.1 语言与 Provider 边界

- 严格的 `answer | clarification | intent` discriminated union。
- Provider 抽象、DeepSeek preset、OpenAI-compatible adapter 和 Local fallback interpreter。
- JSON decode、schema repair、semantic validation、timeout、429、authentication 等精确分类。
- Prompt、Context、用户原文、模型原文和密钥不进入诊断日志。
- Evidence、metric、region、displayCode 和 SpaceUnit 引用必须来自当前 Semantic Context。

### 4.2 确定性决策链

- `DecisionContext`、Semantic Context 和稳定 fingerprint。
- Project-derived MetricCatalog、目标 Grounding、PlanningCoverage 和 Feasibility。
- 仅 `drives-planning` 目标驱动搜索与 ranking；其他显式目标仍被保留和解释。
- Add、Move、Rotate、Remove 和有界两步组合策略。
- 最多三个 CandidateOption、稳定排序、GoalSatisfaction 与 trade-off 展示。
- 相同 validated intent + DecisionContext 下的确定性 Planner 基线。

### 4.3 会话与安全生命周期

- 最多六轮 bounded conversation、100 条 timeline presentation；刷新后 session-only 状态清除。
- requestId/turnId、AbortController、late response、stale revision/fingerprint 防护。
- Remote Retry 和显式 Local fallback；下一普通 Turn 恢复 Remote provider。
- Infeasible 作为正常 domain result，并通过 `planner_outcome` 支持下一轮追问。
- Destructive remove 的 session-only 用户确认 provenance。
- Active Candidate planning gate、immutable replacement snapshot、generation lease、CAS/stale protection。
- Candidate replacement 不改变正式 placements、Undo/Redo、DesignVersion、allocator 或 instanceNumber。
- RuntimeError 是唯一运行时失败事实模型，Registry 可隔离并发 operation failure。

## 5. P2.4 Deferred 能力

以下能力没有被 P2.4 实现，不能从现有 conversation、retainedIntent 或 PlanningContinuation 推断其已经存在：

- 完整的 `new / refine / continue / cancel` 意图与状态迁移协议。
- 跨 Turn 的 WorkingMemory、长期上下文和 conversation persistence。
- GoalSet 的新增、保留、替换、暂停、恢复、完成和取消生命周期。
- 目标分解、目标依赖、冲突消解和跨步骤计划跟踪。
- “不是中央，是西侧”等对既有目标的可靠增量 refinement。
- Agent 自主选择工具、规划多步骤任务、观察结果并决定下一步。
- 深层空间语义、设计意图推理和新的设计策略生成。
- 多用户共享记忆、实时 presence、评论/投票、审批和冲突合并。
- 后端认证、项目授权、持久化配额与跨设备 Agent session。

## 6. Agent Core 建议新增模块

建议新增 Project-Agnostic contracts，并通过 adapter 调用现有 Decision Engine；不要把 Agent Core 放进 React Store。

| 建议模块 | 核心职责 | 不应承担 |
| --- | --- | --- |
| `AgentSession` | 管理 session、turn、operation lease 和 lifecycle | 不保存正式 Design 副本 |
| `AgentTurnRouter` | 判定 new/refine/continue/cancel、问答、工具请求 | 不直接生成 LayoutOperation |
| `AgentContextAssembler` | 合并当前权威 Context、WorkingMemory projection、actor/capability | 不把完整 Repository 或历史全量发给模型 |
| `WorkingMemoryStore` | 保存有 provenance、scope、有效期的 session memory items | 不作为布局或 Candidate 事实源 |
| `GoalManager` | GoalSet version、显式 transition、priority、依赖与状态 | 不绕过 Grounder/Feasibility |
| `AgentOperationCoordinator` | 调用工具、跟踪 step、处理 stale/retry/cancel | 不直接写 Repository |
| `AgentToolRegistry` | 暴露分析、规划、Candidate、查询等有类型的 ports | 不允许 Provider 任意调用内部函数 |
| `AgentActionPolicy` | actor permission、destructive confirmation、Candidate 冲突策略 | 不把权限决定交给模型 |
| `AgentEventLog` | 记录安全的 lifecycle/goal/tool/domain outcome 事件 | 不记录 Prompt、密钥或模型原文 |
| `AgentRepository` | 为 session/memory/goal state 提供可替换 persistence port | 不与 LocalStorage 实现强耦合 |

建议的数据关系：

```text
AgentSession
  -> WorkingMemorySnapshot
  -> ActiveGoalSetVersion
  -> AgentTurn[]
       -> AgentOperation[]
            -> ToolCall / DomainOutcome / RuntimeFailure
  -> references only
       Project / Design / WorkingRevision / Candidate
```

Agent Core 只保存业务对象引用和观察时的 revision/fingerprint；正式对象继续由原 Repository 管理。

## 7. WorkingMemory 设计建议

### 7.1 最小数据模型

```ts
type WorkingMemoryItem = {
  memoryId: string;
  kind:
    | "referent"
    | "user_preference"
    | "constraint"
    | "goal_reference"
    | "planning_outcome"
    | "candidate_reference"
    | "pending_clarification";
  scope: "turn" | "session" | "design" | "project" | "actor";
  value: unknown;
  provenance: {
    source: "user" | "provider_interpretation" | "local_engine" | "repository";
    turnId?: string;
    operationId?: string;
  };
  observedAtRevisionId?: string;
  observedAtFingerprint?: string;
  status: "active" | "stale" | "superseded" | "cleared";
  createdAt: string;
  expiresAt?: string;
};
```

### 7.2 权威与读取规则

1. 当前 Repository/Context 永远高于 memory；memory 不能覆盖当前 placement、metric、permission 或 Candidate 状态。
2. 写入 memory 前区分用户事实、Provider interpretation 和本地计算结果，保留 provenance。
3. 任何对象、区域、metric 或 Candidate 引用在使用前必须重新绑定当前 Context。
4. Design revision 或 fingerprint 变化时，相关 memory 先标记 stale，再由 ContextAssembler 选择丢弃或重新验证。
5. Prompt 只接收按当前任务检索出的 bounded projection，不接收全量 memory log。
6. 不保存密钥、Prompt、模型原文、完整 DecisionContext、完整 Candidate snapshot 或精确 per-cell 数据。

### 7.3 生命周期建议

- 第一阶段只实现 session-scoped in-memory adapter，验证 transition 和 invalidation。
- 第二阶段才增加可选 persistence，并区分 actor-private、design-shared 和 project-shared memory。
- `Clear Conversation` 只清 conversation projection；是否清 goals/memory 必须通过明确的 Agent lifecycle command 决定。
- Project/Design switch 不删除旧 memory，而是关闭旧 session scope；重新进入时只恢复允许持久化且仍有效的条目。

## 8. Goal 管理设计建议

### 8.1 GoalSet 应成为版本化领域对象

```ts
type AgentGoal = {
  goalId: string;
  semanticKey: string;
  sourceMeaning: string;
  priority: "primary" | "secondary";
  status: "active" | "satisfied" | "infeasible" | "suspended" | "cancelled" | "superseded";
  parentGoalId?: string;
  dependsOnGoalIds: string[];
  groundedGoal?: GroundedDecisionGoal;
  coverage?: DecisionPlanningCoverage;
};

type AgentGoalSetVersion = {
  goalSetId: string;
  version: number;
  previousVersionId?: string;
  transition: "new" | "refine" | "continue" | "cancel" | "system_revalidate";
  goals: AgentGoal[];
  constraints: string[];
  sourceTurnId: string;
  baselineRevisionId: string;
  baselineFingerprint: string;
};
```

### 8.2 Transition 规则

- `new`：创建新的 GoalSet；若存在 Active Candidate，复用现有 replacement gate，不静默覆盖。
- `refine`：只修改用户明确指定的目标/约束；语义未变的 goalId 保留，变化目标生成新 identity 并链接 superseded provenance。
- `continue`：在当前 GoalSet 上创建新 operation，不重新解释已确认目标。
- `cancel`：明确取消 GoalSet 或单个 Goal；不能由普通问答、失败或刷新隐式触发。
- `system_revalidate`：revision/context 改变后重新 Grounding/Coverage；不改变用户原始 priority。

每次 transition 使用 `goalSetVersion + WorkingRevision + contextFingerprint` CAS。Provider 只能提出 transition proposal，GoalManager 与本地 validator 才能确认状态变化。

## 9. 与多人协作平台的关系

### 9.1 当前基线

当前系统具备：

- `ParticipantRole` 和提交昵称/角色元数据。
- `DesignActor`（local-browser/authenticated）与有限的 Design delete permission。
- Candidate `source: "collaboration"` 枚举和参与说明页面。
- Design/Revision/Candidate 的本地 envelope 与 CAS 基础。

当前系统不具备：

- 真实登录、服务端项目成员关系或细粒度授权。
- 实时 presence、同步编辑、评论、投票、审批、通知或冲突合并。
- 多用户共享 Agent session、WorkingMemory 或 GoalSet。

### 9.2 Agent Core 的协作原则

- 每个 Agent command 必须携带 `actorId + projectId + designId + sessionId`，权限由平台 policy 判定，不由模型判定。
- 私人思考/偏好 memory 与项目共享 decision record 分离；默认不将个人 conversation 共享给其他参与者。
- 共享内容应是结构化 Goal、Constraint、Proposal、Candidate、Decision Outcome 和必要 provenance，而不是完整模型对话。
- 多人对同一 Design 操作时继续使用 revision/CAS；Agent 遇到冲突应重新读取权威状态并请求确认，不自动合并空间操作。
- Proposal/Candidate 应记录 actor、来源和审批状态，为未来“Agent 建议、设计师确认、管理者批准”工作流留出端口。
- 在服务端 collaboration repository 和权限模型出现之前，Agent Core 不应声称跨用户一致性或长期共享记忆。

## 10. 推荐开发顺序

1. **冻结 Agent Core contracts**：通过新的 OpenSpec Change 定义 AgentSession、Turn、Operation、MemoryItem、GoalSetVersion、Tool Port 和 transition，不改 Planner。
2. **抽离生命周期编排**：将 request/turn/new-refine-continue-cancel 状态机从 Studio Store 移到纯 TypeScript AgentSession；UI 只订阅 projection。
3. **实现 session-only WorkingMemory**：先覆盖 referent、constraint、planner outcome、Candidate reference，以及 revision/fingerprint invalidation。
4. **实现 GoalManager**：增加版本化 GoalSet 和显式 transition，并适配现有 GoalGrounder/PlanningCoverage。
5. **接入现有 deterministic tools**：把 Context、analysis、Grounding、Planner、Candidate command 包装为 typed AgentTool ports，不改变其内部权威。
6. **统一 action policy 与 operation recovery**：复用 RuntimeError、CandidatePlanningGate、destructive confirmation 和 CAS，补齐跨 operation cancellation。
7. **增加 Agent event/audit projection**：记录安全的 transition、tool result 和 domain outcome，为测试与协作审计提供证据。
8. **引入可替换 AgentRepository**：先 Local/session adapter，后端、认证和跨设备 persistence 另阶段实现。
9. **最后接多人协作**：在成员、权限、共享 Repository 和实时并发模型明确后，再增加 shared goals、approval、comments/votes 和 presence。

每一步都应保持以下验收不变量：相同 Context + validated intent 的本地决策确定性；未经用户确认不修改正式布局；stale operation 不写入；个人 memory 不被默认共享；P2.4 Provider/Candidate/Runtime 回归持续通过。

## 11. 建议的下一阶段完成标准

Agent Core 第一阶段不以“自主设计”为完成标准，而应证明：

- 同一 session 内 `new/refine/continue/cancel` 有唯一、可测试的状态迁移。
- WorkingMemory 的 provenance、scope、invalidation 和 bounded retrieval 可验证。
- GoalSet 在多轮 refinement、Candidate replacement 和 revision 变化后身份与 priority 一致。
- Agent 只通过 typed tools 调用现有本地引擎，不能绕过权限、CAS 或 Candidate 审核。
- Studio Store 不再是 Agent lifecycle 的唯一实现位置，但现有用户体验和 P2.4 安全能力保持不变。
