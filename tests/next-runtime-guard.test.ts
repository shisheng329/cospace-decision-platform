import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  acquireNextLock,
  canonicalRepoPath,
  lockPathFor,
  releaseNextLock,
  repositoryLockKey,
  REQUIRED_NODE_VERSION,
  updateLockChild
} from "@/scripts/next-runtime-guard.mjs";

// A stale-lock fixture must never overwrite a running Studio's real Next lock.
const repoRoot = mkdtempSync(join(tmpdir(), "cospace-lock-test-"));
afterAll(() => rmdirSync(repoRoot));
const acquired: Array<ReturnType<typeof acquireNextLock>> = [];

afterEach(() => {
  for (const lock of acquired.splice(0)) releaseNextLock(lock);
  vi.restoreAllMocks();
});

describe("Next runtime guard", () => {
  it("pins the exact supported Node version", () => {
    expect(REQUIRED_NODE_VERSION).toBe("v22.23.1");
  });

  it("canonicalizes equivalent repository paths into one lock key", () => {
    expect(repositoryLockKey(repoRoot)).toBe(repositoryLockKey(`${repoRoot}\\`));
    expect(canonicalRepoPath(repoRoot).toLocaleLowerCase()).toBe(canonicalRepoPath(`${repoRoot}\\`).toLocaleLowerCase());
  });

  it("refuses a concurrent owner and lets only the owner release", () => {
    const lock = acquireNextLock(repoRoot, "dev", { lockId: "owner-a", ownerToken: "secret-a" });
    acquired.push(lock);
    updateLockChild(lock, process.pid);
    expect(() => acquireNextLock(repoRoot, "build", { lockId: "owner-b", ownerToken: "secret-b" })).toThrow(/owns shared \.next/);
    expect(releaseNextLock({ ...lock, ownerToken: "wrong" })).toBe(false);
    expect(existsSync(lock.lockPath)).toBe(true);
    expect(releaseNextLock(lock)).toBe(true);
    acquired.pop();
  });

  it("recovers a lock only after both recorded processes are dead", () => {
    const lockPath = lockPathFor(repoRoot);
    writeFileSync(lockPath, JSON.stringify({ lockId: "stale", ownerToken: "stale-token", launcherPid: 2147483646, childPid: 2147483645, mode: "dev" }), "utf8");
    const replacement = acquireNextLock(repoRoot, "build", { lockId: "replacement", ownerToken: "replacement-token" });
    acquired.push(replacement);
    expect(JSON.parse(readFileSync(lockPath, "utf8"))).toMatchObject({ lockId: "replacement", mode: "build" });
  });
});
