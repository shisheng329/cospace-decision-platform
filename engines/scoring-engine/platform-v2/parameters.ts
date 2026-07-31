import type { ScoringParameter, ScoringParameterValue, ScoringTargetSet } from "@/domain/types";

export class MissingScoringParameterError extends Error {
  constructor(id: string) { super(`Missing scoring parameter: ${id}`); this.name = "MissingScoringParameterError"; }
}

export class ScoringParameterResolver {
  private readonly parameters: Map<string, ScoringParameter>;
  constructor(targets: ScoringTargetSet) { this.parameters = new Map(targets.parameters.map((parameter) => [parameter.id, parameter])); }
  get(id: string): ScoringParameterValue { const parameter = this.parameters.get(id); if (!parameter) throw new MissingScoringParameterError(id); return parameter.value; }
  getNumber(id: string): number { const value = this.get(id); if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Scoring parameter ${id} must be a finite number`); return value; }
  getString(id: string): string { const value = this.get(id); if (typeof value !== "string") throw new Error(`Scoring parameter ${id} must be a string`); return value; }
  getBoolean(id: string): boolean { const value = this.get(id); if (typeof value !== "boolean") throw new Error(`Scoring parameter ${id} must be a boolean`); return value; }
  getNumberList(id: string): number[] { const value = this.get(id); if (!Array.isArray(value)) throw new Error(`Scoring parameter ${id} must be a number list`); const result: number[] = []; for (const item of value) { if (typeof item !== "number" || !Number.isFinite(item)) throw new Error(`Scoring parameter ${id} must be a number list`); result.push(item); } return result; }
  getStringList(id: string): string[] { const value = this.get(id); if (!Array.isArray(value)) throw new Error(`Scoring parameter ${id} must be a string list`); const result: string[] = []; for (const item of value) { if (typeof item !== "string") throw new Error(`Scoring parameter ${id} must be a string list`); result.push(item); } return result; }
}