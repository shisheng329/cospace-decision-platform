# Data Import Boundary

> 用途：说明 Prototype 0.1 中 mock 数据、未来真实模型数据和模拟/评分结果之间的边界。当前文档是导入规范草案，不代表已经接入真实上传系统。

## 当前原则

- DTwin Student Community 仍是内置 mock 模板，数据位于 `data/templates/dtwin-student-community/`。
- 真实模型数据可以在未来接入，但真实模型不会自动让 mock scoring 或 mock simulation 变成真实结果。
- 项目数据必须显式标记数据状态、来源和模拟状态，避免把演示数据误读为真实研究结果。
- Prototype 0.1 暂不接入 Supabase、登录、真实上传、实时协作、高精度 CFD。

## 推荐目录

```text
data/templates/dtwin-student-community/       内置 mock 示例模板
data/templates/<project-id>/                  未来项目模板数据
public/models/mock/                           mock 或占位模型资源
public/models/real/                           未来真实模型资源
public/uploads/                               未来上传资源占位目录
```

当前仓库尚未启用 `public/models/real/` 或 `public/uploads/`；新增真实数据前应先明确数据字段和来源。

## Project 数据状态字段

`Project` 已预留以下字段：

```ts
dataStatus: "mock" | "real" | "mixed"
source: "demo" | "user-upload" | "research-data"
simulationStatus: "mock" | "rule-based" | "external-simulation"
```

推荐含义：

| 字段 | 值 | 含义 |
| --- | --- | --- |
| `dataStatus` | `mock` | 演示数据或占位数据 |
| `dataStatus` | `real` | 已确认来源、单位和许可的真实数据 |
| `dataStatus` | `mixed` | 同时包含真实数据和 mock/占位数据 |
| `source` | `demo` | 内置演示模板 |
| `source` | `user-upload` | 用户上传数据 |
| `source` | `research-data` | 研究或项目资料整理数据 |
| `simulationStatus` | `mock` | 规则演示或占位反馈 |
| `simulationStatus` | `rule-based` | 明确的规则模型计算结果 |
| `simulationStatus` | `external-simulation` | 外部仿真系统输出结果 |

## 未来真实模型数据最低要求

导入真实模型前至少确认：

- 项目 ID、模板 ID 和版本号。
- 数据来源、许可和采集时间。
- 坐标系、单位和缩放比例。
- 模型文件路径、预览图路径和可访问性。
- `SpaceUnit` footprint、height、metrics、simulationGeometry 的单位一致。
- 哪些字段来自真实数据，哪些仍是 mock 或人工补充。

## 禁止混淆

- 不得把 mock score 写成真实评分。
- 不得把 mock simulation layer 写成真实 CFD 或真实环境模拟。
- 不得把占位 `.glb` 或 placeholder SVG 写成真实模型。
- 如果真实模型和 mock 评分同时存在，项目必须标记为 `dataStatus: "mixed"` 或在 UI 中明确说明。
