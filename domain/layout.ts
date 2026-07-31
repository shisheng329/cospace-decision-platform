import type { PlacedSpaceUnit, PlacementStatus } from "./types";

export type LayoutOperationSource = "user" | "candidate" | "restore" | "system";

type PlacementTransition = {
  before: PlacedSpaceUnit;
  after: PlacedSpaceUnit;
};

export type LayoutOperation =
  | { id: string; kind: "add"; placement: PlacedSpaceUnit }
  | { id: string; kind: "remove"; placement: PlacedSpaceUnit }
  | ({ id: string; kind: "move" } & PlacementTransition)
  | ({ id: string; kind: "rotate" } & PlacementTransition)
  | ({ id: string; kind: "set-locked" } & PlacementTransition);

export type LayoutTransaction = {
  id: string;
  label: string;
  source: LayoutOperationSource;
  operations: LayoutOperation[];
  createdAt: string;
};

export type LayoutOperationStatus =
  | PlacementStatus
  | "locked"
  | "not_found"
  | "already_exists"
  | "stale_operation"
  | "invalid_transaction";

export type LayoutTransactionResult =
  | { ok: true; status: "valid"; placedUnits: PlacedSpaceUnit[] }
  | { ok: false; status: Exclude<LayoutOperationStatus, "valid">; operationId?: string; placedUnits: PlacedSpaceUnit[] };
