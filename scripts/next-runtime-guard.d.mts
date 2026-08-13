export const REQUIRED_NODE_VERSION: "v22.23.1";

export type NextLock = {
  lockPath: string;
  lockId: string;
  ownerToken: string;
  record: Record<string, unknown>;
};

export function canonicalRepoPath(repoRoot: string): string;
export function repositoryLockKey(repoRoot: string): string;
export function processIsAlive(pid: number): boolean;
export function lockPathFor(repoRoot: string): string;
export function acquireNextLock(repoRoot: string, mode: string, identity?: {
  lockId?: string;
  ownerToken?: string;
  launcherPid?: number;
  childPid?: number;
}): NextLock;
export function updateLockChild(lock: NextLock, childPid: number | undefined): void;
export function releaseNextLock(lock: NextLock): boolean;
