import type { LayoutTransaction } from "@/domain/layout";
import type { PlacedSpaceUnit } from "@/domain/types";
import { applyLayoutTransactionUnchecked, invertLayoutTransaction } from "@/engines/layout-operation-engine";

export type HistoryStep = {
  placedUnits: PlacedSpaceUnit[];
  transaction: LayoutTransaction;
};

export interface LayoutHistoryAdapter {
  clear(): void;
  record(before: PlacedSpaceUnit[], after: PlacedSpaceUnit[], transaction: LayoutTransaction): void;
  undo(current: PlacedSpaceUnit[]): HistoryStep | undefined;
  redo(current: PlacedSpaceUnit[]): HistoryStep | undefined;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly depth: number;
}

type SnapshotEntry = {
  before: PlacedSpaceUnit[];
  after: PlacedSpaceUnit[];
  transaction: LayoutTransaction;
};

function cloneLayout(placedUnits: PlacedSpaceUnit[]) {
  return placedUnits.map((placement) => ({ ...placement }));
}

export class LegacySnapshotHistory implements LayoutHistoryAdapter {
  private past: SnapshotEntry[] = [];
  private future: SnapshotEntry[] = [];

  constructor(private readonly limit = 50) {}

  clear() {
    this.past = [];
    this.future = [];
  }

  snapshot() {
    return { past: [...this.past], future: [...this.future] };
  }

  restore(snapshot: { past: SnapshotEntry[]; future: SnapshotEntry[] }) {
    this.past = [...snapshot.past];
    this.future = [...snapshot.future];
  }

  record(before: PlacedSpaceUnit[], after: PlacedSpaceUnit[], transaction: LayoutTransaction) {
    this.past = [...this.past, {
      before: cloneLayout(before),
      after: cloneLayout(after),
      transaction
    }].slice(-this.limit);
    this.future = [];
  }

  undo(_current: PlacedSpaceUnit[]) {
    const entry = this.past.pop();
    if (!entry) return undefined;
    this.future.unshift(entry);
    return { placedUnits: cloneLayout(entry.before), transaction: entry.transaction };
  }

  redo(_current: PlacedSpaceUnit[]) {
    const entry = this.future.shift();
    if (!entry) return undefined;
    this.past.push(entry);
    return { placedUnits: cloneLayout(entry.after), transaction: entry.transaction };
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  get depth() {
    return this.past.length;
  }
}

export class OperationHistory implements LayoutHistoryAdapter {
  private past: LayoutTransaction[] = [];
  private future: LayoutTransaction[] = [];

  constructor(private readonly limit = 50) {}

  clear() {
    this.past = [];
    this.future = [];
  }

  record(_before: PlacedSpaceUnit[], _after: PlacedSpaceUnit[], transaction: LayoutTransaction) {
    this.past = [...this.past, transaction].slice(-this.limit);
    this.future = [];
  }

  snapshot() {
    return { past: [...this.past], future: [...this.future] };
  }

  restore(snapshot: { past: LayoutTransaction[]; future: LayoutTransaction[] }) {
    this.past = [...snapshot.past];
    this.future = [...snapshot.future];
  }

  undo(current: PlacedSpaceUnit[]) {
    const transaction = this.past.pop();
    if (!transaction) return undefined;
    this.future.unshift(transaction);
    return {
      placedUnits: applyLayoutTransactionUnchecked(current, invertLayoutTransaction(transaction)),
      transaction
    };
  }

  redo(current: PlacedSpaceUnit[]) {
    const transaction = this.future.shift();
    if (!transaction) return undefined;
    this.past.push(transaction);
    return {
      placedUnits: applyLayoutTransactionUnchecked(current, transaction),
      transaction
    };
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  get depth() {
    return this.past.length;
  }
}
