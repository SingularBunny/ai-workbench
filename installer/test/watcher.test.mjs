// node --test 'installer/test/*.test.mjs' (no dependencies).
// N37: the memory snapshot watcher installs as a resident user service (not a timer). These tests
// cover the plan step it produces, and that the manifest records it and uninstall removes it.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import { SNAPSHOT_WATCHER, snapshotWatcherSteps, mergeManifest, uninstallPlan } from "../lib.mjs";

const unitDir = "/home/u/.config/systemd/user";
const base = {
  dir: "/p/shared",
  pluginDir: "/plugins/aiwb-plugins/shared-memory",
  platform: "linux",
  systemctl: true,
  unitDir,
  node: "/home/u/.openclaw/tools/node/bin/node",
  pathDirs: ["/home/u/.openclaw/bin", "/usr/local/bin", "/usr/bin", "/bin"],
};
const unitPath = path.join(unitDir, `${SNAPSHOT_WATCHER}.service`);

test("snapshot watcher: a resident service unit for the shared memory folder", () => {
  const [step, ...rest] = snapshotWatcherSteps(base);
  assert.equal(rest.length, 0);
  assert.equal(step.kind, "service");
  assert.equal(step.id, SNAPSHOT_WATCHER);
  const unit = step.files[unitPath];
  assert.ok(unit, "unit file is written under the user systemd dir");
  // A long-running service, not a oneshot/timer.
  assert.match(unit, /Type=simple/);
  assert.match(unit, /WantedBy=default\.target/);
  assert.doesNotMatch(unit, /\[Timer\]/);
  assert.match(unit, /^ExecStart=/mu);
});

test("snapshot watcher: ExecStart runs memory-snapshot-watch-main.js from the plugin dir with the installed node", () => {
  const unit = snapshotWatcherSteps(base)[0].files[unitPath];
  assert.ok(unit.includes(`ExecStart=${base.node} ${path.join(base.pluginDir, "memory-snapshot-watch-main.js")}`),
    `ExecStart should name node + the entrypoint; got:\n${unit}`);
  assert.ok(unit.includes(`Environment=PATH=${base.pathDirs.join(":")}`), "PATH is injected so git is found");
  assert.match(unit, /After=openclaw-gateway\.service/);
  assert.match(unit, /Restart=on-failure/);
});

test("snapshot watcher: nothing without a shared memory folder or without the plugin", () => {
  assert.deepEqual(snapshotWatcherSteps({ ...base, dir: null }), []);
  assert.deepEqual(snapshotWatcherSteps({ ...base, pluginDir: null }), []);
});

test("snapshot watcher: skip with a reason off Linux or without user systemd", () => {
  for (const over of [{ platform: "darwin" }, { systemctl: false }]) {
    const [step] = snapshotWatcherSteps({ ...base, ...over });
    assert.equal(step.kind, "skip");
    assert.ok(step.reason.includes("install-watcher-service.sh"), "skip points at the manual script");
  }
});

test("manifest records our service; a pre-existing one is left alone", () => {
  const services = { [SNAPSHOT_WATCHER]: { absent: true, files: [unitPath] } };
  const m = mergeManifest(null, { config: {}, plugins: {}, services }, { now: "2026-12-17T00:00:00Z" });
  assert.deepEqual(m.services[SNAPSHOT_WATCHER], { absent: true, files: [unitPath] });

  // A service that existed before us is recorded as existed and uninstall keeps it.
  const kept = mergeManifest(null, { config: {}, plugins: {}, services: { [SNAPSHOT_WATCHER]: { existed: true } } },
    { now: "2026-12-17T00:00:00Z" });
  assert.deepEqual(kept.services[SNAPSHOT_WATCHER], { existed: true });
});

test("uninstall removes our service and keeps a pre-existing one", () => {
  const absent = uninstallPlan({ config: {}, plugins: {}, services: { [SNAPSHOT_WATCHER]: { absent: true, files: [unitPath] } } },
    { workbenchDir: "/w" });
  const rm = absent.find((s) => s.kind === "service-remove");
  assert.ok(rm, "an absent-before service gets a service-remove step");
  assert.equal(rm.name, SNAPSHOT_WATCHER);
  assert.deepEqual(rm.files, [unitPath]);

  const existed = uninstallPlan({ config: {}, plugins: {}, services: { [SNAPSHOT_WATCHER]: { existed: true } } },
    { workbenchDir: "/w" });
  assert.ok(existed.some((s) => s.kind === "keep" && s.id.includes(SNAPSHOT_WATCHER)), "a pre-existing service is kept");
  assert.ok(!existed.some((s) => s.kind === "service-remove"));
});
