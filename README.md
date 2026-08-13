# CoSpace Decision Platform Prototype 0.1

CoSpace Decision Platform 是一个面向参与式空间决策的可配置前端原型。平台围绕 `Project` 组织数据和流程，支持从模板创建项目、配置空间单元、在 Studio 中摆放方案、查看 mock 评分与 mock 模拟反馈，并将方案保存到浏览器本地。

当前版本是 Prototype 0.1。DTwin Student Community 是第一个内置 mixed research-data 模板，不是平台唯一支持场景。

## 项目功能

- 模板库：展示内置项目模板和空白模板占位。
- 项目管理：展示内置 mock 项目和项目入口。
- Studio 共创工作台：在网格上摆放 `SpaceUnit`，查看放置状态。
- 空间单元库：按类别和关键词浏览可用 `SpaceUnit`。
- 放置校验：检查越界、阻塞格、碰撞和项目数量限制。
- 评分反馈：基于 mock scoring engine 生成五维评分结果。
- 模拟图层反馈：基于 mock simulation engine 生成图层分数。
- 方案保存：填写昵称后保存到 `localStorage`。
- 方案库：读取浏览器本地保存的方案。
- Unit Builder、评分规则、模拟规则、成员与设置页面：当前为初版；Unit Builder 可在浏览器本地保存基础单元组合草稿。

## 技术栈

- Next.js
- React
- TypeScript
- Tailwind CSS
- Zustand
- Recharts
- lucide-react
- Three.js GLB 模型预览
- JSON mixed research-data 与 mock 规则数据
- localStorage
- npm

## 本地运行方式

当前项目使用 npm。

```bash
npm install
npm run dev
```

打开：

```text
http://localhost:3000
```

常用命令：

```bash
npm run dev
npm run typecheck
npm run lint
npm test
npm run build
```

说明：

- `npm run typecheck` 执行 `tsc --noEmit --incremental false`。
- `npm run lint` 使用 ESLint flat config 检查正式源码。
- `npm test` 先执行 typecheck，再执行 Vitest 单元测试。
- `npm run build` 必须使用硬超时验证；如卡在 Next SWC production build 阶段，不要长时间等待。
- 当前已使用 portable Node 22.23.1 完成 fresh install 和 production build 验证；`.node-version` 固定为 `22.23.1`。

## Node 22 构建环境

当前推荐使用 Node 22.23.1。若不修改全局 Node，可使用 portable Node：

```powershell
$env:PATH = "C:\tmp\codex-node-22\node-v22.23.1-win-x64;$env:PATH"
node -v
npm install --include=optional
npm run build
```

如果再次出现 `next-swc.win32-x64-msvc.node is not a valid Win32 application`，优先清理并重新安装 `node_modules`，不要长时间等待 build。

## 主要路由

- `/`
- `/templates`
- `/projects`
- `/projects/new`
- `/projects/dtwin-student-community`
- `/projects/dtwin-student-community/studio`
- `/projects/dtwin-student-community/units`
- `/projects/dtwin-student-community/builder`
- `/projects/dtwin-student-community/rules`
- `/projects/dtwin-student-community/sim`
- `/projects/dtwin-student-community/gallery`
- `/projects/dtwin-student-community/members`
- `/projects/dtwin-student-community/settings`
- `/design/[designId]`
- `/docs`

## 项目目录结构

```text
app/                    Next.js App Router 路由入口
components/             共享布局和 UI 组件
data/templates/         内置 mock 项目模板数据
docs/                   设计系统、交互说明、部署说明
domain/                 核心 TypeScript 类型
engines/                geometry、formula、scoring、simulation 逻辑
features/               页面级功能模块
public/placeholders/    占位图片和 SVG
repositories/           JSON 和 localStorage 数据访问层
tests/                  测试说明，正式测试待补充
docs/data-import.md      未来真实数据导入边界说明
```

## 核心概念

- `Project`：平台核心对象，包含场地、网格、空间单元、规则、参与配置和方案。
- `ProjectTemplate`：项目模板元信息。
- `BaseUnit`：基础空间单元。
- `SpaceUnit`：Studio 中可摆放的空间单元。
- `PlacedSpaceUnit`：已经放在网格上的空间单元实例。
- `DesignLayout`：用户保存的方案。
- `ScoringRuleSet`：评分规则集。
- `SimulationRuleSet`：模拟规则集。

## 数据边界

所有 DTwin 内置数据位于：

```text
data/templates/dtwin-student-community/
```

项目、场地、网格、空间单元与 public/assets/dtwin/ 中的 GLB/PNG 均为导入的 research-data，因此项目声明为 mixed / research-data。评分和模拟规则仍为 mock，不能当作真实设计、真实调查或真实仿真结果。数据导入边界见 docs/data-import.md。

## OpenSpec 工作流

openspec/ 保存平台基线和未来变更规格。对于新功能、明显行为变更或跨层重构，先使用 /opsx:explore 澄清，再使用 /opsx:propose <change-id> 创建规格、设计和任务；实现并验证后使用 /opsx:archive 归档。既有仓库规则仍以 AGENTS.md 为准。

Prototype 0.1 暂不包含：

- Supabase
- 登录
- 真实上传
- 实时协作
- Docker
- 高精度 CFD

## 当前开发状态

Prototype 0.1 已形成可读的模块化前端结构，主要页面、Studio 工作流、mock 数据、repository 层和 engine 层已经具备初版实现。

当前仍存在以下已知问题：

- `npm run build` 曾卡在 Next SWC 原生模块加载，根因是本地 `@next/swc-win32-x64-msvc` 二进制安装产物损坏或不完整；已通过 Node 22.23.1 fresh install 修复并验证 build。
- `wendang/` 已移出源码目录，`npm run typecheck` 不再被参考原型文件阻断。
- 已建立最小单元测试、lint 脚本和 localStorage 坏 JSON 防护。
- UI 中英文切换入口尚未形成完整 i18n 方案。
- 部分页面仍是占位或 mock 初版。

## 后续计划

- 保持 Node 22.23.1 作为当前推荐构建环境；如重新安装依赖，确保 optional dependencies 正常安装。
- 继续完善中英文切换和 UI 文案一致性。
- 继续优化首页、Studio 左侧栏和图层开关布局。
- 在最小测试集基础上继续增加更多边界测试。
- 在用户确认后，再考虑真实后端、登录、真实上传和更高精度模拟。

## GitHub 和 Vercel

部署说明见：

```text
docs/deployment.md
```

初次私有 GitHub 仓库建议命名为：

```text
cospace-decision-platform
```

计划中的基线标签：

```text
prototype-0.1-baseline
```

## 注意事项

- 不要把 mock 数据当成真实数据。
- 不要把评分或模拟算法硬写进 UI 组件。
- 不要让参考资料或原型草稿进入正式构建和类型检查。
- 不要随意改变 `Project` 作为核心抽象的设定。
- 继续开发前建议先阅读 `PROJECT_CONTEXT.md`、`TODO.md` 和 `开发记录.md`。

## Node 与 Next 构建目录保护

- 仓库支持的 Node 版本固定为 `22.23.1`；`package.json` 的声明仅供工具识别，实际检查由 npm scripts 共用的 launcher 强制执行。
- `npm run dev`、`npm run dev:cospace`、`npm run dev:cospace:webpack`、`npm run build` 和 `npm run start` 会争用同一个 Git 外 `.next` ownership lock，禁止 dev/build 并发写入同一构建目录。
- 请通过仓库 npm scripts 启动 Next。直接执行 `next dev` 会绕过版本和 `.next` ownership 检查，属于不支持的开发路径。



