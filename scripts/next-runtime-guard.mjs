import { createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const REQUIRED_NODE_VERSION = "v22.23.1";

export function canonicalRepoPath(repoRoot) {
  let real = realpathSync.native(repoRoot).replace(/[\\/]+/g, sep).replace(/[\\/]+$/, "");
  if (process.platform === "win32") real = real[0]?.toLowerCase() + real.slice(1);
  return real;
}

export function repositoryLockKey(repoRoot) {
  return createHash("sha256").update(canonicalRepoPath(repoRoot)).digest("hex");
}

export function processIsAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error?.code === "ESRCH") return false;
    if (error?.code === "EPERM") return true;
    throw error;
  }
}

export function lockPathFor(repoRoot) {
  return join(tmpdir(), `cospace-next-${repositoryLockKey(repoRoot)}.lock`);
}

function readLock(lockPath) {
  return JSON.parse(readFileSync(lockPath, "utf8"));
}

function staleLock(lock) {
  return !processIsAlive(lock.launcherPid) && (!lock.childPid || !processIsAlive(lock.childPid));
}

export function acquireNextLock(repoRoot, mode, identity = {}) {
  const repoRealPath = canonicalRepoPath(repoRoot);
  const lockPath = lockPathFor(repoRoot);
  const lockId = identity.lockId ?? randomUUID();
  const ownerToken = identity.ownerToken ?? randomUUID();
  const initial = {
    lockId,
    ownerToken,
    launcherPid: identity.launcherPid ?? process.pid,
    childPid: identity.childPid,
    mode,
    nodeVersion: process.version,
    repoRealPath,
    startedAt: new Date().toISOString()
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let descriptor;
    try {
      descriptor = openSync(lockPath, "wx");
      writeFileSync(descriptor, JSON.stringify(initial, null, 2), "utf8");
      closeSync(descriptor);
      return { lockPath, lockId, ownerToken, record: initial };
    } catch (error) {
      if (descriptor !== undefined) closeSync(descriptor);
      if (error?.code !== "EEXIST") throw error;
      let existing;
      try {
        existing = readLock(lockPath);
      } catch {
        throw new Error(`Next build lock is unreadable and was not removed safely: ${lockPath}`);
      }
      if (!staleLock(existing)) {
        throw new Error(`Next ${mode} refused: ${existing.mode ?? "another process"} owns shared .next (launcher PID ${existing.launcherPid}, child PID ${existing.childPid ?? "pending"}).`);
      }
      const reread = readLock(lockPath);
      if (reread.lockId !== existing.lockId || reread.ownerToken !== existing.ownerToken) {
        throw new Error("Next build lock changed while checking staleness; refusing to remove it.");
      }
      unlinkSync(lockPath);
    }
  }
  throw new Error("Unable to acquire the Next build lock.");
}

export function updateLockChild(lock, childPid) {
  const current = readLock(lock.lockPath);
  if (current.lockId !== lock.lockId || current.ownerToken !== lock.ownerToken) throw new Error("Next build lock ownership changed before child startup.");
  writeFileSync(lock.lockPath, JSON.stringify({ ...current, childPid }, null, 2), "utf8");
}

export function releaseNextLock(lock) {
  if (!existsSync(lock.lockPath)) return false;
  const current = readLock(lock.lockPath);
  if (current.lockId !== lock.lockId || current.ownerToken !== lock.ownerToken) return false;
  unlinkSync(lock.lockPath);
  return true;
}

function commandFor(mode) {
  if (mode === "dev") return ["dev"];
  if (mode === "dev:study") return ["dev", "--hostname", "127.0.0.1"];
  if (mode === "dev:cospace") return ["dev", "--turbopack", "-p", "3001"];
  if (mode === "dev:cospace:webpack") return ["dev", "-p", "3001"];
  if (mode === "build") return ["build"];
  if (mode === "start") return ["start"];
  throw new Error(`Unsupported Next launcher mode: ${mode}`);
}

async function main() {
  const mode = process.argv[2];
  if (process.version !== REQUIRED_NODE_VERSION) {
    throw new Error(`CoSpace requires Node ${REQUIRED_NODE_VERSION}; current version is ${process.version}. Prepend C:\\tmp\\codex-node-22\\node-v22.23.1-win-x64 to PATH and retry.`);
  }
  const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
  const lock = acquireNextLock(repoRoot, mode);
  const nextEntry = join(repoRoot, "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextEntry, ...commandFor(mode)], {
    cwd: repoRoot,
    env: process.env,
    stdio: "inherit",
    windowsHide: true
  });
  updateLockChild(lock, child.pid);
  const forward = (signal) => { if (!child.killed) child.kill(signal); };
  process.once("SIGINT", forward);
  process.once("SIGTERM", forward);
  child.once("error", (error) => {
    releaseNextLock(lock);
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
  child.once("exit", (code, signal) => {
    releaseNextLock(lock);
    if (signal) process.kill(process.pid, signal);
    else process.exitCode = code ?? 1;
  });
}

const invokedDirectly = process.argv[1] && basename(process.argv[1]) === basename(fileURLToPath(import.meta.url));
if (invokedDirectly) main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
