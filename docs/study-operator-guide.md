# CoSpace 形成性研究操作手册

本手册用于 `PILOT1`、`P1`、`P2`、`P3`。被试通过远程控制软件操作研究者电脑；研究服务器只监听 `127.0.0.1`，被试不直接访问网页地址。

## 一、首次配置

在项目根目录的 `.env.local` 中加入以下三行。不要把该文件提交到 Git。

```text
COSPACE_STUDY_MODE=1
COSPACE_STUDY_DATA_DIR=F:\课题组\01_论文\06-cospace\study-data
COSPACE_STUDY_RELEASE_ID=ICHEC2026-study-v1
```

使用项目要求的 Node.js 22.23.1，在项目根目录启动：

```text
npm run dev:study
```

浏览器打开：

```text
http://127.0.0.1:3000/projects/dtwin-student-community/studio?study=1
```

看到左下角 `CoSpace Study Mode` 才表示研究模式已启用。普通 Studio 地址不会显示研究控制面板。P1/P2/P3之间不需要关闭或重启服务器。

## 二、PILOT1前制作并锁定基线

1. 在 Studio 中制作一个“可评估半成品”，至少包含建筑和景观两类单元，并保留明显可改善空间。
2. 等待右侧评价完成；研究面板必须显示 `12/12指标完成`。
3. 确认没有正在运行的 Agent 请求，也没有待审查 Candidate。
4. 点击 `锁定当前布局为基线`。
5. 在“研究基线”下拉框确认出现新基线及其八位哈希前缀。
6. 此后正式场次只从该基线克隆，不再临时修改起始方案。

锁定基线的成果是 `study-data\baselines\baseline-<hash>.json`。相同内容重复锁定会得到相同哈希和同一基线编号。

## 三、每位参与者开始前

1. 关闭可能显示上一位参与者姓名、聊天或录屏的窗口；不需要退出开发服务器。
2. 确认远程控制、屏幕录制、录音和网络正常。
3. 在系统外完成知情同意，说明录屏、录音、行为日志、匿名用途、退出和撤回方式。
4. 提醒被试不要在 Agent 中输入姓名、学号、电话等身份信息。
5. 在研究面板输入 `PILOT1`、`P1`、`P2` 或 `P3`，勾选“已在系统外取得知情同意”。
6. 选择冻结基线，点击 `一键准备新被试`。
7. 系统会创建独立 Design，清空上一场的聊天、Candidate、选择、Undo/Redo和临时界面状态，并重新打开 Studio。
8. 记录录屏文件名，例如 `P1_screen_2026-08-23.mp4`，然后开始录制。

正式 `P1/P2/P3` 开始前，系统会检查 Git commit、已跟踪工作区是否干净，以及 `studyReleaseId` 是否已配置。检查不通过时，系统会拒绝创建正式场次；`PILOT*`允许在开发中的脏工作区运行。

## 四、按面板完成一场实验

### 1. Introduction

照读 [Study Protocol v1.0](./study-protocol-v1.md) 的统一开场。只介绍基本操作位置，不说明哪个方案更好或怎样提问最容易成功。

选择本阶段结束原因后，点击进入 `人工探索`。

### 2. Manual exploration

照读 Manual 任务，最长15分钟。此阶段助手输入会自动禁用。

系统自动记录：

- 添加、移动、旋转、删除、复制、锁定、Undo、Redo；
- 成功操作和失败尝试；
- 操作对象、前后位置、transaction和revision；
- 评分面板、指标详情和环境图层的打开与活动查看时间；
- 页面失焦和恢复。

参与者提前完成或到时后，选择真实 `endReason`，点击进入 `AI辅助`。系统自动保存 `manual-end.json`。

### 3. AI-assisted exploration

照读 AI-assisted 任务，最长20分钟。要求参与者至少自主提交一次目标，但不规定次数，也不强制接受建议。

系统自动记录：

- 用户原始输入和界面可见回复；
- turn、request、解释目标、证据引用、proposal和Candidate的连接；
- Candidate生成、详情查看、预览、接受、拒绝、放弃和失效；
- 接受后的一般人工修改；
- 是否再次修改Candidate直接影响的同一placement。

Agent没有响应、只要求澄清或没有可行Candidate时照常保留，不要刷新后重做成“成功案例”。阶段结束后进入 `审查与修正`，系统自动保存 `assistant-end.json`。

### 4. Review and revision

照读 Review 任务，最长5分钟。被试可人工修改、追问、拒绝剩余建议或直接结束。

在研究面板选择真实结束原因，点击 `结束并保存正式数据`。系统会临时锁定布局，等待评价稳定，保存最终快照和完成事件，并确认浏览器待发送队列为0。JSONL与快照是权威数据；CSV和ZIP从权威数据派生。

### 5. Likert和访谈

停止界面操作后，使用 Protocol 中冻结的五项Likert和九个访谈问题。S3、S4允许 `N/A`，不得改记为3。量表和访谈可以用外部表格或纸笔记录，文件名只使用匿名编号。

### 6. 核对和分类

先检查录屏、录音、日志是否齐全，再在面板设置：

- `valid`：协议和数据完整；
- `protocol_deviation`：仍可分析但存在可披露偏差；
- `invalid`：错误基线、严重数据丢失等；
- `withdrawn`：参与者撤回。

