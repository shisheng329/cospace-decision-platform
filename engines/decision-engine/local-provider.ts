import type {
  DecisionProvider,
  DecisionContext,
  DecisionProposal,
  DecisionRequestEnvelope,
  ProposedOperation,
  LocalDecisionBudget,
} from "@/domain/decision";
import type { LayoutOperation } from "@/domain/layout";
import type { PlacedSpaceUnit } from "@/domain/types";
import type { DecisionIntent } from "@/domain/decision-assistant";
import { canonicalSerialize, fingerprintDecisionContext, fingerprintLayout, sha256Fingerprint } from "./fingerprint";
import { LOCAL_DECISION_BUDGET } from "@/domain/decision";
import { parseDecisionContext, parseDecisionProposal } from "./schema";
import { resolveDecisionIntentTarget, resolveIntentTarget } from "./intent-target";
import { classifyLocalDecisionIntent, type LocalDecisionIntent } from "./intent-classifier";
import { getPlacedGridCells, getRectFootprintCells, rotatePlacementAroundCenter } from "@/engines/grid-edit-engine";
import { generateGroundedDecisionProposal, prepareGroundedDecisionPlanning, type GroundedPlanningPreparation } from "./generalized-planner";

export function normalizeRequirement(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

function abortIfNeeded(request: DecisionRequestEnvelope) {
  if (request.signal.aborted) throw new DOMException("Decision generation cancelled", "AbortError");
}

function yieldToMainThread() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function cellKey(row: number, col: number) {
  return `${row}:${col}`;
}

type OperationWithoutId =
  | { kind: "add"; placement: PlacedSpaceUnit }
  | { kind: "remove"; placement: PlacedSpaceUnit }
  | { kind: "move"; before: PlacedSpaceUnit; after: PlacedSpaceUnit }
  | { kind: "rotate"; before: PlacedSpaceUnit; after: PlacedSpaceUnit }
  | { kind: "set-locked"; before: PlacedSpaceUnit; after: PlacedSpaceUnit };
async function makeOperationId(operation: OperationWithoutId, requirement: string) {
  return `decision-op-${(await sha256Fingerprint({ operation, requirement })).slice(0, 16)}`;
}

async function makePlacementId(requirement: string, unitId: string, row: number, col: number) {
  return `decision-placement-${(await sha256Fingerprint({ requirement, unitId, row, col })).slice(0, 16)}`;
}

async function withOperationId(operation: OperationWithoutId, requirement: string): Promise<LayoutOperation> {
  const id = await makeOperationId(operation, requirement);
  if (operation.kind === "add" || operation.kind === "remove") return { ...operation, id };
  return { ...operation, id };
}

type PlannerInput = {
  requirement: string;
  deterministicSeed: string;
  intent: LocalDecisionIntent;
  structuredIntent?: DecisionIntent;
};

function plannerIntent(intent: DecisionIntent): LocalDecisionIntent {
  if (intent.mode === "analyze") return { kind: "analysis" };
  if (intent.mode === "optimize") return intent.goals.some((goal) => goal.metricId === "green-ratio") ? { kind: "green-optimize" } : { kind: "optimize" };
  return { kind: intent.mode };
}

function resolveStructuredPlacement(context: DecisionContext, intent: DecisionIntent) {
  const code = intent.referencedDisplayCodes[0];
  const matches = code ? context.placements.filter((placement) => placement.displayCode === code) : [];
  const placement = code
    ? matches.length === 1 ? matches[0] : undefined
    : context.selectedPlacementId ? context.placements.find((item) => item.id === context.selectedPlacementId) : undefined;
  return { code, matches, placement };
}

function scoreDeltaForGoal(scoreDeltas: Record<string, number | null> | undefined, intent: DecisionIntent | undefined) {
  const primary = intent?.goals.find((goal) => goal.priority === "primary") ?? intent?.goals[0];
  if (!primary) return 0;
  const delta = scoreDeltas?.[primary.metricId] ?? 0;
  return primary.direction === "decrease" ? -delta : delta;
}

export class DeterministicDecisionPlanner {
  constructor(private readonly budget: LocalDecisionBudget = LOCAL_DECISION_BUDGET) {}

  async prepare(context: DecisionContext, intent: DecisionIntent, sourceRequirement: string): Promise<GroundedPlanningPreparation> {
    return prepareGroundedDecisionPlanning({ context, intent, sourceRequirement: normalizeRequirement(sourceRequirement) });
  }

  async generate(request: DecisionRequestEnvelope, intent: DecisionIntent, sourceRequirement: string, preparation?: GroundedPlanningPreparation): Promise<DecisionProposal> {
    return generateGroundedDecisionProposal({ request, intent, sourceRequirement: normalizeRequirement(sourceRequirement), preparation });
  }

  async generateLocal(request: DecisionRequestEnvelope, intent: LocalDecisionIntent, sourceRequirement: string): Promise<DecisionProposal> {
    const requirement = normalizeRequirement(sourceRequirement);
    return this.generatePlanned(request, { requirement, deterministicSeed: requirement, intent });
  }

  private async generatePlanned(request: DecisionRequestEnvelope, planning: PlannerInput): Promise<DecisionProposal> {
    const { requirement, deterministicSeed, intent, structuredIntent } = planning;
    if (!requirement) throw new Error("DECISION_REQUIREMENT_EMPTY");
    abortIfNeeded(request);
    const context = parseDecisionContext(request.input.context);
    const layoutFingerprint = await fingerprintLayout(context);
    abortIfNeeded(request);
    const operations: ProposedOperation[] = [];
    const unresolvedConstraints: string[] = [];
    const issues: DecisionProposal["issues"] = [];
    const warnings: string[] = [];
    const analysisExplanation = currentAnalysisExplanation(context);
    let inspected = 0;

    const occupied = new Set(context.placements.flatMap((placement) => placement.footprint.map((cell) => cellKey(cell.row, cell.col))));
    const legalCells = context.grid.surfaces
      .filter((cell) => cell.analysisEnabled && (cell.surface === "ground" || cell.surface === "road"))
      .sort((a, b) => a.row - b.row || a.col - b.col);
    const intentTarget = structuredIntent ? resolveDecisionIntentTarget(context, structuredIntent) : resolveIntentTarget(context, requirement);
    const targetKeys = new Set(intentTarget.cells.map((cell) => cellKey(cell.row, cell.col)));
    const wantsGreen = intent.kind === "green-optimize" || structuredIntent?.goals.some((goal) => goal.metricId === "green-ratio") === true || (intent.kind === "add" && /绿化|绿色|植物|景观/.test(requirement));
    const greenSummary = context.analysisResults.find((summary) => summary.layerId === "green-ratio");
    const greenValues = new Map((greenSummary?.cells ?? []).map((cell) => [cellKey(cell.row, cell.col), cell.value]));
    const greenCellCount = Math.max(1, greenSummary?.aggregate?.cellCount ?? greenSummary?.cells?.length ?? legalCells.length);
    const footprintCellsFor = (cell: { row: number; col: number }, footprint: { w: number; h: number }) => Array.from({ length: footprint.h }, (_, row) => Array.from({ length: footprint.w }, (_, col) => ({ row: cell.row + row, col: cell.col + col }))).flat();
    const rankedCells = (unit: { footprint: { w: number; h: number }; metrics?: Record<string, number> }) => legalCells
      .filter((cell) => !targetKeys.size || targetKeys.has(cellKey(cell.row, cell.col)))
      .map((cell) => ({ cell, footprintCells: footprintCellsFor(cell, unit.footprint) }))
      .filter(({ footprintCells }) => footprintCells.every((target) => {
        const surface = context.grid.surfaces.find((candidate) => candidate.row === target.row && candidate.col === target.col);
        return Boolean(surface?.analysisEnabled && (surface.surface === "ground" || surface.surface === "road") && !occupied.has(cellKey(target.row, target.col)));
      }))
      .slice(0, this.budget.maxPlacementCandidates)
      .map(({ cell, footprintCells }, index) => {
        const expectedValue = (unit.metrics?.greenRatio ?? 0) <= 1 ? (unit.metrics?.greenRatio ?? 0) * 100 : unit.metrics?.greenRatio ?? 0;
        const deltaFor = (cells: Array<{ row: number; col: number }>) => cells.reduce((sum, target) => {
          const currentValue = greenValues.get(cellKey(target.row, target.col)) ?? 0;
          return sum + (expectedValue - currentValue) / 100;
        }, 0);
        const targetFootprint = footprintCells.filter((target) => targetKeys.has(cellKey(target.row, target.col)));
        const targetDelta = wantsGreen
          ? deltaFor(targetKeys.size ? targetFootprint : footprintCells) / Math.max(1, targetKeys.size ? targetKeys.size : greenCellCount)
          : 0;
        const globalDelta = wantsGreen ? deltaFor(footprintCells) / greenCellCount : 0;
        return { cell, targetDelta, globalDelta, index };
      })
      .sort((left, right) => right.targetDelta - left.targetDelta || right.globalDelta - left.globalDelta || left.cell.row - right.cell.row || left.cell.col - right.cell.col || left.index - right.index);
    const explicitRemove = intent.kind === "remove";
    if (intent.kind === "analysis") {
      // A valid analysis result intentionally contains no operations and no issues.
    } else if (intent.kind === "clarification") {
      const message = `请明确操作、对象和区域。例如：“提高中央区域绿化”“移动 A3 到北侧”“旋转 A3”或“检查新增单元的影响”。${analysisExplanation}`;
      unresolvedConstraints.push(message);
      issues.push({ issueId: "intent-clarification", kind: "clarification", message });
    } else if (explicitRemove) {
      const { code: requestedCode, matches: codeMatches, placement: target } = structuredIntent ? resolveStructuredPlacement(context, structuredIntent) : resolveRequestedPlacement(context, requirement);
      if (!target) {
        const message = requestedCode && codeMatches.length === 0
          ? `未找到正式显示代号 ${requestedCode}。`
          : requestedCode && codeMatches.length > 1
            ? `${requestedCode} 对应多个空间单元，请进一步指定。`
            : "请使用正式显示代号或先选择要删除的空间单元。";
        unresolvedConstraints.push(message);
        issues.push({ issueId: "remove-target", kind: "clarification", message });
      } else if (target.displayCode && structuredIntent?.protectedDisplayCodes.includes(target.displayCode)) {
        const message = `${target.displayCode} 已被设为保护对象，不能删除。`;
        unresolvedConstraints.push(message);
        issues.push({ issueId: "remove-protected", kind: "constraint", message });
      } else if (target.locked) {
        const message = "目标空间单元已锁定，不能删除。";
        unresolvedConstraints.push(message);
        issues.push({ issueId: "remove-locked", kind: "constraint", message });
      } else {
        const operationWithoutId: OperationWithoutId = { kind: "remove", placement: {
          id: target.id,
          spaceUnitId: target.spaceUnitId,
          row: target.row,
          col: target.col,
          rotationDeg: target.rotationDeg,
          locked: target.locked,
          instanceNumber: target.instanceNumber
        } };
        operations.push({
          operation: await withOperationId(operationWithoutId, deterministicSeed),
          reason: `按你的明确要求移除 ${target.displayCode ?? "所选空间单元"}。`,
          expectedImpact: "减少一个当前布局单元，其他单元保持不变。",
          risk: "该单元将从当前方案中移除，可通过布局撤销恢复。",
          evidence: [{ kind: "constraint", label: "目标单元", value: target.displayCode ?? "所选空间单元" }],
          assumptions: []
        });
      }
    } else {
      const wantsRotate = intent.kind === "rotate";
      const explicitMove = intent.kind === "move";
      const isOptimize = intent.kind === "optimize";
      const wantsMove = explicitMove || isOptimize;
      const isAddIntent = intent.kind === "add" || intent.kind === "green-optimize";
      if (intentTarget.clarification && (explicitMove || isOptimize || isAddIntent)) {
        unresolvedConstraints.push(intentTarget.clarification);
        issues.push({ issueId: `target-${intentTarget.issueKind ?? "clarification"}`, kind: intentTarget.issueKind ?? "clarification", message: intentTarget.clarification });
      }
      const { code: requestedCode, matches: requestedMatches, placement: requestedPlacement } = structuredIntent ? resolveStructuredPlacement(context, structuredIntent) : resolveRequestedPlacement(context, requirement);
      if (requestedCode && requestedMatches.length !== 1) {
        const message = requestedMatches.length === 0 ? `未找到正式显示代号 ${requestedCode}。` : `${requestedCode} 对应多个空间单元，请进一步指定。`;
        if (!unresolvedConstraints.includes(message)) unresolvedConstraints.push(message);
        issues.push({ issueId: "placement-code", kind: "clarification", message });
      }
      if (requestedPlacement?.locked) {
        const message = "目标空间单元已锁定，请选择其他对象或区域。";
        unresolvedConstraints.push(message);
        issues.push({ issueId: "placement-locked", kind: "constraint", message });
      }
      if (requestedPlacement?.displayCode && structuredIntent?.protectedDisplayCodes.includes(requestedPlacement.displayCode)) {
        const message = `${requestedPlacement.displayCode} 已被设为保护对象，不能执行该调整。`;
        unresolvedConstraints.push(message);
        issues.push({ issueId: "placement-protected", kind: "constraint", message });
      }
      const landscape = context.availableSpaceUnits.find((unit) => unit.category === "landscape");
      const namedSpaceUnit = context.availableSpaceUnits.find((unit) => requirement.includes(unit.name.zh) || requirement.toLocaleLowerCase().includes(unit.name.en.toLocaleLowerCase()) || (unit.displayCode ? requirement.toLocaleUpperCase().includes(unit.displayCode.toLocaleUpperCase()) : false));
      const structuredSpaceUnit = structuredIntent?.spaceUnitReferences.length ? context.availableSpaceUnits.find((unit) => structuredIntent.spaceUnitReferences.some((reference) => reference.projectCode === unit.displayCode || reference.name === unit.name.zh || reference.name === unit.name.en)) : undefined;
      const selectedSpaceUnit = context.selectedSpaceUnitId ? context.availableSpaceUnits.find((unit) => unit.id === context.selectedSpaceUnitId) : undefined;
      const addUnit = intent.kind === "green-optimize"
        ? landscape
        : structuredSpaceUnit ?? selectedSpaceUnit ?? namedSpaceUnit ?? (/景观|绿化|绿色|植物/.test(requirement) ? landscape : undefined);
      const protectedCodes = new Set(structuredIntent?.protectedDisplayCodes ?? []);
      const optimizationPlacement = isOptimize ? context.placements
        .filter((placement) => !placement.locked && (!placement.displayCode || !protectedCodes.has(placement.displayCode)))
        .filter((placement) => !targetKeys.size || placement.footprint.some((cell) => targetKeys.has(cellKey(cell.row, cell.col))))
        .sort((left, right) => (left.displayCode ?? left.id).localeCompare(right.displayCode ?? right.id))[0] : undefined;
      const targetPlacement = requestedPlacement ?? optimizationPlacement;
      const candidateCells = addUnit ? rankedCells(addUnit) : [];
      const positiveGreenCandidate = (candidate: (typeof candidateCells)[number]) => targetKeys.size > 0 ? candidate.targetDelta > 0 : candidate.globalDelta > 0;
      let evaluatedCandidates = isAddIntent
        ? candidateCells.filter((candidate) => !wantsGreen || positiveGreenCandidate(candidate)).slice(0, this.budget.maxFullAnalysisEvaluations)
        : [];
      const analyzedCandidates: Array<(typeof evaluatedCandidates)[number] & { analyzedTargetDelta: number; analyzedGlobalDelta: number }> = [];
      for (let candidateIndex = 0; candidateIndex < evaluatedCandidates.length; candidateIndex += 1) {
        abortIfNeeded(request);
        inspected += 1;
        const candidate = evaluatedCandidates[candidateIndex];
        if (candidate && addUnit && request.evaluateCandidate) {
          const placement = { id: await makePlacementId(deterministicSeed, addUnit.id, candidate.cell.row, candidate.cell.col), spaceUnitId: addUnit.id, row: candidate.cell.row, col: candidate.cell.col, rotationDeg: 0 };
          const operation = await withOperationId({ kind: "add", placement }, deterministicSeed);
          const evaluation = await request.evaluateCandidate(operation, intentTarget.region);
          if (evaluation.valid) {
            const analyzedTargetDelta = evaluation.targetDeltas["green-ratio"] ?? Number.NEGATIVE_INFINITY;
            const analyzedGlobalDelta = evaluation.globalDeltas["green-ratio"] ?? Number.NEGATIVE_INFINITY;
            if (!wantsGreen || (targetKeys.size > 0 ? analyzedTargetDelta > 0 : analyzedGlobalDelta > 0)) {
              analyzedCandidates.push({ ...candidate, analyzedTargetDelta, analyzedGlobalDelta });
            }
          }
        }
        if (inspected % this.budget.yieldEveryCandidates === 0) await yieldToMainThread();
      }
      if (request.evaluateCandidate) evaluatedCandidates = analyzedCandidates.sort((left, right) => right.analyzedTargetDelta - left.analyzedTargetDelta || right.analyzedGlobalDelta - left.analyzedGlobalDelta || left.cell.row - right.cell.row || left.cell.col - right.cell.col);
      const candidateCell = unresolvedConstraints.length === 0 ? evaluatedCandidates[0]?.cell : undefined;
      let moveCandidate: ProposedOperation | undefined;
      const implicitCodeNeighborhood = !structuredIntent && intentTarget.region?.targetType === "space-unit" && !/附近|周边/.test(requirement);
      const explicitMoveTarget = Boolean(intentTarget.region && !implicitCodeNeighborhood);
      if (wantsMove && !targetPlacement && !requestedCode && unresolvedConstraints.length === 0) {
        const message = "请使用正式显示代号或先选择要移动的空间单元。";
        unresolvedConstraints.push(message);
        issues.push({ issueId: "move-object", kind: "clarification", message });
      } else if (explicitMove && !structuredIntent && !explicitMoveTarget && unresolvedConstraints.length === 0) {
        const message = "请明确移动目标区域，例如“移动 A3 到中央区域”或“移动 A3 到北侧”。";
        unresolvedConstraints.push(message);
        issues.push({ issueId: "move-destination", kind: "clarification", message });
      }
      if (wantsMove && targetPlacement && !targetPlacement.locked && context.allowedOperations.includes("move") && unresolvedConstraints.length === 0) {
        const unit = context.availableSpaceUnits.find((item) => item.id === targetPlacement.spaceUnitId);
        if (unit) {
          const before = { id: targetPlacement.id, spaceUnitId: targetPlacement.spaceUnitId, row: targetPlacement.row, col: targetPlacement.col, rotationDeg: targetPlacement.rotationDeg, locked: targetPlacement.locked, instanceNumber: targetPlacement.instanceNumber };
          const allowedKeys = new Set(legalCells.map((cell) => cellKey(cell.row, cell.col)));
          const occupiedByOthers = new Set(context.placements.filter((placement) => placement.id !== targetPlacement.id).flatMap((placement) => placement.footprint.map((cell) => cellKey(cell.row, cell.col))));
          const anchors = legalCells
            .filter((cell) => isOptimize && targetKeys.size ? !targetKeys.has(cellKey(cell.row, cell.col)) : !targetKeys.size || targetKeys.has(cellKey(cell.row, cell.col)))
            .filter((cell) => cell.row !== before.row || cell.col !== before.col)
            .filter((cell) => getPlacedGridCells(getRectFootprintCells(unit.footprint), unit.footprint, { ...before, row: cell.row, col: cell.col }).every((placedCell) => allowedKeys.has(cellKey(placedCell.row, placedCell.col)) && !occupiedByOthers.has(cellKey(placedCell.row, placedCell.col))))
            .slice(0, this.budget.maxPlacementCandidates);
          const validMoves: Array<{ proposed: ProposedOperation; row: number; col: number; goalDelta: number; targetDelta: number; globalDelta: number; overallDelta: number }> = [];
          for (const cell of anchors.slice(0, this.budget.maxFullAnalysisEvaluations)) {
            abortIfNeeded(request);
            const after = { ...before, row: cell.row, col: cell.col };
            const operation = await withOperationId({ kind: "move", before, after }, deterministicSeed);
            const evaluation = request.evaluateCandidate ? await request.evaluateCandidate(operation, intentTarget.region) : { valid: true, globalDeltas: {}, targetDeltas: {} };
            inspected += 1;
            const maxOverallDecrease = structuredIntent?.maxOverallScoreDecrease ?? 3;
            const overallDelta = evaluation.scoreDeltas?.overall ?? 0;
            if (evaluation.valid && overallDelta >= -maxOverallDecrease) {
              validMoves.push({
                proposed: {
                  operation,
                  reason: isOptimize ? `将 ${targetPlacement.displayCode ?? "目标单元"} 移出拥挤目标区域，改善当前主要目标。` : `将 ${targetPlacement.displayCode ?? "所选空间单元"} 移动到符合当前目标的可用位置。`,
                  expectedImpact: "为当前目标释放或改善一个可用位置，具体影响会在调整建议中列出。",
                  risk: "移动会改变该单元与周边单元的关系，并重新计算空间分析。",
                  evidence: [{ kind: "heuristic", label: "候选网格", value: `${cell.row + 1}-${cell.col + 1}` }],
                  assumptions: ["目标网格通过当前布局约束校验。"]
                },
                row: cell.row,
                col: cell.col,
                goalDelta: scoreDeltaForGoal(evaluation.scoreDeltas, structuredIntent),
                targetDelta: evaluation.targetDeltas["green-ratio"] ?? 0,
                globalDelta: evaluation.globalDeltas["green-ratio"] ?? 0,
                overallDelta
              });
            }
            if (inspected % this.budget.yieldEveryCandidates === 0) await yieldToMainThread();
          }
          moveCandidate = validMoves.sort((left, right) => right.goalDelta - left.goalDelta || right.targetDelta - left.targetDelta || right.globalDelta - left.globalDelta || right.overallDelta - left.overallDelta || left.row - right.row || left.col - right.col)[0]?.proposed;
          if (!moveCandidate) {
            const message = `${targetPlacement.displayCode ?? "目标单元"} 在指定区域内没有可安全移动的位置。`;
            unresolvedConstraints.push(message);
            issues.push({ issueId: "move-unavailable", kind: "constraint", message });
          }
        }
      }
      if (wantsRotate && !targetPlacement && !requestedCode && unresolvedConstraints.length === 0) {
        const message = "请使用正式显示代号或先选择要旋转的空间单元。";
        unresolvedConstraints.push(message);
        issues.push({ issueId: "rotate-object", kind: "clarification", message });
      }
      if (wantsRotate && targetPlacement && !targetPlacement.locked && context.allowedOperations.includes("rotate") && unresolvedConstraints.length === 0) {
        const unit = context.availableSpaceUnits.find((item) => item.id === targetPlacement.spaceUnitId);
        const afterRotation = (targetPlacement.rotationDeg + 90) % 360;
        if (!unit?.rotatable) {
          const message = `${targetPlacement.displayCode ?? "目标单元"} 不支持旋转。`;
          unresolvedConstraints.push(message);
          issues.push({ issueId: "rotate-unavailable", kind: "constraint", message });
        } else {
          const before = { id: targetPlacement.id, spaceUnitId: targetPlacement.spaceUnitId, row: targetPlacement.row, col: targetPlacement.col, rotationDeg: targetPlacement.rotationDeg, locked: targetPlacement.locked, instanceNumber: targetPlacement.instanceNumber };
          const after = rotatePlacementAroundCenter(
            getRectFootprintCells(unit.footprint),
            unit.footprint,
            before,
            afterRotation
          );
          const operationWithoutId: OperationWithoutId = { kind: "rotate", before, after };
          const operation = await withOperationId(operationWithoutId, deterministicSeed);
          const proposedOperation: ProposedOperation = { operation, reason: `旋转 ${targetPlacement.displayCode ?? "所选空间单元"}，比较新朝向的空间表现。`, expectedImpact: `朝向由 ${targetPlacement.rotationDeg}° 调整为 ${afterRotation}°。`, risk: "旋转后的占地范围必须继续满足当前布局约束。", evidence: [{ kind: "constraint", label: "目标单元", value: targetPlacement.displayCode ?? "所选空间单元" }], assumptions: [] };
          const evaluation = request.evaluateCandidate ? await request.evaluateCandidate(operation, intentTarget.region) : { valid: true };
          if (!evaluation.valid) {
            const message = `${targetPlacement.displayCode ?? "目标单元"} 当前所在位置无法安全旋转，请先调整周边空间。`;
            unresolvedConstraints.push(message);
            issues.push({ issueId: "rotate-invalid-placement", kind: "constraint", message, attemptedOperation: proposedOperation });
          } else {
            operations.push(proposedOperation);
          }
        }
      } else if (moveCandidate) {
        operations.push(moveCandidate);
      } else if (isAddIntent && addUnit && candidateCell && context.allowedOperations.includes("add") && context.placements.length < context.constraints.maxPlacedUnits) {
        const placement = {
          id: await makePlacementId(deterministicSeed, addUnit.id, candidateCell.row, candidateCell.col),
          spaceUnitId: addUnit.id,
          row: candidateCell.row,
          col: candidateCell.col,
          rotationDeg: 0
        };
        const operationWithoutId: OperationWithoutId = { kind: "add", placement };
        operations.push({
          operation: await withOperationId(operationWithoutId, deterministicSeed),
          reason: wantsGreen ? "在当前可用网格中增加景观单元，提高绿化覆盖。" : `在当前可用网格中新增${addUnit.name.zh}。`,
          expectedImpact: wantsGreen ? "预计提高可用区域的绿化覆盖，同时占用一个网格位置。" : "新增单元将进入候选审阅，接受后才会写入当前方案。",
          risk: "新增单元会改变局部通行和其他空间分析结果。",
          evidence: [{ kind: "heuristic", label: "候选网格", value: `${candidateCell.row + 1}-${candidateCell.col + 1}` }],
          assumptions: ["候选景观单元的默认绿化属性可用于当前项目。"]
        });
      } else if (isAddIntent && !addUnit) {
        const message = wantsGreen ? "当前项目没有可用的景观单元。" : "请先选择要新增的空间单元，或在需求中写明空间单元名称。";
        unresolvedConstraints.push(message);
        issues.push({ issueId: "add-unit", kind: wantsGreen ? "constraint" : "clarification", message });
      } else if (isAddIntent && !candidateCell) {
        const message = wantsGreen
          ? "现有合法位置无法使目标区域绿化率产生正向改善，请调整目标区域或先释放空间。"
          : "当前约束下没有找到可安全放置该空间单元的位置。";
        unresolvedConstraints.push(message);
        issues.push({ issueId: "add-unavailable", kind: "constraint", message });
      }
    }

    if (intent.kind !== "analysis" && operations.length === 0 && issues.length === 0) {
      const message = "当前约束下没有找到可安全执行的调整。";
      unresolvedConstraints.push(message);
      issues.push({ issueId: "no-safe-operation", kind: "constraint", message });
    }

    const proposalBody = {
      projectId: context.projectId,
      designId: context.designId,
      baseRevisionId: context.workingRevisionId,
      baseLayoutFingerprint: layoutFingerprint,
      baseContextFingerprint: await fingerprintDecisionContext(context),
      userRequirement: requirement,
      operations,
      unresolvedConstraints,
      issues
    };
    const proposalId = `decision-proposal-${(await sha256Fingerprint(proposalBody)).slice(0, 20)}`;
    abortIfNeeded(request);
    const proposal = {
      proposalId,
      projectId: context.projectId,
      designId: context.designId,
      baseRevisionId: context.workingRevisionId,
      baseLayoutFingerprint: layoutFingerprint,
      baseContextFingerprint: proposalBody.baseContextFingerprint,
      userRequirement: requirement,
      summary: operations.length > 0
        ? `已生成 ${operations.length} 条调整建议。`
        : intent.kind === "analysis"
          ? "已完成当前布局分析。"
          : "需要补充信息后才能形成调整建议。",
      rationale: operations.length > 0
        ? "建议基于当前布局、可用网格和未锁定约束生成。"
        : intent.kind === "analysis"
          ? analysisExplanation
          : "本地决策助手不会在对象或目标不明确时猜测布局操作。",
      expectedImpacts: operations.map((item) => item.expectedImpact),
      warnings,
      assumptions: operations.flatMap((item) => item.assumptions),
      unresolvedConstraints,
      issues,
      operations,
      intentTargetAggregate: intentTarget.aggregate,
      schemaVersion: "1.3.0",
      groundedGoalSet: {
        goalSetId: `legacy-goal-set-${proposalId}`,
        primaryGoals: [],
        secondaryGoals: [],
        hardConstraints: [],
        softConstraints: unresolvedConstraints,
        protectedDisplayCodes: [],
        allowedOperations: context.allowedOperations.filter((kind): kind is "add" | "move" | "rotate" | "remove" => kind === "add" || kind === "move" || kind === "rotate" || kind === "remove"),
        preferredOperations: [],
        forbiddenOperations: [],
        assumptions: operations.flatMap((item) => item.assumptions),
        planningCoverage: [],
        coverageCompleteness: "legacy-limited",
        sourceRequirement: requirement,
        metricCatalogRevision: context.metricCatalogRevision
      },
      planningCoverage: [],
      coverageCompleteness: "legacy-limited",
      candidateOptions: [],
      requestBaseline: {
        contextFingerprint: proposalBody.baseContextFingerprint,
        layoutFingerprint,
        analysisSummary: context.analysisResults,
        targetRegion: intentTarget.region,
        selectedPlacementId: context.selectedPlacementId,
        selectedSpaceUnitId: context.selectedSpaceUnitId
      }
    };
    return parseDecisionProposal(proposal);
  }
}


export class LocalDecisionProvider implements DecisionProvider {
  private readonly planner: DeterministicDecisionPlanner;

  constructor(budget: LocalDecisionBudget = LOCAL_DECISION_BUDGET) {
    this.planner = new DeterministicDecisionPlanner(budget);
  }

  generate(request: DecisionRequestEnvelope) {
    const requirement = normalizeRequirement(request.input.normalizedRequirement);
    return this.planner.generateLocal(request, classifyLocalDecisionIntent(requirement), requirement);
  }
}

function requestedDisplayCode(requirement: string) {
  return requirement.toLocaleUpperCase().match(/\b[A-Z]+[1-9][0-9]*\b/)?.[0];
}

function resolveRequestedPlacement(context: DecisionContext, requirement: string) {
  const code = requestedDisplayCode(requirement);
  const matches = code ? context.placements.filter((placement) => placement.displayCode === code) : [];
  const placement = code
    ? matches.length === 1 ? matches[0] : undefined
    : context.selectedPlacementId ? context.placements.find((item) => item.id === context.selectedPlacementId) : undefined;
  return { code, matches, placement };
}

function formatAggregate(value: number | null, unit: string) {
  if (value === null || !Number.isFinite(value)) return undefined;
  const formatted = Math.abs(value) >= 10 ? value.toFixed(1) : value.toFixed(2);
  return `${formatted}${unit ? ` ${unit}` : ""}`;
}

function currentAnalysisExplanation(context: DecisionContext) {
  const labels: Record<string, string> = {
    "green-ratio": "绿化率",
    sunlight: "日照",
    wind: "相对风强",
    visibility: "可见性"
  };
  const details = context.analysisResults.flatMap((item) => {
    const value = item.aggregate?.value ?? (typeof item.summary.overallScore === "number" ? item.summary.overallScore : null);
    const unit = item.aggregate?.unit ?? (typeof item.summary.unit === "string" ? item.summary.unit : "");
    const formatted = formatAggregate(value, unit);
    return formatted ? [`${labels[item.layerId] ?? item.layerId} ${formatted}`] : [];
  });
  return details.length > 0
    ? `当前布局分析：${details.join("，")}。`
    : "当前布局尚无可用的空间分析汇总，请先完成相应分析。";
}
