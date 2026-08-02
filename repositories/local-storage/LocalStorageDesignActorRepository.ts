import type { DesignActor } from "@/domain/design";

export const DESIGN_ACTOR_STORAGE_KEY = "cospace.design-actor.v1";

function resolveStorage(explicit?: Storage) {
  if (explicit) return explicit;
  return typeof window === "undefined" ? undefined : window.localStorage;
}

function createActorId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return `local-${crypto.randomUUID()}`;
  return `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export class LocalStorageDesignActorRepository {
  constructor(private readonly explicitStorage?: Storage) {}

  getCurrentActor(): DesignActor {
    const storage = resolveStorage(this.explicitStorage);
    const stored = storage?.getItem(DESIGN_ACTOR_STORAGE_KEY);
    if (stored) return { id: stored, kind: "local-browser" };
    const id = createActorId();
    storage?.setItem(DESIGN_ACTOR_STORAGE_KEY, id);
    return { id, kind: "local-browser" };
  }
}
