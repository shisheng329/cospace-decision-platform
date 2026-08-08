import type {
  DecisionProvider,
  DecisionProposal,
  DecisionRequestEnvelope,
  ProposedOperation,
  LocalDecisionBudget,
} from "@/domain/decision";
import type { LayoutOperation } from "@/domain/layout";
import type { PlacedSpaceUnit } from "@/domain/types";
import { fingerprintDecisionContext, fingerprintLayout, sha256Fingerprint } from "./fingerprint";
import { LOCAL_DECISION_BUDGET } from "@/domain/decision";
import { parseDecisionContext, parseDecisionProposal } from "./schema";
import { resolveIntentTarget } from "./intent-target";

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

function includesAny(value: string, words: string[]) {
  return words.some((word) => value.includes(word));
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
export class LocalDecisionProvider implements DecisionProvider {
  constructor(private readonly budget: LocalDecisionBudget = LOCAL_DECISION_BUDGET) {}

  async generate(request: DecisionRequestEnvelope): Promise<DecisionProposal> {
    const requirement = normalizeRequirement(request.input.normalizedRequirement);
    if (!requirement) throw new Error("DECISION_REQUIREMENT_EMPTY");
    abortIfNeeded(request);
    const context = parseDecisionContext(request.input.context);
    const layoutFingerprint = await fingerprintLayout(context);
    abortIfNeeded(request);
    const operations: ProposedOperation[] = [];
    const unresolvedConstraints: string[] = [];
    const warnings: string[] = [];
    let inspected = 0;

    const occupied = new Set(context.placements.flatMap((placement) => placement.footprint.map((cell) => cellKey(cell.row, cell.col))));
    const legalCells = context.grid.surfaces
      .filter((cell) => cell.analysisEnabled && (cell.surface === "ground" || cell.surface === "road"))
      .sort((a, b) => a.row - b.row || a.col - b.col);
    const intentTarget = resolveIntentTarget(context, requirement);
    const targetKeys = new Set(intentTarget.cells.map((cell) => cellKey(cell.row, cell.col)));
    const wantsGreen = includesAny(requirement, ["\u7eff\u5316", "\u7eff\u8272", "\u690d\u7269"]);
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
          const currentValue = greenValues.get(cellKey(target.row, target.col));
          return typeof currentValue === "number" ? sum + (expectedValue - currentValue) / 100 : sum;
        }, 0);
        const targetFootprint = footprintCells.filter((target) => targetKeys.has(cellKey(target.row, target.col)));
        const targetDelta = wantsGreen
          ? deltaFor(targetKeys.size ? targetFootprint : footprintCells) / Math.max(1, targetKeys.size ? targetKeys.size : greenCellCount)
          : 0;
        const globalDelta = wantsGreen ? deltaFor(footprintCells) / greenCellCount : 0;
        return { cell, targetDelta, globalDelta, index };
      })
      .sort((left, right) => right.targetDelta - left.targetDelta || right.globalDelta - left.globalDelta || left.cell.row - right.cell.row || left.cell.col - right.cell.col || left.index - right.index);
    const explicitRemove = includesAny(requirement, ["删除", "移除", "去掉", "清除"]);
    if (explicitRemove) {
      const requestedCode = requirement.match(/\b[A-Z]+[1-9][0-9]*\b/)?.[0];
      const codeMatches = requestedCode ? context.placements.filter((placement) => placement.displayCode === requestedCode) : [];
      const target = requestedCode
        ? codeMatches.length === 1 ? codeMatches[0] : undefined
        : context.placements.find((placement) => requirement.includes(placement.id))
          ?? (context.selectedPlacementId ? context.placements.find((placement) => placement.id === context.selectedPlacementId) : undefined);
      if (!target) {
        unresolvedConstraints.push(intentTarget.clarification ?? "\u8bf7\u660e\u786e\u8981\u5220\u9664\u7684\u7a7a\u95f4\u5355\u5143\u3002");
      } else if (target.locked) {
        unresolvedConstraints.push("\u76ee\u6807\u7a7a\u95f4\u5355\u5143\u5df2\u9501\u5b9a\uff0c\u4e0d\u80fd\u5220\u9664\u3002");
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
          operation: await withOperationId(operationWithoutId, requirement),
          reason: `按你的明确要求移除 ${target.id}。`,
          expectedImpact: "减少一个当前布局单元，其他单元保持不变。",
          risk: "该单元将从当前方案中移除，可通过布局撤销恢复。",
          evidence: [{ kind: "constraint", label: "目标单元", value: target.id }],
          assumptions: []
        });
      }
    } else {
      const wantsMove = includesAny(requirement, ["\u4f18\u5316", "\u6539\u5584", "\u8c03\u6574", "\u65e5\u7167", "\u98ce", "\u5165\u53e3", "\u901a\u884c", "\u6548\u7387"]);
      if (intentTarget.clarification) unresolvedConstraints.push(intentTarget.clarification);
      const requestedCode = requirement.match(/\b[A-Z]+[1-9][0-9]*\b/)?.[0];
      const requestedPlacement = requestedCode ? context.placements.find((placement) => placement.displayCode === requestedCode) : undefined;
      if (requestedPlacement?.locked) unresolvedConstraints.push("\u76ee\u6807\u7a7a\u95f4\u5355\u5143\u5df2\u9501\u5b9a\uff0c\u8bf7\u9009\u62e9\u5176\u4ed6\u5bf9\u8c61\u6216\u533a\u57df\u3002");
      const landscape = context.availableSpaceUnits.find((unit) => unit.category === "landscape");
      const firstUnlocked = context.placements.find((placement) => !placement.locked);
      const candidateCells = landscape ? rankedCells(landscape) : [];
      const evaluatedCandidates = candidateCells.slice(0, this.budget.maxFullAnalysisEvaluations);
      for (let candidateIndex = 0; candidateIndex < evaluatedCandidates.length; candidateIndex += 1) {
        abortIfNeeded(request);
        inspected += 1;
        if (inspected % this.budget.yieldEveryCandidates === 0) await yieldToMainThread();
      }
      const candidateCell = unresolvedConstraints.length === 0 ? evaluatedCandidates[0]?.cell : undefined;
      if (wantsGreen && landscape && candidateCell && context.allowedOperations.includes("add") && context.placements.length < context.constraints.maxPlacedUnits) {
        const placement = {
          id: await makePlacementId(requirement, landscape.id, candidateCell.row, candidateCell.col),
          spaceUnitId: landscape.id,
          row: candidateCell.row,
          col: candidateCell.col,
          rotationDeg: 0
        };
        const operationWithoutId: OperationWithoutId = { kind: "add", placement };
        operations.push({
          operation: await withOperationId(operationWithoutId, requirement),
          reason: "在当前可用网格中增加景观单元，提高绿化覆盖。",
          expectedImpact: "预计提高可用区域的绿化覆盖，同时占用一个网格位置。",
          risk: "新增单元会改变局部通行和其他空间分析结果。",
          evidence: [{ kind: "heuristic", label: "候选网格", value: `${candidateCell.row + 1}-${candidateCell.col + 1}` }],
          assumptions: ["候选景观单元的默认绿化属性可用于当前项目。"]
        });
      } else if (wantsMove && firstUnlocked && candidateCell && context.allowedOperations.includes("move")) {
        const operationWithoutId: OperationWithoutId = {
          kind: "move",
          before: {
            id: firstUnlocked.id,
            spaceUnitId: firstUnlocked.spaceUnitId,
            row: firstUnlocked.row,
            col: firstUnlocked.col,
            rotationDeg: firstUnlocked.rotationDeg,
            locked: firstUnlocked.locked,
            instanceNumber: firstUnlocked.instanceNumber
          },
          after: {
            id: firstUnlocked.id,
            spaceUnitId: firstUnlocked.spaceUnitId,
            row: candidateCell.row,
            col: candidateCell.col,
            rotationDeg: firstUnlocked.rotationDeg,
            locked: firstUnlocked.locked,
            instanceNumber: firstUnlocked.instanceNumber
          }
        };

          operations.push({
            operation: await withOperationId(operationWithoutId, requirement),
            reason: "将第一个未锁定单元移动到确定性筛选出的可用网格。",
            expectedImpact: "为当前目标释放或改善一个可用位置，具体影响需在候选预览中复核。",
            risk: "移动会改变该单元与周边单元的关系，并重新计算空间分析。",
            evidence: [{ kind: "heuristic", label: "候选网格", value: `${candidateCell.row + 1}-${candidateCell.col + 1}` }],
            assumptions: ["目标网格通过当前布局约束校验。"]
          });
      } else if (!landscape && wantsGreen) {
        unresolvedConstraints.push("当前项目没有可用的景观单元。");
      } else if (!firstUnlocked && wantsMove) {
        unresolvedConstraints.push("当前布局没有可调整的未锁定单元。");
      } else if (!wantsMove && !wantsGreen) {
        unresolvedConstraints.push("请补充希望改善的区域、指标或明确操作。");
      }
    }

    const proposalBody = {
      projectId: context.projectId,
      designId: context.designId,
      baseRevisionId: context.workingRevisionId,
      baseLayoutFingerprint: layoutFingerprint,
      baseContextFingerprint: await fingerprintDecisionContext(context),
      userRequirement: requirement,
      operations,
      unresolvedConstraints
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
      summary: operations.length > 0 ? `已生成 ${operations.length} 条可预览调整建议。` : "当前需求还需要更多约束才能形成可执行建议。",
      rationale: operations.length > 0 ? "建议基于当前布局、可用网格和未锁定约束生成。" : "没有在当前约束下找到安全且明确的操作。",
      expectedImpacts: operations.map((item) => item.expectedImpact),
      warnings,
      assumptions: operations.flatMap((item) => item.assumptions),
      unresolvedConstraints,
      operations,
      intentTargetAggregate: intentTarget.aggregate,
      schemaVersion: "1.0.0",
      requestBaseline: {
        contextFingerprint: proposalBody.baseContextFingerprint,
        layoutFingerprint,
        analysisSummary: context.analysisResults
      }
    };
    return parseDecisionProposal(proposal);
  }
}