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
  ["north", ["北侧区域", "北侧", "北边"]],
  ["south", ["南侧区域", "南侧", "南边"]],
  ["east", ["东侧区域", "东侧", "东边"]],
  ["west", ["西侧区域", "西侧", "西边"]]
];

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
    const matchedText = aliases.find((alias) => normalized.includes(alias));
    if (matchedText) {
      const cardinalDirection = viewportDirectionToCardinal(direction, northAngleDeg);
      return { source: "viewport-relative", matchedText, viewportDirection: direction, cardinalDirection, regionId: cardinalDirection };
    }
  }
  for (const [direction, aliases] of cardinalAliases) {
    const matchedText = aliases.find((alias) => normalized.includes(alias));
    if (matchedText) return { source: "cardinal", matchedText, cardinalDirection: direction, regionId: direction };
  }
  return undefined;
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
