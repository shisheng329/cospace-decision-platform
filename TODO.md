# CoSpace Decision Platform TODO

> 用途：记录当前项目状态、后续任务、待确认事项和风险。优先级分为高 / 中 / 低。

## 当前主线（2026-12-13）

| 阶段 | 完成条件 | 状态 |
| --- | --- | --- |
| P3 单人决策 T8 | 会话仓储逐字段校验，跨用户、项目和方案隔离，刷新不恢复对话 | 已接入，见 [仓储测试](tests/agent-repository.test.ts) |
| P3 T9 和单人稳定性 | A–K、P2.4 回归、质量检查、独立构建和人工试用 | 640 个 Vitest 测试、42 个浏览器场景与构建均通过，待人工复测旋转后追问、切换指标、追加限制与保存后继续审阅。见 [验收清单](docs/solo-design-acceptance.md) |
| P4 三维视点 | 人工验收 P3 后单独立项，验证与现有 2D 视点及版本快照一致 | 尚未启动 |
| 多人协作 | 单人流程通过后再确认身份、并发、存储和权限模型 | 暂缓 |

本轮跟踪 [P3 任务](openspec/changes/p3-personal-spatial-decision-agent-core/tasks.md) 和 [单人流程稳定性](openspec/changes/stabilize-solo-design-decisions/tasks.md)。保留本地工作区，人工验收前不归档、合并或推送。

## 早期原型记录

以下表格保留早期开发决策。已落地的首页、左侧图层、平台评分和 npm 工具链以当前主线和项目上下文为准。

### 已完成

| 任务 | 当前状态 | 涉及文件 | 优先级 | 是否需要确认 |
| --- | --- | --- | --- | --- |
| 创建 Next.js 项目结构 | 已完成 | `app/`, `package.json`, `tsconfig.json`, `tailwind.config.ts` | 高 | 否 |
| 定义核心领域类型 | 已完成 | `domain/types.ts` | 高 | 否 |
| 导入 DTwin mixed research-data 与 GLB/PNG 资产 | 已完成；评分和模拟仍为 mock | data/templates/dtwin-student-community/, public/assets/dtwin/ | 高 | 否 |
| 实现 JSON repositories | 已完成 | `repositories/json/` | 高 | 否 |
| 实现 localStorage repository | 已完成，并已增加坏 JSON 防护 | `repositories/local-storage/LocalStorageDesignRepository.ts` | 高 | 否 |
| 实现 geometry engine | 已完成初版 | `engines/geometry-engine/index.ts` | 高 | 否 |
| 实现 formula/scoring/simulation engines | 已完成 mock 初版 | `engines/formula-engine/`, `engines/scoring-engine/`, `engines/simulation-engine/` | 高 | 否 |
| 首页、模板库、项目列表、项目首页 | 已完成初版 | `features/home/`, `features/templates/`, `features/projects/`, `features/project-home/` | 高 | 否 |
| Studio 三栏界面 | 已完成初版，并已压缩 ProjectNav 高度 | `features/studio/`, `components/layout/ProjectNav.tsx` | 高 | 否 |
| Gallery、Unit Builder、规则/模拟、成员与设置等页面 | 已完成初版；Unit Builder 可本地保存组合草稿 | 相关 features/ 与 app/projects/[projectId]/ | 中 | 否 |
| 项目延续开发文档整理 | 已完成 | `PROJECT_CONTEXT.md`, `TODO.md`, `README.md`, `开发记录.md` | 高 | 否 |
| 移出 `wendang/` 参考资料 | 已完成；当前源码树不再包含 `wendang/` | 根目录 | 高 | 否 |
| 增加 lint 和测试脚本 | 已完成 | `package.json`, `eslint.config.mjs`, `vitest.config.ts` | 高 | 否 |
| 建立最小单元测试集 | 已完成初版 | `tests/*.test.ts` | 高 | 否 |
| 梳理 mock / real 数据边界 | 已完成初版 | `domain/types.ts`, `data/templates/.../project.json`, `docs/data-import.md` | 高 | 否 |
| Studio 图层和 UnitTooltip 小修 | 已完成初版 | `LayerPanel.tsx`, `UnitTooltip.tsx` | 中 | 否 |
| OpenSpec 平台基线 | 已完成；后续变更采用 proposal → apply → archive | openspec/, AGENTS.md | 高 | 否 |

### 正在进行

