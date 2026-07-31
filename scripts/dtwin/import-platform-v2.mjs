import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import ExcelJS from "exceljs";
import JSZip from "jszip";

const ROOT = process.cwd();
const SOURCE_NAME = "20260730-DTwin真实数据模板_platform_v2参数已补全.xlsx";
const DEFAULT_INPUT = path.join(ROOT, "data", "source", "dtwin", SOURCE_NAME);
const OUTPUT_DIR = path.join(ROOT, "data", "templates", "dtwin-student-community");
const FORMULA_VERSION = "platform_v2";
const SUM_TOLERANCE = 0.002;
const DEMAND_CATEGORIES = ["learning", "living", "health", "social", "commercial", "innovation"];
const ENABLED_LAYER_IDS = new Set(["green-ratio", "sunlight", "wind", "visibility"]);

function args() {
  const values = process.argv.slice(2);
  const inputIndex = values.indexOf("--input");
  return {
    input: inputIndex >= 0 ? path.resolve(values[inputIndex + 1]) : DEFAULT_INPUT,
    validateOnly: values.includes("--validate-only")
  };
}

function fieldId(value) {
  return String(value ?? "").split("/")[0].trim();
}

function cellValue(cell) {
  const value = cell.value;
  if (value && typeof value === "object") {
    if ("result" in value) return value.result;
    if ("text" in value) return value.text;
    if ("richText" in value) return value.richText.map((item) => item.text).join("");
  }
  return value ?? null;
}

function readTable(worksheet, headerRow = 4) {
  const headers = worksheet.getRow(headerRow).values.slice(1).map(fieldId);
  const rows = [];
  for (let rowNumber = headerRow + 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const first = cellValue(row.getCell(1));
    if (first === null || first === "") continue;
    const record = { __row: rowNumber };
    headers.forEach((header, index) => {
      if (header) record[header] = cellValue(row.getCell(index + 1));
    });
    rows.push(record);
  }
  return rows;
}

function string(value, fallback = "") {
  return value === null || value === undefined ? fallback : String(value).trim();
}

