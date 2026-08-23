export type ViewportRelativeDirection =
  | "top"
  | "top-right"
  | "right"
  | "bottom-right"
  | "bottom"
  | "bottom-left"
  | "left"
  | "top-left";

export type CardinalDirection =
  | "north"
  | "northeast"
  | "east"
  | "southeast"
  | "south"
  | "southwest"
  | "west"
  | "northwest";

export type SpatialDirectionReference = {
  /** Positive angles rotate true north clockwise in screen coordinates. */
  northAngleDeg: number;
  viewportTopCardinal: CardinalDirection;
};

export type ExplicitSpatialAnchor = {
  source: "viewport-relative" | "cardinal";
  matchedText: string;
  viewportDirection?: ViewportRelativeDirection;
  cardinalDirection: CardinalDirection;
  regionId: CardinalDirection;
};

const viewportDirectionAngle: Record<ViewportRelativeDirection, number> = {
  top: 0,
  "top-right": 45,
  right: 90,
  "bottom-right": 135,
  bottom: 180,
  "bottom-left": 225,
  left: 270,
  "top-left": 315
};

const cardinalByIndex: CardinalDirection[] = [
  "north",
  "northeast",
  "east",
  "southeast",
  "south",
  "southwest",
  "west",
  "northwest"
];

const viewportAliases: Array<[ViewportRelativeDirection, string[]]> = [
  ["top-left", ["左上角", "左上方", "左上"]],
  ["top-right", ["右上角", "右上方", "右上"]],
  ["bottom-left", ["左下角", "左下方", "左下"]],
  ["bottom-right", ["右下角", "右下方", "右下"]],
  ["top", ["画布上方", "上方区域", "上面区域", "顶部区域"]],
  ["bottom", ["画布下方", "下方区域", "下面区域", "底部区域"]],
  ["left", ["画布左侧", "左侧区域", "左边区域"]],
  ["right", ["画布右侧", "右侧区域", "右边区域"]]
];

const cardinalAliases: Array<[CardinalDirection, string[]]> = [
  ["northeast", ["东北区域", "东北侧", "东北"]],
  ["northwest", ["西北区域", "西北侧", "西北"]],
  ["southeast", ["东南区域", "东南侧", "东南"]],
  ["southwest", ["西南区域", "西南侧", "西南"]],
  ["north", ["北侧区域", "北侧", "北边", "正北"]],
  ["south", ["南侧区域", "南侧", "南边", "正南"]],
  ["east", ["东侧区域", "东侧", "东边", "正东"]],
  ["west", ["西侧区域", "西侧", "西边", "正西"]]
];

export const NEGATION_MARKERS = ["不是", "并非", "而非", "不要", "排除", "除外", "避免"];

function precededByNegation(message: string, index: number) {
  const prefix = message.slice(Math.max(0, index - 8), index);
  return NEGATION_MARKERS.some((marker) => prefix.endsWith(marker));
}

export function normalizeNorthAngleDeg(value = 0) {
  const normalized = value % 360;
  return normalized < 0 ? normalized + 360 : normalized;
}

export function viewportDirectionToCardinal(
  direction: ViewportRelativeDirection,
  northAngleDeg = 0
): CardinalDirection {
  const clockwiseFromNorth = normalizeNorthAngleDeg(viewportDirectionAngle[direction] - northAngleDeg);
  return cardinalByIndex[Math.round(clockwiseFromNorth / 45) % cardinalByIndex.length];
}

export function buildSpatialDirectionReference(northAngleDeg = 0): SpatialDirectionReference {
  const normalized = normalizeNorthAngleDeg(northAngleDeg);
  return {
    northAngleDeg: normalized,
    viewportTopCardinal: viewportDirectionToCardinal("top", normalized)
  };
}

export function resolveExplicitSpatialAnchor(message: string, northAngleDeg = 0): ExplicitSpatialAnchor | undefined {
  const normalized = message.trim().toLocaleLowerCase();
  for (const [direction, aliases] of viewportAliases) {
    for (const alias of aliases) {
      const index = normalized.indexOf(alias);
      if (index >= 0 && !precededByNegation(normalized, index)) {
        const cardinalDirection = viewportDirectionToCardinal(direction, northAngleDeg);
        return { source: "viewport-relative", matchedText: alias, viewportDirection: direction, cardinalDirection, regionId: cardinalDirection };
      }
    }
  }
  for (const [direction, aliases] of cardinalAliases) {
    for (const alias of aliases) {
      const index = normalized.indexOf(alias);
      // "…而不是东南区域" excludes the diagonal direction; only affirmative
      // mentions anchor the target region.
      if (index >= 0 && !precededByNegation(normalized, index)) {
        return { source: "cardinal", matchedText: alias, cardinalDirection: direction, regionId: direction };
      }
    }
  }
  return undefined;
}

/** Region IDs the message explicitly excludes (negated direction mentions). */
export function resolveNegatedSpatialAnchorRegionIds(message: string): CardinalDirection[] {
  const normalized = message.trim().toLocaleLowerCase();
  const negated: CardinalDirection[] = [];
  for (const [direction, aliases] of cardinalAliases) {
    if (aliases.some((alias) => {
      const index = normalized.indexOf(alias);
      return index >= 0 && precededByNegation(normalized, index);
    })) negated.push(direction);
  }
  return negated;
}

/** Whether the first occurrence of `alias` in `message` is negated. */
export function isNegatedMention(message: string, alias: string) {
  const index = message.trim().toLocaleLowerCase().indexOf(alias.trim().toLocaleLowerCase());
  return index >= 0 && precededByNegation(message.trim().toLocaleLowerCase(), index);
}

export function cardinalDirectionLabel(direction: CardinalDirection, locale: "zh" | "en" = "zh") {
  const labels: Record<CardinalDirection, { zh: string; en: string }> = {
    north: { zh: "北侧", en: "North" },
    northeast: { zh: "东北侧", en: "Northeast" },
    east: { zh: "东侧", en: "East" },
    southeast: { zh: "东南侧", en: "Southeast" },
    south: { zh: "南侧", en: "South" },
    southwest: { zh: "西南侧", en: "Southwest" },
    west: { zh: "西侧", en: "West" },
    northwest: { zh: "西北侧", en: "Northwest" }
  };
  return labels[direction][locale];
}
