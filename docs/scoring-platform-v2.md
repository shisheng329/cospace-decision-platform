# CoSpace platform_v2 评分系统

## 1. 配置来源与可追溯性

- 唯一配置源：`data/source/dtwin/20260730-DTwin真实数据模板_platform_v2参数已补全.xlsx`
- SHA-256：`92c29aa5d4a4eda421e5c4b436ab514168252c3cd0ca230965c6a159fea9ebc3`
- 公式版本：`platform_v2`
- 规则版本：`2.0.0-platform-v2`
- 浏览器不解析 Excel，只读取 `data/templates/dtwin-student-community/` 下的确定性 JSON。
- `scripts/dtwin/import-platform-v2.mjs` 在内存中规范化 OOXML 命名空间；不会修改源 Excel。Manifest 不含导入时间，同一源文件重复导入必须产生相同结果。

当前导入审计量：5 个维度、12 项指标、67 个参数、11 个 Base Unit、11 个 Space Unit、23 个 composition 实例、66 个禁放格。P1 运行时生成 3 个场地图层；用户主动创建的 VisibilityProbe 作为独立分析结果按需生成。

## 2. 计算架构

`buildEvaluationContext(project, layout)` 每个方案修订只构建一次。所有已放置 Space Unit 先按 composition 展开为 Base Unit 实例，再统一计算面积、需求、服务点、入口、通行端口、路径图和环境输入。Space Unit 聚合字段不会与 Base Unit 重复计数，碰撞和评分均不读取 GLB 三角面。

`evaluateLayoutBundle(context, ruleSet, targets, revision)` 共享一次路径与环境计算，并同时返回：

- `evaluationResult`：五维十二指标、原始值、状态、输入、warning 和综合分。
- `environmentLayers`：绿化与日照标量网格、通风向量网格和全场可视性网格。Studio 确认视点后以该视点的 2D 视线扇形替换同名可视性图层。

Studio 对布局变化采用约 150ms 防抖和递增 run id；过期任务不能覆盖新布局结果。`public-space` 与 `circulation` 只提供总体评分，不生成空间矩阵。所有空间结果携带 provenance、精度说明和确定性声明。

## 3. 面积与实例口径

- 有效建设面积：非禁放格数量 × 单格面积。本项目为 168 格 × 144m²。
- 占地面积：所有已放置 Space Unit footprint 的网格并集 × 单格面积。
- 建筑占地：展开后的建筑 Base Unit 占格并集 × 单格面积。
- 建筑面积：展开后的 Base Unit `evaluation.floorAreaM2` 求和。
- 绿化面积：各 Base Unit `siteAreaM2 × greenRatio` 求和，并限制在对应 Base Unit 场地面积内。
- 公共开放面积：各 Base Unit `siteAreaM2 × publicRatio` 求和，并限制在对应 Base Unit 场地面积内。
- 需求、服务、活动容量、文化符号和 A-F 建筑类型均从展开后的 Base Unit 实例生成。

## 4. 五维十二指标

### 功能合理性，维度权重 0.462

- S11 功能覆盖率，权重 0.817，`functional_coverage_v2`：将六类实际需求归一化，与目标分布计算 SSE；分数为 `100 × clamp(1 - SSE / 理论最大 SSE)`。参数：`fc_expected_learning/living/health/social/commercial/innovation`、`fc_sse_max`（导入校验参考）。
- S12 服务可达性，权重 0.183，`service_accessibility_v2`：需求入口到同类服务入口使用四邻接网格最短路径。小于等于完整距离得 1，完整距离到最大距离线性衰减，超出或不可达为 0，再按需求量和类别权重汇总。参数：`sa_weight_*`、`sa_full_distance_m`、`sa_max_distance_m`、`sa_path_mode`。

### 空间效率评估，维度权重 0.258

- S21 空间利用率，权重 0.818，`space_utilization_v2`：覆盖率与容积率分别相对目标归一化后加权。参数：`su_coverage_target`、`su_far_target`、`su_coverage_weight`、`su_far_weight`。
- S22 动线交叉率，权重 0.182，`circulation_crossing_v2`：复用 S12 的路径，按路径对统计内部交叉、同向重叠和反向重叠；每对冲突贡献上限为 1，分数为 `100 × (1 - conflictRatio)`。参数：`cc_endpoint_tolerance_m`、`cc_overlap_weight`、`cc_opposite_weight`。

### 社会互动性，维度权重 0.146

- S31 公共开放空间比例，权重 0.807，`public_space_ratio_v2`：公共开放面积 / 占地面积，相对目标比例按绝对偏差评分。参数：`po_target_ratio`、`po_denominator`。
- S32 社区活动承载力，权重 0.193，`activity_capacity_v2`：按 Excel 档位统计活动容量分布，与目标分布计算归一化 SSE。参数：`ac_expected_le50/50_100/100_200/ge200`、`ac_sse_max`、`ac_bin_edges`。

### 环境品质评估，维度权重 0.093

