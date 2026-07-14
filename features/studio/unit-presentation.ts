import type { BaseUnit, SpaceUnit, UnitCategory } from "@/domain/types";

const categoryFallbackColors: Record<UnitCategory, string> = {
  building: "#2563eb",
  landscape: "#16a34a",
  custom: "#64748b"
};

export function getUnitDisplayColor(unit: Pick<BaseUnit | SpaceUnit, "category" | "fallbackColor">): string {
  return unit.fallbackColor ?? categoryFallbackColors[unit.category];
}

export function formatUnitHeight(heightM: number | undefined, locale: "zh" | "en"): string {
  if (heightM === undefined) {
    return locale === "zh" ? "不适用" : "N/A";
  }
  return `${heightM}m`;
}