如需写原因，先在备注框填写，再点击分类按钮。只有面板显示 `Quality: pass` 和 `Study Integrity: pass` 时才能选择 `valid`。主按钮下载完整ZIP，次按钮下载单JSON备份；磁盘目录中的 `events.jsonl` 仍是唯一权威行为数据。

完成核对和导出后点击 `返回并准备下一位被试`，即可回到基线与匿名编号界面；服务器无需重启。

## 五、实验中何时手工记录

系统日志能回答“发生了什么”，所以不需要研究者逐次抄录有效操作。以下内容仍需手工或通过录屏记录：

- 参与者为什么查看某项证据；
- 是否真正理解评分或风险；
- 接受、拒绝、迟疑和放弃的理由；
- 研究者说了什么；
- 远程控制卡顿、电话等情境。

看到关键迟疑、表述或异常时，在备注框写一句话并点击 `Bookmark`。如果研究者提供流程复述、界面帮助或技术处理，必须选择类型并点击 `记录研究者介入`。

## 六、日志位置与一场实验的成果

每场目录格式：

```text
F:\课题组\01_论文\06-cospace\study-data\P1_<date>_<session-id>\
```

完成后至少应有：

```text
session.json
events.jsonl
summary.json
timeline.csv
agent-interactions.csv
interaction-traces.csv
export.zip
snapshots\baseline.json
snapshots\manual-end.json
snapshots\assistant-end.json
snapshots\final.json
```

理想成果是一条可以程序化重建、又能与录屏和访谈对齐的链：

```text
Goal → Evidence → Candidate → Inspection → Accept/Reject/Abandon
→ Manual revision or no revision → Participant explanation
```

## 七、故障处理

- 页面刷新：不要创建新场次。系统会生成新的 `clientRunId`，从浏览器本地待发送队列恢复并去重。
- 页面或窗口失焦：计时自动暂停；回到页面后恢复。
- Agent失败：记录技术故障或Bookmark，继续允许的流程，不删除失败事件。
- 日志暂时发送失败：面板会显示“待发送”数量；保持服务器运行并等待重试。结束前应回到0。
- 多标签页：同一会话只允许一个写入标签页；出现占用提示时关闭重复标签页。
- 严重故障：选择 `technical_failure` 结束，保留原始数据，并在核对后分类为 `protocol_deviation` 或 `invalid`。

## 八、PILOT1通过门槛

完整走完 Introduction → Manual → AI-assisted → Review → Likert → Interview → Classification。随后确认：

1. 录屏时间能和 `clientTimestamp/sessionElapsedMs` 及 Bookmark 对齐；
2. `events.jsonl`包含空间操作、证据、Agent和Candidate关键事件；
3. 刷新或一次模拟Agent失败后仍不丢事件；
4. `interaction-traces.csv`能串起至少一条真实链，或如实呈现Agent失败；
5. 四个快照齐全；
6. 任务脚本没有明显歧义；
7. `pendingCount`归零，Quality与Study Integrity均为pass，ZIP可打开且包含六个根文件和四个Snapshot；
8. 3D操作顺畅，浏览器控制台没有React状态更新错误。

PILOT1是基础设施压力测试，应故意覆盖：成功与失败布局操作、Evidence查看、失焦恢复、刷新、成功Agent请求、Candidate替换、Preview/详情、接受、同对象人工修改、拒绝或放弃、Bookmark、Intervention、Review、Complete和ZIP/JSON导出。通过后再做一次不故意制造错误的短时自然操作检查；两者都不进入正式研究数据。

PILOT发现问题后可以修正。P1开始后应冻结基线、Protocol、`studyReleaseId`和Agent配置。

## 九、PILOT12：P1前的助理行为短验证

PILOT11发现问题后，助理行为已修正并全部通过自动化检查（54个测试文件、314项测试、类型检查、Lint和独立生产构建）。P1开始前，用一段不进入正式数据的 `PILOT12` 场次，在真实界面顺序验证四个场景，确认与研究贡献直接相关的行为：

1. **解释不被劫持**：提问“为什么布局分数降低了？”（或“为什么这么布局？”），确认回复是原因说明而不是“某某指标是什么”的定义；再问两次同一指标的定义，第二次应明确表示“与上一次说明相同”。
2. **区域保真**：说“提高西南区域绿化”（或指定一个命名区域），确认所有方案只作用于该区域内的单元；再对同一布局说“把 A1 挪一下”（无区域），确认搜索覆盖整张画布而非只在前几行。
3. **数据驱动优先区域**：说“整体提升绿化，没想好放哪”，确认回复说明优先考察了哪个方向（如“优先考察东侧”）并给出均值依据，且推荐方案落在该区域。
4. **零方案可见性**：构造一个现有单元无法改善的目标（如中央区域拥挤但全部单元已锁定），确认时间线出现“本地规划结果：当前目标尚未形成可执行方案”，并附“先说明最想改善的区域”的下一步提示；在日志中确认存在 `assistant.plan_outcome` 事件。

四个场景完成后核对：

- 面板显示 `Quality: pass` 且 `Study Integrity: pass`；
- `pendingCount` 归零，导出ZIP并抽查 `assistant.plan_outcome`、`assistant.proposal_ready`、Candidate事件齐备；
- `events.jsonl` 中没有修复前的失败形态（无区域目标却生成无关旋转、0方案却只有“生成失败”等）。

只有该场次导出审计通过后，才能开始正式 P1。P1/P2/P3 期间不得修改行为代码；确需修改时重新走一遍 PILOT12 并另建场次验证。