- S41 绿化率，权重 0.504，`green_ratio_v2`：绿化面积 / 占地面积，使用 Excel 的分段线性阈值和分值。参数：`gr_low`、`gr_mid`、`gr_high`、`gr_score_low`、`gr_score_mid`、`gr_score_high`。
- S42 日照条件，权重 0.286，`sunlight_v2`：按配置日期、时段和步长计算确定性太阳位置，在网格采样点对建筑高度图进行遮挡射线判断，按目标日照小时评分。参数：`sl_eval_month_day`、`sl_start_time`、`sl_end_time`、`sl_step_minutes`、`sl_target_hours`、`sl_sample_spacing_m`、`sl_sample_height_m`、`sl_occlusion_mode`、`sl_longitude`、`sl_latitude`、`sl_timezone`。状态为 `estimated`，不是 Ladybug 仿真。
  - `sunlight-interval-v1` 从每个时间段的起点采样，按该段实际分钟数累计，截止时刻不再单独计时。09:00 至 15:00、步长 30 分钟时，无遮挡上限为 6 小时。若截止时间为 14:45，末段只计 15 分钟，上限为 5.75 小时。
  - 新评价的 `calculationRevision` 记录此口径。缺少该字段的历史快照保留原值。跨口径对比仅展示布局，重新保存可获得同口径新版本。规则权重和原始参数未变。
- S43 通风条件，权重 0.139，`wind_v2`：按配置风向和权重计算上风向遮挡与贯通走廊潜力，再加权汇总。参数：`wd_directions`、`wd_direction_weights`、`wd_blockage_weight`、`wd_corridor_weight`、`wd_analysis_height_m`、`wd_method`。状态为 `estimated`，不是 CFD 结果。
- S44 视觉通透性，权重 0.072，`visual_permeability_v2`：从公共、路径和景观网格发射固定数量的确定性水平射线；建筑终止射线，景观按通透率衰减。参数：`vp_ray_count`、`vp_max_distance_m`、`vp_observer_height_m`、`vp_viewpoint_source`、`vp_landscape_field`。这是 Platform v2 的场地级评分，不是用户创建的 VisibilityProbe。`visibility_probe_v1` 使用用户指定的位置、眼高、朝向、视场角和最大距离执行确定性 2D 简化包络射线采样；坐标为 X 向东、Z 向南，heading 从正北顺时针增加。该结果不是法规级、测绘级或 GLB 三角面级分析。

环境维度 Excel 权重和为 1.001，聚合时按实际权重和自动归一化，不改写源权重。

### 美学与文化适配性，维度权重 0.041

- S51 建筑形式丰富度，权重 0.823，`form_diversity_v2`：对展开后的 A-F 建筑 Base Unit 数量计算 Shannon entropy，并除以 `ln(typeCount)` 归一化。景观不计入。参数：`fd_type_count`、`fd_basis`。
- S52 校园文化符号密度，权重 0.177，`culture_symbol_density_v2`：文化符号数 / 有效建设面积，换算为每公顷后相对目标封顶评分。参数：`cs_target_per_ha`、`cs_area_divisor`。

## 5. 缺失与状态策略

指标状态为 `complete`、`estimated`、`incomplete` 或 `invalid`。分数始终限制在 0–100，计算过程不提前取整。

只要任一必需指标不可计算：

1. 该指标分数为 `null`，并返回具体 warning。
2. 所属维度分数为 `null`。
3. 正式综合分为 `null`。
4. UI 显示 `--` 和缺失原因，不把缺失值显示成 0，也不排除缺失项后重算伪综合分。

## 6. 方案保存与历史兼容

新方案写入 `evaluationResult` 和 `environmentLayers`。旧字段 `scoreResult`、`simulationResult` 仅保留类型与读取兼容，新保存流程不再写入。

旧版 Mock 方案在 Gallery 中不展示旧分数；进入 Studio 后，仅恢复兼容的 placement，并使用当前项目、当前规则和当前参数重新计算。项目或 Space Unit 版本不兼容的条目不会被伪造为有效结果。

## 7. 基准与性能

2026-07-30 在 Node 22.23.1 的 Vitest 单次运行记录：

| 基准方案 | Context | Evaluation | 完成指标 | 综合分 |
|---|---:|---:|---:|---:|
| 空方案 | 1.50ms | 4.33ms | 4/12 | null |
| 单一模块 | 1.82ms | 1.87ms | 9/12 | null |
| 完整组合 | 1.90ms | 75.31ms | 12/12 | 66.77587294243473 |

这些数字用于发现回归，不是跨设备性能承诺。在 17 个测试文件并行运行时，完整组合评估观测到约 110.89ms。测试上限为 context 500ms、完整评估 1000ms；Studio 额外使用约 150ms 防抖防止拖动期间堆积任务。

## 8. 未来替换接口

高精度环境分析应替换 `engines/environment-engine/` 中对应计算器，但保持 `EvaluationContext` 输入和 `IndicatorResult` / `SpatialAnalysisResult` 判别联合输出：

- Ladybug 替换 `sunlight_v2` 的简化太阳遮挡模型。
- CFD 或经过校准的代理模型替换 `wind_v2`。
- 更完整的场地级视域/空间句法模型替换 `visual_permeability_v2`。`P4` 复用 `VisibilityProbe`、`VisibilityRayResult`、heading 和网格/世界坐标约定。

替换后必须保留公式版本、参数来源、状态、warning 和图层可追溯性；不得静默把简化结果标记为高精度仿真。
