export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
export const clampScore = (value: number) => Math.min(100, Math.max(0, value));

export function normalizedWeightedAverage(items: Array<{ value: number; weight: number }>): number | undefined {
  const valid = items.filter((item) => Number.isFinite(item.value) && Number.isFinite(item.weight) && item.weight > 0);
  const weight = valid.reduce((sum, item) => sum + item.weight, 0);
  if (weight <= 0) return undefined;
  return valid.reduce((sum, item) => sum + item.value * item.weight, 0) / weight;
}

export function calculateTheoreticalMaxSse(target: number[]): number {
  if (target.length === 0) return 0;
  return 1 - 2 * Math.min(...target) + target.reduce((sum, value) => sum + value * value, 0);
}

export function distributionScore(actual: number[], target: number[]): { score: number; sse: number; sseMax: number } | undefined {
  const total = actual.reduce((sum, value) => sum + value, 0);
  const targetTotal = target.reduce((sum, value) => sum + value, 0);
  if (total <= 0 || targetTotal <= 0 || actual.length !== target.length) return undefined;
  const normalizedActual = actual.map((value) => value / total);
  const normalizedTarget = target.map((value) => value / targetTotal);
  const sse = normalizedActual.reduce((sum, value, index) => sum + (value - normalizedTarget[index]) ** 2, 0);
  const sseMax = calculateTheoreticalMaxSse(normalizedTarget);
  if (sseMax <= 0) return undefined;
  return { score: clampScore(100 * clamp01(1 - sse / sseMax)), sse, sseMax };
}