import type { Locale, UnitCategory } from "@/domain/types";

const notAvailable = {
  zh: "不适用",
  en: "N/A"
} satisfies Record<Locale, string>;

const notProvided = {
  zh: "待提供",
  en: "Not provided"
} satisfies Record<Locale, string>;

function formatNumber(value: number): string {
  return Number.isInteger(value) ? `${value}` : `${Math.round(value * 10) / 10}`;
}

export function formatLengthM(value: number | undefined, locale: Locale): string {
  return value === undefined ? notAvailable[locale] : `${formatNumber(value)}m`;
}

export function formatAreaM2(value: number | undefined, locale: Locale): string {
  return value === undefined ? notAvailable[locale] : `${formatNumber(value)}m²`;
}

export function formatRatio(value: number | undefined, locale: Locale): string {
  if (value === undefined) {
    return notProvided[locale];
  }
  const normalized = value > 1 ? value : value * 100;
  return `${Math.round(normalized)}%`;
}

export function formatCapacity(value: number | undefined, locale: Locale): string {
  if (value === undefined) {
    return notProvided[locale];
  }
  return locale === "zh" ? `${formatNumber(value)} 人` : `${formatNumber(value)} people`;
}

export function formatFloors(value: number | undefined, locale: Locale): string {
  if (value === undefined) {
    return notAvailable[locale];
  }
  return locale === "zh" ? `${formatNumber(value)} 层` : `${formatNumber(value)} floors`;
}

export function formatGridCells(value: number, locale: Locale): string {
  return locale === "zh" ? `${value} 格` : `${value} cells`;
}

export function formatBounds(w: number, h: number, locale: Locale): string {
  return locale === "zh" ? `${w} × ${h} 格` : `${w} × ${h} cells`;
}

export function categoryLabel(category: UnitCategory, locale: Locale): string {
  if (category === "building") return locale === "zh" ? "建筑" : "Building";
  if (category === "landscape") return locale === "zh" ? "景观" : "Landscape";
  return locale === "zh" ? "自定义" : "Custom";
}