function number(value, location) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${location}: expected number, received ${JSON.stringify(value)}`);
  return parsed;
}

function optionalNumber(value, location) {
  if (value === null || value === undefined || value === "") return undefined;
  return number(value, location);
}

function boolean(value, location) {
  if (typeof value === "boolean") return value;
  const normalized = string(value).toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new Error(`${location}: expected boolean, received ${JSON.stringify(value)}`);
}

function pipeStrings(value) {
  if (value === null || value === undefined || value === "") return [];
  return String(value).split("|").map((item) => item.trim()).filter(Boolean);
}

function pipeNumbers(value, location) {
  return pipeStrings(value).map((item, index) => number(item, `${location}[${index}]`));
}

function localized(zh, en) {
  const zhText = string(zh);
  return { zh: zhText, en: string(en, zhText) || zhText };
}

async function loadWorkbook(sourceBytes) {
  const zip = await JSZip.loadAsync(sourceBytes);
  const xmlPaths = Object.keys(zip.files).filter((entryPath) => entryPath.startsWith("xl/") && entryPath.endsWith(".xml"));

  await Promise.all(xmlPaths.map(async (entryPath) => {
    const entry = zip.file(entryPath);
    if (!entry) return;
    const xml = await entry.async("string");
    const normalizedXml = xml
      .replace(/<(\/?)x:/g, "<$1")
      .replace('xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"')
      .replace(/<tableParts[\s\S]*?<\/tableParts>/g, "");
    zip.file(entryPath, normalizedXml);
  }));

  const normalizedBytes = await zip.generateAsync({ type: "nodebuffer" });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(normalizedBytes);
  return workbook;
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertUnique(rows, field, sheet) {
  const values = rows.map((row) => string(row[field]));
  assert(values.every(Boolean), `${sheet}: ${field} contains an empty value`);
  assert(new Set(values).size === values.length, `${sheet}: ${field} contains duplicates`);
}

function assertNearOne(values, label) {
  const total = values.reduce((sum, value) => sum + value, 0);
  assert(Math.abs(total - 1) <= SUM_TOLERANCE, `${label}: sum ${total} is outside tolerance ${SUM_TOLERANCE}`);
}

function parseTargetValue(row) {
  const raw = row.value;
  const normalization = string(row.normalization);
  const unit = string(row.unit);
  if (normalization === "boolean" || unit === "boolean") return boolean(raw, `08_targets row ${row.__row} value`);
  if (unit === "权重列表") return pipeNumbers(raw, `08_targets row ${row.__row} value`);
  if (unit === "enum_list") return pipeStrings(raw);
  if (typeof raw === "number") return raw;
  const numeric = Number(raw);
  return string(raw) !== "" && Number.isFinite(numeric) ? numeric : string(raw);
}

function parseGrid(worksheet) {
  const params = {};
  for (let rowNumber = 5; rowNumber <= 10; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    params[string(cellValue(row.getCell(1)))] = cellValue(row.getCell(2));
  }
  let boundaryHeader = 0;
  for (let rowNumber = 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    if (fieldId(cellValue(worksheet.getRow(rowNumber).getCell(1))) === "display_row") {
      boundaryHeader = rowNumber;
      break;
    }
  }
  assert(boundaryHeader > 0, "02_grid_boundary: blocked-cell header was not found");
  const blockedCells = [];
  for (let rowNumber = boundaryHeader + 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const displayRow = cellValue(row.getCell(1));
    const displayCol = cellValue(row.getCell(2));
    if (displayRow === null || displayCol === null) continue;
    blockedCells.push({
      row: number(displayRow, `02_grid_boundary row ${rowNumber} display_row`) - 1,
      col: number(displayCol, `02_grid_boundary row ${rowNumber} display_col`) - 1
    });
  }
  return {
    id: `dtwin-grid-${params.cols}x${params.rows}`,
    mock: false,
    rows: number(params.rows, "02_grid_boundary rows"),
    cols: number(params.cols, "02_grid_boundary cols"),
    cellSizeM: number(params.cellSizeM, "02_grid_boundary cellSizeM"),
    showCellLabels: boolean(params.showCellLabels, "02_grid_boundary showCellLabels"),
    allowOutOfBoundaryPlacement: boolean(params.allowOutOfBoundaryPlacement, "02_grid_boundary allowOutOfBoundaryPlacement"),
    allowedCells: [],
    blockedCells
  };
}

function buildSite(row) {
  return {
    id: string(row.id),
    mock: false,
    name: localized(row.name_zh, row.name_en),
    description: localized(row.description_zh, ""),
    campus: localized(row.campus, ""),
    location: localized(row.location_zh, ""),
    widthM: number(row.widthM, "01_site widthM"),
    heightM: number(row.heightM, "01_site heightM"),
    areaM2: number(row.areaM2, "01_site areaM2"),
    northAngleDeg: number(row.northAngleDeg, "01_site northAngleDeg"),
    sourceNote: string(row.source_note),
    longitudeGcj02: number(row.longitude_gcj02, "01_site longitude_gcj02"),
    latitudeGcj02: number(row.latitude_gcj02, "01_site latitude_gcj02"),
    longitudeWgs84Approx: number(row.longitude_wgs84_approx, "01_site longitude_wgs84_approx"),
    latitudeWgs84Approx: number(row.latitude_wgs84_approx, "01_site latitude_wgs84_approx"),
    coordinateSystem: string(row.coordinate_system),
    timezone: string(row.timezone),
    utcOffsetHours: number(row.utc_offset_hours, "01_site utc_offset_hours"),
    prevailingWindDirections: pipeStrings(row.prevailing_wind_directions),
    prevailingWindWeights: pipeNumbers(row.prevailing_wind_weights, "01_site prevailing_wind_weights"),
    sunlightEvalMonthDay: string(row.sunlight_eval_month_day),
    sunlightStartTime: string(row.sunlight_start_time),
    sunlightEndTime: string(row.sunlight_end_time),
    sunlightStepMin: number(row.sunlight_step_min, "01_site sunlight_step_min"),
    sunlightTargetHours: number(row.sunlight_target_hours, "01_site sunlight_target_hours"),
    windAnalysisHeightM: number(row.wind_analysis_height_m, "01_site wind_analysis_height_m"),
    visualObserverHeightM: number(row.visual_observer_height_m, "01_site visual_observer_height_m"),
    parameterNote: string(row.site_parameter_note)
  };
}

function buildBaseUnits(rows) {
  return rows.map((row) => {
    const unitId = string(row.base_unit_id);
    const isBuilding = string(row.category) === "building_base";
    const demandShares = Object.fromEntries(DEMAND_CATEGORIES.map((category) => [
      category,
      number(row[`demand_${category}_share`], `05_base_units row ${row.__row} demand_${category}_share`)
    ]));
    const functionShareTotal = [
      row["阅读室"], row["标准化寝室"], row["公共服务"], row["小型医疗"],
      row["自习室休息室"] ?? row["自习室"], row["室内运动室"], row["公共餐饮"],
      row["综合商业"], row["公共活动"]
    ].reduce((sum, value) => sum + (optionalNumber(value, `05_base_units row ${row.__row} function share`) ?? 0), 0);
    return {
      id: unitId,
      mock: false,
      code: string(row.code),
      name: localized(row.name_zh, row.name_en),
      description: localized(row.description_zh, ""),
      category: isBuilding ? "building" : "landscape",
      footprint: {
        w: number(row.footprint_w, `05_base_units row ${row.__row} footprint_w`),
        h: number(row.footprint_h, `05_base_units row ${row.__row} footprint_h`)
      },
      ...(optionalNumber(row.floors, `05_base_units row ${row.__row} floors`) !== undefined
        ? { floors: optionalNumber(row.floors, `05_base_units row ${row.__row} floors`) }
        : {}),
      ...(optionalNumber(row.heightM, `05_base_units row ${row.__row} heightM`) !== undefined
        ? { heightM: optionalNumber(row.heightM, `05_base_units row ${row.__row} heightM`) }
        : {}),
      previewImage: string(row.previewImage),
      visualModel: string(row.modelAssetPath),
      rotatable: boolean(row.rotatable, `05_base_units row ${row.__row} rotatable`),
      canBeUsedAlone: boolean(row.can_be_used_alone, `05_base_units row ${row.__row} can_be_used_alone`),
      canStack: boolean(row.can_stack, `05_base_units row ${row.__row} can_stack`),
      tags: [],
      metrics: {
        siteAreaM2: number(row.siteAreaM2, `05_base_units row ${row.__row} siteAreaM2`),
        ...(isBuilding ? {
          floorAreaM2: optionalNumber(row.floorAreaM2, `05_base_units row ${row.__row} floorAreaM2`) ?? 0,
          functionShareTotal
        } : {}),
        greenRatio: number(row.greenRatio, `05_base_units row ${row.__row} greenRatio`),
        publicRatio: number(row.publicRatio, `05_base_units row ${row.__row} publicRatio`),
        activityCapacity: optionalNumber(row.activityCapacity, `05_base_units row ${row.__row} activityCapacity`) ?? 0,
        readingRatio: optionalNumber(row["阅读室"], `05_base_units row ${row.__row} 阅读室`) ?? 0,
        dormitoryRatio: optionalNumber(row["标准化寝室"], `05_base_units row ${row.__row} 标准化寝室`) ?? 0,
        publicServiceRatio: optionalNumber(row["公共服务"], `05_base_units row ${row.__row} 公共服务`) ?? 0,
        smallMedicalRatio: optionalNumber(row["小型医疗"], `05_base_units row ${row.__row} 小型医疗`) ?? 0,
        studyRestRatio: optionalNumber(row["自习室休息室"] ?? row["自习室"], `05_base_units row ${row.__row} 自习室`) ?? 0,
        indoorSportRatio: optionalNumber(row["室内运动室"], `05_base_units row ${row.__row} 室内运动室`) ?? 0,
        diningRatio: optionalNumber(row["公共餐饮"], `05_base_units row ${row.__row} 公共餐饮`) ?? 0,
        commercialRatio: optionalNumber(row["综合商业"], `05_base_units row ${row.__row} 综合商业`) ?? 0,
        publicActivityRatio: optionalNumber(row["公共活动"], `05_base_units row ${row.__row} 公共活动`) ?? 0,
        campusCulturePoints: number(row["校园文化点"], `05_base_units row ${row.__row} 校园文化点`)
      },
      evaluation: {
        siteAreaM2: number(row.siteAreaM2, `05_base_units row ${row.__row} siteAreaM2`),
        floorAreaM2: optionalNumber(row.floorAreaM2, `05_base_units row ${row.__row} floorAreaM2`),
        greenRatio: number(row.greenRatio, `05_base_units row ${row.__row} greenRatio`),
        publicRatio: number(row.publicRatio, `05_base_units row ${row.__row} publicRatio`),
        activityCapacity: optionalNumber(row.activityCapacity, `05_base_units row ${row.__row} activityCapacity`),
        demandShares,
        serviceTags: pipeStrings(row.service_tags),
        primaryEntranceEdge: string(row.primary_entrance_edge),
        entranceRowOffset: number(row.entrance_row_offset, `05_base_units row ${row.__row} entrance_row_offset`),
        entranceColOffset: number(row.entrance_col_offset, `05_base_units row ${row.__row} entrance_col_offset`),
        circulationPorts: pipeStrings(row.circulation_ports),
        visualPermeability: number(row.visual_permeability, `05_base_units row ${row.__row} visual_permeability`),
        windBlockageFactor: number(row.wind_blockage_factor, `05_base_units row ${row.__row} wind_blockage_factor`),
        culturalSymbolCount: number(row["校园文化点"], `05_base_units row ${row.__row} 校园文化点`),
        modelMinYExpectedM: number(row.model_min_y_expected_m, `05_base_units row ${row.__row} model_min_y_expected_m`),
        defaultForwardAxis: string(row.default_forward_axis),
        parameterStatusNote: string(row.parameter_status_note)
      }
    };
  });
}

function buildSpaceUnits(rows, shapeRows, compositionRows, baseUnits) {
  const shapes = Map.groupBy(shapeRows, (row) => string(row.space_unit_id));
  const compositions = Map.groupBy(compositionRows, (row) => string(row.space_unit_id));
  return rows.map((row) => {
    const unitId = string(row.space_unit_id);
    const isBuilding = string(row.category) === "building_space_unit";
    const componentRows = compositions.get(unitId) ?? [];
    const componentUnits = componentRows.map((component) => {
      const baseUnit = baseUnits.find((candidate) => candidate.id === string(component.base_unit_id));
      assert(baseUnit, `06_space_unit_composition row ${component.__row}: unknown Base Unit ${component.base_unit_id}`);
      return { baseUnit, quantity: number(component.quantity, `06_space_unit_composition row ${component.__row} quantity`) };
    });
    const aggregate = componentUnits.reduce((result, component) => {
      const siteArea = component.baseUnit.evaluation.siteAreaM2 * component.quantity;
      result.siteAreaM2 += siteArea;
      result.floorAreaM2 += (component.baseUnit.evaluation.floorAreaM2 ?? 0) * component.quantity;
      result.greenAreaM2 += siteArea * component.baseUnit.evaluation.greenRatio;
      result.publicAreaM2 += siteArea * component.baseUnit.evaluation.publicRatio;
      result.activityCapacity += (component.baseUnit.evaluation.activityCapacity ?? 0) * component.quantity;
      result.campusCulturePoints += component.baseUnit.evaluation.culturalSymbolCount * component.quantity;
      return result;
    }, { siteAreaM2: 0, floorAreaM2: 0, greenAreaM2: 0, publicAreaM2: 0, activityCapacity: 0, campusCulturePoints: 0 });
    const footprintCells = (shapes.get(unitId) ?? [])
      .filter((cell) => boolean(cell.is_occupied, `04_space_unit_shape_cells row ${cell.__row} is_occupied`))
      .map((cell) => ({
        row: number(cell.local_row, `04_space_unit_shape_cells row ${cell.__row} local_row`),
        col: number(cell.local_col, `04_space_unit_shape_cells row ${cell.__row} local_col`),
        role: string(cell.cell_role)
      }));
    return {
      id: unitId,
      mock: false,
      source: "preset",
      name: localized(row.name_zh, row.name_en),
      description: localized(row.description_zh, ""),
      category: isBuilding ? "building" : "landscape",
      footprint: {
        w: number(row.bounding_w, `03_space_units row ${row.__row} bounding_w`),
        h: number(row.bounding_h, `03_space_units row ${row.__row} bounding_h`)
      },
      ...(optionalNumber(row.floors_max, `03_space_units row ${row.__row} floors_max`) !== undefined
        ? { floors: optionalNumber(row.floors_max, `03_space_units row ${row.__row} floors_max`) }
        : {}),
      ...(optionalNumber(row.heightM_max, `03_space_units row ${row.__row} heightM_max`) !== undefined
        ? { heightM: optionalNumber(row.heightM_max, `03_space_units row ${row.__row} heightM_max`) }
        : {}),
      previewImage: string(row.previewImage),
      visualModel: null,
      simulationGeometry: {
        footprintCells: footprintCells.map(({ row: cellRow, col, role }) => ({ row: cellRow, col, role })),
        ...(optionalNumber(row.heightM_max, `03_space_units row ${row.__row} heightM_max`) !== undefined
          ? { heightM: optionalNumber(row.heightM_max, `03_space_units row ${row.__row} heightM_max`) }
          : {})
      },
      composition: (compositions.get(unitId) ?? []).map((component) => ({
        instanceId: string(component.base_unit_instance_id),
        baseUnitId: string(component.base_unit_id),
        quantity: number(component.quantity, `06_space_unit_composition row ${component.__row} quantity`),
        offset: {
          x: number(component.local_col, `06_space_unit_composition row ${component.__row} local_col`),
          y: number(component.local_row, `06_space_unit_composition row ${component.__row} local_row`)
        },
        z: number(component.local_z, `06_space_unit_composition row ${component.__row} local_z`),
        rotationDeg: number(component.rotation_deg, `06_space_unit_composition row ${component.__row} rotation_deg`),
        scale: number(component.scale, `06_space_unit_composition row ${component.__row} scale`),
        role: string(component.component_role),
        required: boolean(component.is_required, `06_space_unit_composition row ${component.__row} is_required`),
        replaceable: boolean(component.can_replace, `06_space_unit_composition row ${component.__row} can_replace`),
        ...(string(component.replacement_group) ? { replacementGroup: string(component.replacement_group) } : {})
      })),
      rotatable: boolean(row.rotatable, `03_space_units row ${row.__row} rotatable`),
      tags: [],
      metrics: {
        siteAreaM2: aggregate.siteAreaM2,
        ...(isBuilding ? { floorAreaM2: aggregate.floorAreaM2, functionShareTotal: 1 } : {}),
        greenRatio: aggregate.siteAreaM2 > 0 ? aggregate.greenAreaM2 / aggregate.siteAreaM2 : 0,
        publicRatio: aggregate.siteAreaM2 > 0 ? aggregate.publicAreaM2 / aggregate.siteAreaM2 : 0,
        activityCapacity: aggregate.activityCapacity,
        campusCulturePoints: aggregate.campusCulturePoints
      },
      supportedSimulationLayers: ["green-ratio", "sunlight", "wind", "visibility"]
    };
  });
}

function buildScoring(rows) {
  const grouped = Map.groupBy(rows, (row) => string(row.dimension_id));
  return {
    id: "dtwin-scoring-platform-v2",
    mock: false,
    name: { zh: "DTwin platform_v2 五维十二指标评分体系", en: "DTwin platform_v2 Five-Dimension Evaluation" },
    description: { zh: "指标、权重、参数和公式版本来自2026-07-30权威配置。", en: "Indicators, weights, parameters, and formula version come from the confirmed 2026-07-30 configuration." },
    version: "2.0.0-platform-v2",
    formulaVersion: FORMULA_VERSION,
    formulaTemplates: [],
    dimensions: [...grouped.entries()].map(([dimensionId, indicators]) => ({
      id: dimensionId,
      mock: false,
      name: localized(indicators[0].dimension_name_zh, dimensionEnglishName(dimensionId)),
      description: localized("", dimensionEnglishName(dimensionId)),
      helpText: localized("指标结构、权重和参数均来自 platform_v2。", "Indicator structure, weights, and parameters come from platform_v2."),
      weight: number(indicators[0].dimension_weight, `07_scoring row ${indicators[0].__row} dimension_weight`),
      indicators: indicators.map((row) => ({
        id: string(row.indicator_id),
        mock: false,
        name: localized(row.indicator_name_zh, indicatorEnglishName(string(row.indicator_id))),
        description: localized(row.helpText_zh, indicatorEnglishName(string(row.indicator_id))),
        helpText: localized(row.helpText_zh, string(row.implementation_note)),
        weight: number(row.indicator_weight, `07_scoring row ${row.__row} indicator_weight`),
        formulaId: string(row.formula_id),
        formulaVersion: string(row.formula_version),
        rawDirection: string(row.raw_direction),
        rawUnit: string(row.raw_unit),
        targetRefs: pipeStrings(row.target_ref),
        visualizationEnabled: boolean(row.visualization_enabled, `07_scoring row ${row.__row} visualization_enabled`),
        implementationNote: string(row.implementation_note),
        status: string(row.status)
      }))
    }))
  };
}

function dimensionEnglishName(id) {
  return {
    "functional-rationality": "Functional Rationality",
    "spatial-efficiency": "Spatial Efficiency Assessment",
    "social-interaction": "Social Interaction",
    "environment-quality": "Environmental Quality Assessment",
    "aesthetic-cultural-fit": "Aesthetic and Cultural Fit"
  }[id] ?? id;
}

function indicatorEnglishName(id) {
  return {
    "functional-coverage": "Functional Coverage",
    "service-accessibility": "Service Accessibility",
    "space-utilization": "Space Utilization",
    "circulation-conflict": "Circulation Conflict",
    "public-open-space-ratio": "Public Open Space Ratio",
    "activity-capacity": "Community Activity Capacity",
    "green-ratio": "Green Ratio",
    sunlight: "Sunlight",
    wind: "Wind",
    "visual-permeability": "Visual Permeability",
    "architectural-form-richness": "Architectural Form Diversity",
    "campus-symbol-density": "Campus Cultural Symbol Density"
  }[id] ?? id;
}

function buildTargets(rows) {
  return {
    formulaVersion: FORMULA_VERSION,
    parameters: rows.map((row) => ({
      id: string(row.target_id),
      indicatorId: string(row.indicator_id),
      name: localized(row.target_name_zh, row.target_id),
      value: parseTargetValue(row),
      minValue: optionalNumber(row.min_value, `08_targets row ${row.__row} min_value`),
      maxValue: optionalNumber(row.max_value, `08_targets row ${row.__row} max_value`),
      unit: string(row.unit),
      role: string(row.normalization),
      sourceNote: string(row.source_note),
      status: string(row.status),
      note: string(row.note)
    }))
  };
}

function buildLayers(rows) {
  const enabledRows = rows.filter((row) => boolean(row.enabled, `09_layers row ${row.__row} enabled`));
  assert(enabledRows.every((row) => ENABLED_LAYER_IDS.has(string(row.layer_id))), "09_layers: unexpected enabled layer");
  return {
    id: "dtwin-environment-platform-v2",
    mock: false,
    name: { zh: "DTwin platform_v2 环境图层", en: "DTwin platform_v2 Environmental Layers" },
    description: { zh: "评分与图层共享同一份实时计算结果。日照和通风为简化评估。", en: "Scores and layers share the same runtime results. Sunlight and wind are simplified estimates." },
    version: "2.0.0-platform-v2",
    formulaVersion: FORMULA_VERSION,
    layers: enabledRows.map((row) => ({
      id: string(row.layer_id),
      mock: false,
      name: localized(row.layer_name_zh, row.layer_name_en),
      description: localized(row.helpText_zh, row.helpText_zh),
      defaultVisible: boolean(row.visible_by_default, `09_layers row ${row.__row} visible_by_default`),
      legend: localized(`${row.legend_min}–${row.legend_max} ${string(row.unit)}`, `${row.legend_min}–${row.legend_max} ${string(row.unit)}`),
      formulaId: string(row.formula_id),
      formulaVersion: FORMULA_VERSION,
      dataSource: string(row.data_source),
      valueRange: [number(row.legend_min, `09_layers row ${row.__row} legend_min`), number(row.legend_max, `09_layers row ${row.__row} legend_max`)],
      unit: string(row.unit),
      colorRamp: string(row.color_ramp),
      estimated: string(row.data_source).includes("simplified")
    }))
  };
}

function validateData({ site, grid, baseUnits, spaceUnits, scoringRuleSet, targets, simulationRuleSet }) {
  assert(scoringRuleSet.dimensions.length === 5, "07_scoring: expected 5 dimensions");
  const indicators = scoringRuleSet.dimensions.flatMap((dimension) => dimension.indicators);
  assert(indicators.length === 12, "07_scoring: expected 12 indicators");
  assertUnique(indicators, "id", "07_scoring");
  assertUnique(indicators, "formulaId", "07_scoring");
  assert(indicators.every((indicator) => indicator.formulaVersion === FORMULA_VERSION), "07_scoring: every formula must use platform_v2");
  assert(indicators.every((indicator) => indicator.weight > 0), "07_scoring: indicator weights must be positive");
  assert(scoringRuleSet.dimensions.every((dimension) => dimension.weight > 0), "07_scoring: dimension weights must be positive");
  assert(targets.parameters.length === 67, `08_targets: expected 67 parameters, received ${targets.parameters.length}`);
  assertUnique(targets.parameters, "id", "08_targets");
  assert(baseUnits.length === 11, `05_base_units: expected 11 units, received ${baseUnits.length}`);
  assertUnique(baseUnits, "id", "05_base_units");
  assert(spaceUnits.length === 11, `03_space_units: expected 11 units, received ${spaceUnits.length}`);
  assertUnique(spaceUnits, "id", "03_space_units");
  const baseUnitIds = new Set(baseUnits.map((unit) => unit.id));
  for (const unit of spaceUnits) {
    for (const component of unit.composition) {
      assert(baseUnitIds.has(component.baseUnitId), `06_space_unit_composition: ${component.instanceId} references unknown ${component.baseUnitId}`);
      assert([0, 90, 180, 270].includes(component.rotationDeg), `06_space_unit_composition: invalid rotation ${component.rotationDeg}`);
    }
  }
  const parameterMap = new Map(targets.parameters.map((parameter) => [parameter.id, parameter.value]));
  assertNearOne(DEMAND_CATEGORIES.map((category) => number(parameterMap.get(`fc_expected_${category}`), "functional targets")), "functional targets");
  assertNearOne(DEMAND_CATEGORIES.map((category) => number(parameterMap.get(`sa_weight_${category}`), "service weights")), "service weights");
  assertNearOne(["le50", "50_100", "100_200", "ge200"].map((key) => number(parameterMap.get(`ac_expected_${key}`), "activity targets")), "activity targets");
  assertNearOne(parameterMap.get("wd_direction_weights"), "wind direction weights");
  assertNearOne(site.prevailingWindWeights, "site prevailing wind weights");
  for (const unit of baseUnits) {
    assertNearOne(Object.values(unit.evaluation.demandShares), `${unit.id} demand shares`);
    for (const key of ["entranceRowOffset", "entranceColOffset", "visualPermeability", "windBlockageFactor"]) {
      assert(unit.evaluation[key] >= 0 && unit.evaluation[key] <= 1, `${unit.id} ${key} must be within 0–1`);
    }
    const expectedMinY = unit.category === "building" ? 0 : -0.35;
    assert(Math.abs(unit.evaluation.modelMinYExpectedM - expectedMinY) <= 1e-6, `${unit.id} modelMinYExpectedM mismatch`);
  }
  assert(grid.blockedCells.length === 66, `02_grid_boundary: expected 66 blocked cells, received ${grid.blockedCells.length}`);
  assert(simulationRuleSet.layers.length === 4, "09_layers: only four enabled layers may be generated");
}

async function atomicWriteJson(fileName, value) {
  const finalPath = path.join(OUTPUT_DIR, fileName);
  const temporaryPath = `${finalPath}.tmp-${process.pid}`;
  await fs.writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await fs.rename(temporaryPath, finalPath);
}

async function main() {
  const options = args();
  const sourceBytes = await fs.readFile(options.input);
  const sourceSha256 = crypto.createHash("sha256").update(sourceBytes).digest("hex");
  const workbook = await loadWorkbook(sourceBytes);

  const requiredSheets = ["01_site", "02_grid_boundary", "03_space_units", "04_space_unit_shape_cells", "05_base_units", "06_space_unit_composition", "07_scoring", "08_targets", "09_layers", "15_platform_v2说明"];
  for (const sheetName of requiredSheets) assert(workbook.getWorksheet(sheetName), `Missing required sheet: ${sheetName}`);

  const siteRows = readTable(workbook.getWorksheet("01_site"));
  const baseRows = readTable(workbook.getWorksheet("05_base_units"));
  const spaceRows = readTable(workbook.getWorksheet("03_space_units"));
  const shapeRows = readTable(workbook.getWorksheet("04_space_unit_shape_cells"));
  const compositionRows = readTable(workbook.getWorksheet("06_space_unit_composition"));
  const scoringRows = readTable(workbook.getWorksheet("07_scoring"));
  const targetRows = readTable(workbook.getWorksheet("08_targets"));
  const layerRows = readTable(workbook.getWorksheet("09_layers"));

  assert(siteRows.length === 1, `01_site: expected one data row, received ${siteRows.length}`);
  assertUnique(spaceRows, "space_unit_id", "03_space_units");
  assertUnique(baseRows, "base_unit_id", "05_base_units");
  assertUnique(compositionRows, "base_unit_instance_id", "06_space_unit_composition");
  assertUnique(scoringRows, "indicator_id", "07_scoring");
  assertUnique(scoringRows, "formula_id", "07_scoring");
  assertUnique(targetRows, "target_id", "08_targets");

  const baseUnits = buildBaseUnits(baseRows);
  const spaceUnits = buildSpaceUnits(spaceRows, shapeRows, compositionRows, baseUnits);
  const data = {
    site: buildSite(siteRows[0]),
    grid: parseGrid(workbook.getWorksheet("02_grid_boundary")),
    baseUnits,
    spaceUnits,
    scoringRuleSet: buildScoring(scoringRows),
    targets: buildTargets(targetRows),
    simulationRuleSet: buildLayers(layerRows)
  };
  const targetIds = data.targets.parameters.map((parameter) => parameter.id);
  for (const indicator of data.scoringRuleSet.dimensions.flatMap((dimension) => dimension.indicators)) {
    indicator.targetRefs = indicator.targetRefs.flatMap((targetRef) => {
      if (!targetRef.endsWith("*")) return [targetRef];
      const prefix = targetRef.slice(0, -1);
      return targetIds.filter((targetId) => targetId.startsWith(prefix));
    });
  }
  validateData(data);

  const manifest = {
    sourceFile: path.basename(options.input),
    sourceSha256,
    dataVersion: "2026-07-30",
    formulaVersion: FORMULA_VERSION,
    sheetNames: requiredSheets,
    rowCounts: {
      site: siteRows.length,
      gridBlockedCells: data.grid.blockedCells.length,
      spaceUnits: spaceRows.length,
      shapeCells: shapeRows.length,
      baseUnits: baseRows.length,
      compositionInstances: compositionRows.length,
      scoringIndicators: scoringRows.length,
      scoringParameters: targetRows.length,
      layers: layerRows.length
    },
    validationPassed: true
  };

  if (!options.validateOnly) {
    await fs.mkdir(OUTPUT_DIR, { recursive: true });
    await atomicWriteJson("site.json", data.site);
    await atomicWriteJson("grid.json", data.grid);
    await atomicWriteJson("base-units.json", data.baseUnits);
    await atomicWriteJson("space-units.json", data.spaceUnits);
    await atomicWriteJson("scoring-rules.json", data.scoringRuleSet);
    await atomicWriteJson("scoring-targets.json", data.targets);
    await atomicWriteJson("simulation-rules.json", data.simulationRuleSet);
    await atomicWriteJson("import-manifest.json", manifest);
  }

  console.log(JSON.stringify({ ...manifest, mode: options.validateOnly ? "validate" : "import" }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
