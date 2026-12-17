#!/usr/bin/env node
// N40: offsite backup of sessions, Claude Code transcripts and memory via restic, run by the installer
// timer (aiwb-offsite-backup). The repository string and its password/credentials are read from the
// owner's ~/.openclaw/.env at run time (WORKBENCH_BACKUP_REMOTE, RESTIC_PASSWORD_FILE / RESTIC_PASSWORD,
// and the backend's own vars such as AWS_ACCESS_KEY_ID) — never baked into the systemd unit. The paths to
// back up come as repeated --path arguments; only the ones that exist on disk are sent. restic deduplicates
// and compresses, so the same paths every run cost little. A missing restic, an unreachable repo or an
// unset remote is reported and exits non-zero without touching anything; it never throws past main().
//
// Usage (the timer): node migrate/offsite-backup.mjs --path <dir> [--path <dir> ...]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Repos handled through rclone's backend need the rclone binary too (restic shells out to it). */
export function offsiteRemoteNeedsRclone(remote) {
  return String(remote ?? "").startsWith("rclone:");
}

/** Keep only the candidate paths that currently exist, in order, de-duplicated. */
export function resolveBackupPaths(candidates, exists = existsSync) {
  const seen = new Set();
  const out = [];
  for (const value of Object.values(candidates ?? {})) {
    if (typeof value !== "string" || !value) continue;
    const p = path.resolve(value);
    if (seen.has(p) || !exists(p)) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
}

/** `restic backup` argv: the paths, then one --exclude per pattern (transient scratch, tool results). */
export function resticBackupArgv({ paths = [], excludes = [] }) {
  return ["backup", ...paths, ...excludes.flatMap((pattern) => ["--exclude", pattern])];
}

/** `restic forget --prune` argv with daily/weekly/monthly retention buckets. */
export function resticForgetArgv({ keepDaily = 7, keepWeekly = 4, keepMonthly = 6 } = {}) {
  return [
    "forget",
    "--keep-daily", String(keepDaily),
    "--keep-weekly", String(keepWeekly),
    "--keep-monthly", String(keepMonthly),
    "--prune",
  ];
}

export const DEFAULT_EXCLUDES = ["*/scratchpad/*", "*/tool-results/*", "*/.memory-snapshots/*"];

/** Parse repeated --path arguments. */
export function parsePathArgs(argv) {
  const paths = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--path" && argv[i + 1]) paths.push(argv[++i]);
  }
  return paths;
}

/** Minimal KEY=VALUE reader for ~/.openclaw/.env (quotes stripped); never throws. */
export function readEnvFile(file) {
  const out = {};
  try {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (!m) continue;
      out[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    // No .env, or unreadable: caller falls back to process.env.
  }
  return out;
}

function main(argv) {
  const home = os.homedir();
  const fileEnv = readEnvFile(path.join(process.env.OPENCLAW_STATE_DIR || path.join(home, ".openclaw"), ".env"));
  const env = { ...fileEnv, ...process.env };
  const remote = (env.WORKBENCH_BACKUP_REMOTE || "").trim();
  if (!remote) {
    console.error("offsite-backup: WORKBENCH_BACKUP_REMOTE is not set; nothing to do.");
    return 1;
  }
  const paths = resolveBackupPaths(parsePathArgs(argv).reduce((a, p, i) => ((a[`p${i}`] = p), a), {}));
  if (!paths.length) {
    console.error("offsite-backup: none of the given --path targets exist; nothing to back up.");
    return 1;
  }
  const resticEnv = {
    ...env,
    RESTIC_REPOSITORY: remote,
    ...(env.RESTIC_PASSWORD_FILE ? { RESTIC_PASSWORD_FILE: env.RESTIC_PASSWORD_FILE } : {}),
  };
  const run = (args, { allowFail = false } = {}) => {
    try {
      execFileSync("restic", args, { env: resticEnv, stdio: ["ignore", "inherit", "inherit"] });
      return true;
    } catch (error) {
      if (!allowFail) throw error;
      return false;
    }
  };
  try {
    // Initialise the repo once; a repo that already exists makes `init` fail, which is fine.
    if (!run(["cat", "config"], { allowFail: true })) run(["init"], { allowFail: true });
    run(resticBackupArgv({ paths, excludes: DEFAULT_EXCLUDES }));
    run(resticForgetArgv(), { allowFail: true });
    console.error(`offsite-backup: sent ${paths.length} path(s) to restic repository.`);
    return 0;
  } catch (error) {
    console.error(`offsite-backup: restic failed: ${error?.message ?? error}`);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exit(main(process.argv.slice(2)));
}
