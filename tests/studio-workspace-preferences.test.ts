import { afterEach, describe, expect, it, vi } from "vitest";
import { readStoredWorkspaceLayout, studioWorkspaceLayoutStorageKey } from "@/features/studio/StudioLayout";

function storage(values: Record<string, string>) {
  return { get length() { return Object.keys(values).length; }, clear: () => undefined, getItem: (key: string) => values[key] ?? null, key: (index: number) => Object.keys(values)[index] ?? null, removeItem: (key: string) => { delete values[key]; }, setItem: (key: string, value: string) => { values[key] = value; } } satisfies Storage;
}

describe("studio workspace view preference", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("restores a valid axonometric preference and falls back to 2D for invalid saved state", () => {
    const key = studioWorkspaceLayoutStorageKey("project-a");
    vi.stubGlobal("window", { localStorage: storage({ [key]: JSON.stringify({ viewMode: "axonometric" }) }) });
    expect(readStoredWorkspaceLayout("project-a").viewMode).toBe("axonometric");
    window.localStorage.setItem(key, JSON.stringify({ viewMode: "invalid" }));
    expect(readStoredWorkspaceLayout("project-a").viewMode).toBe("2d");
  });
});