| 任务 | 当前状态 | 涉及文件 | 优先级 | 是否需要确认 |
| --- | --- | --- | --- | --- |
| 构建问题诊断 | 已完成；Node 22.23.1 fresh install 后 SWC 可加载，`npm run build` 通过 | `node_modules/`, `package-lock.json` | 高 | 否 |
| UI/i18n 问题整理 | 已做小范围中文化；完整 i18n 未实现 | `components/layout/AppShell.tsx`, 多个 `features/` 页面 | 中 | 是 |
| 代码质量审查 | 已补最小质量门，尚未做系统性重构 | 全项目 | 中 | 否 |
| Fallow 审计链路 | 已确认可运行；受限执行环境需允许临时 worktree | .fallowrc.json, Git 临时目录 | 中 | 否 |

### 待完成

| 任务 | 当前状态 | 涉及文件 | 优先级 | 是否需要确认 |
| --- | --- | --- | --- | --- |
| 在 Node LTS 下验证 `npm run build` | 已完成；portable Node 22.23.1 下通过 | 环境、`node_modules/`, `package-lock.json` | 高 | 否 |
| 完善中英文切换 | 未完成；当前有入口但不是完整 i18n | `components/layout/AppShell.tsx`, 页面文案 | 高 | 是 |
| 优化首页信息结构 | 已提供首次设计与继续编辑入口 | `features/home/HomePage.tsx` | 中 | 是 |
| 调整 Studio 左侧栏和图层开关位置 | 左侧已提供单元库与图层控制 | `features/studio/StudioLayout.tsx`, `LayerPanel.tsx` | 中 | 是 |
| 完善真实公式与模拟规则 | DTwin 使用 platform_v2。高精度仿真另议 | `engines/scoring-engine/`, `engines/simulation-engine/`, `data/templates/` | 中 | 是 |
| 扩展测试覆盖 | 已增加浏览器、组件、接口、引擎和仓储测试 | `tests/`, `engines/`, `repositories/` | 中 | 否 |

### 需要我确认

| 事项 | 当前状态 | 涉及文件 | 优先级 | 是否需要确认 |
| --- | --- | --- | --- | --- |
| 首页右侧到底放功能介绍还是内置模板 | 待确认 | `features/home/HomePage.tsx` | 中 | 是 |
| 中英文切换的默认语言和切换方式 | 待确认 | 全局 UI 文案 | 高 | 是 |
| 图层开关是否移到左侧 SpaceUnit 库下方 | 待确认 | `features/studio/StudioLayout.tsx`, `LayerPanel.tsx` | 中 | 是 |
| Unit Builder 下一阶段是否扩展为完整编辑器 | 当前可保存基础组合草稿 | features/unit-builder/UnitBuilderPage.tsx | 中 | 是 |
| 是否继续使用 npm，还是切换 pnpm | 仓库明确使用 npm | `package.json`, `package-lock.json` | 中 | 是 |
| 是否接入后端、登录、Supabase 或真实上传 | Prototype 0.1 暂不接入，后续需确认 | 全项目 | 低 | 是 |

### 可能存在问题或风险

| 风险 | 当前状态 | 涉及文件 | 优先级 | 是否需要确认 |
| --- | --- | --- | --- | --- |
| `npm run build` 卡在 Next SWC 原生模块加载 | 已修复；根因是本地 SWC 二进制安装产物损坏或不完整 | `node_modules/@next/swc-win32-x64-msvc/next-swc.win32-x64-msvc.node` | 高 | 否 |
| mock scoring/simulation 容易被误解为真实结果 | 已增加数据状态字段和导入边界文档，仍需持续标记 | `engines/`, `data/templates/`, UI 文案 | 高 | 否 |
| 3D GLB 预览不等于真实仿真 | 已显示模型导入与 mock 分析的边界 | features/studio/Viewport/Viewport3D.tsx | 中 | 否 |
| 导入资产的来源与许可追溯 | 当前仅标为 research-data，仍需补充来源清单 | public/assets/dtwin/, 数据文档 | 高 | 是 |

### 后续优化建议

| 建议 | 当前状态 | 涉及文件 | 优先级 | 是否需要确认 |
| --- | --- | --- | --- | --- |
| 在 Node 22.23.1 下重新安装并验证 build | 已完成 | 环境、`node_modules/` | 高 | 否 |
| 明确 i18n 方案 | 待确认 | 全局 UI 文案 | 高 | 是 |
| 把 mock、TODO、placeholder 标记统一 | 进行中 | 全项目 | 中 | 否 |
| 梳理 UI 组件复用边界 | 待做 | `components/`, `features/` | 中 | 否 |
| 将参考资料和正式源码边界制度化 | 已开始；`wendang/` 已移出，`docs/data-import.md` 已新增 | 文档、目录规范 | 高 | 否 |
| 用 OpenSpec 约束后续变更 | 已建立基线；每项新功能须单独创建 change | openspec/ | 高 | 否 |

