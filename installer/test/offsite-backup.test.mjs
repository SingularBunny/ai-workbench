// node --test 'installer/test/*.test.mjs' (no dependencies).
// N40: restic-sidecar offsite backup. The installer provisions a user timer that ships the local
// session snapshot + Claude Code transcripts + a memory copy to a restic repository (any backend:
// s3/R2, sftp, rclone, local path). Secrets never touch the unit file — the wrapper reads the repo
// string and password from the owner's ~/.openclaw/.env at run time.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { OFFSITE_BACKUP_TIMER, offsiteBackupSteps, offsiteRemoteNeedsRclone } from "../lib.mjs";
import { SYSTEM_TOOLS, systemToolsPlan } from "../system-tools.mjs";
import { resolveBackupPaths, resticBackupArgv, resticForgetArgv } from "../../migrate/offsite-backup.mjs";

const unitDir = "/home/u/.config/systemd/user";
const base = {
  remote: "s3:https://acct.r2.cloudflarestorage.com/aiwb-backup",
  platform: "linux",
  systemctl: true,
  unitDir,
  node: "/home/u/.openclaw/tools/node/bin/node",
  script: "/opt/ai-workbench/migrate/offsite-backup.mjs",
  pathDirs: ["/home/u/.openclaw/bin", "/usr/local/bin", "/usr/bin", "/bin"],
};
const timerPath = path.join(unitDir, `${OFFSITE_BACKUP_TIMER}.timer`);
const servicePath = path.join(unitDir, `${OFFSITE_BACKUP_TIMER}.service`);

test("offsite backup: a user timer for each restic backend", () => {
  for (const remote of [
    "s3:https://acct.r2.cloudflarestorage.com/aiwb-backup",
    "sftp:user@host:/srv/aiwb-backup",
    "rclone:gdrive:aiwb-backup",
    "/mnt/nas/aiwb-backup",
  ]) {
    const [step, ...rest] = offsiteBackupSteps({ ...base, remote });
    assert.equal(rest.length, 0, `one step for ${remote}`);
    assert.equal(step.kind, "timer");
    assert.equal(step.id, OFFSITE_BACKUP_TIMER);
    const unit = step.files[servicePath];
    const timer = step.files[timerPath];
    assert.ok(unit && timer, "service + timer written");
    assert.match(unit, /Type=oneshot/);
    assert.match(timer, /OnUnitActiveSec=/);
    // The restic repo string and secrets must NOT be baked into the unit — the wrapper reads .env.
    assert.doesNotMatch(unit, /RESTIC_PASSWORD|AWS_|SECRET/i);
    assert.ok(!unit.includes(remote), "repo string stays out of the unit (wrapper reads it from .env)");
    assert.ok(unit.includes(`${base.node} ${base.script}`), "runs the wrapper with the installed node");
  }
});

test("offsite backup: nothing without a remote; skip off Linux or without user systemd", () => {
  assert.deepEqual(offsiteBackupSteps({ ...base, remote: "" }), []);
  assert.deepEqual(offsiteBackupSteps({ ...base, remote: undefined }), []);
  for (const over of [{ platform: "darwin" }, { systemctl: false }]) {
    const [step] = offsiteBackupSteps({ ...base, ...over });
    assert.equal(step.kind, "skip");
    assert.ok(step.reason.includes("offsite-backup"), "skip points at the wrapper to run by hand");
  }
});

test("offsite backup: rclone backend is detected", () => {
  assert.equal(offsiteRemoteNeedsRclone("rclone:gdrive:aiwb"), true);
  assert.equal(offsiteRemoteNeedsRclone("s3:https://x/b"), false);
  assert.equal(offsiteRemoteNeedsRclone("/mnt/nas/b"), false);
  assert.equal(offsiteRemoteNeedsRclone(""), false);
});

test("system tools: restic is required once an offsite remote is set; rclone only for an rclone remote", () => {
  const restic = SYSTEM_TOOLS.find((t) => t.cmd === "restic");
  const rclone = SYSTEM_TOOLS.find((t) => t.cmd === "rclone");
  assert.ok(restic && rclone, "restic and rclone are declared system tools");
  assert.equal(restic.when({ offsiteBackup: true }), true);
  assert.equal(restic.when({ offsiteBackup: false }), false);
  assert.equal(rclone.when({ offsiteBackup: true, offsiteBackupRclone: true }), true);
  assert.equal(rclone.when({ offsiteBackup: true, offsiteBackupRclone: false }), false);
  // Package names exist for every supported manager.
  for (const mgr of ["apt", "dnf", "pacman", "brew"]) {
    assert.ok(Array.isArray(restic.packages[mgr]), `restic has ${mgr} package`);
  }
  // systemToolsPlan lists restic as missing when the remote is set and restic is absent.
  const plan = systemToolsPlan({
    ctx: { office: false, knowledge: false, vulkanEmbeddings: false, offsiteBackup: true, offsiteBackupRclone: false },
    which: (cmd) => cmd !== "restic", env: {},
  });
  assert.ok(plan.missing.some((m) => m.cmd === "restic"), "restic flagged missing");
  assert.ok(!plan.missing.some((m) => m.cmd === "rclone"), "rclone not flagged for a non-rclone remote");
});

test("wrapper helpers: back up only existing paths; restic argv carries excludes and retention", () => {
  const exists = new Set(["/snap", "/cc/transcripts", "/mem"]);
  const paths = resolveBackupPaths(
    { workbenchBackup: "/snap", transcripts: "/cc/transcripts", memory: "/mem", missing: "/gone" },
    (p) => exists.has(p),
  );
  assert.deepEqual(paths, ["/snap", "/cc/transcripts", "/mem"]);

  const argv = resticBackupArgv({ paths, excludes: ["*/scratchpad/*", "*/tool-results/*"] });
  assert.equal(argv[0], "backup");
  assert.ok(argv.includes("/snap") && argv.includes("/mem"));
  assert.ok(argv.includes("--exclude") && argv.includes("*/scratchpad/*"), "excludes transient dirs");

  const forget = resticForgetArgv({ keepDaily: 7, keepWeekly: 4, keepMonthly: 6 });
  assert.equal(forget[0], "forget");
  assert.ok(forget.includes("--keep-daily") && forget.includes("7"));
  assert.ok(forget.includes("--prune"), "prune reclaims space");
});
