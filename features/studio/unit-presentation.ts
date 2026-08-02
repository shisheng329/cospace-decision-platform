import type { BaseUnit, SpaceUnit, UnitCategory } from "@/domain/types";
import { formatLengthM } from "@/features/space-units/unit-formatters";

const categoryFallbackColors: Record<UnitCategory, string> = {
  building: "#cbd5e1",
  landscape: "#78966e",
  custom: "#8b9aae"
};

export function getUnitDisplayColor(unit: Pick<BaseUnit | SpaceUnit, "category" | "fallbackColor">): string {
  return unit.fallbackColor ?? categoryFallbackColors[unit.category];
}

export function formatUnitHeight(heightM: number | undefined, locale: "zh" | "en"): string {
  return formatLengthM(heightM, locale);
}
