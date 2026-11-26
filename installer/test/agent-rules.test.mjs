import assert from "node:assert/strict";
import test from "node:test";

import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { AGENT_RULES_TARGETS, agentRulesBlock, agentRulesSteps, applyRulesBlock, isSymlink, mainMemoryRuntime, REMOTE_ACP_AGENTS, removeAgentRules, removeRulesBlock, RULES_BEGIN, RULES_END, writeAgentRules } from "../agent-rules.mjs";
import * as REAL from "../../openclaw/workbench.config.mjs";
import { formatPlan, mergeManifest, uninstallPlan } from "../lib.mjs";

const home = "/home/u";
const file = "/home/u/.junie/AGENTS.md";
const steps = (files, { env = { WORKBENCH_JUNIE: "/bin/junie" }, links = [], real = {} } = {}) =>
  agentRulesSteps({ env, home, read: (f) => files[f] ?? null, isLink: (f) => links.includes(f), realpath: (f) => real[f] ?? f });

test("agent rules: with a Claude CLI main model the block points at Claude's rules, memory and lesson format", () => {
  const b = agentRulesBlock("claude-cli");
  assert.ok(b.startsWith(RULES_BEGIN) && b.endsWith(RULES_END));
  for (const s of ["main model (Claude Code)", "~/.claude/CLAUDE.md", "AGENTS.md", "CLAUDE.md",
    "~/.claude/projects/<slug>/memory/MEMORY.md", "-home-me-src-my-app", "metadata:", "type: feedback", "**Why:**",
    "**How to apply:**", "where the owner will see it"]) {
    assert.ok(b.includes(s), s);
  }
  assert.doesNotMatch(b, /Junie|JetBrains/, "vendor-neutral wording");
});

test("agent rules: the block follows the main runtime (WORKBENCH_DEFAULT_RUNTIME), OpenClaw's memory by default", () => {
  assert.equal(mainMemoryRuntime({ WORKBENCH_DEFAULT_RUNTIME: "claude-cli" }), "claude-cli");
  assert.equal(mainMemoryRuntime({ WORKBENCH_DEFAULT_RUNTIME: "codex-cli" }), "codex");
  assert.equal(mainMemoryRuntime({ WORKBENCH_DEFAULT_RUNTIME: "something-new" }), "openclaw");
  assert.equal(mainMemoryRuntime({}), "openclaw");
  const openclaw = agentRulesBlock();
  assert.match(openclaw, /main model \(OpenClaw\)/);
  assert.match(openclaw, /MEMORY\.md/);
  assert.doesNotMatch(openclaw, /~\/\.claude/);
  assert.match(agentRulesBlock("codex"), /~\/\.codex\/AGENTS\.md/);
  const [claude] = steps({}, { env: { WORKBENCH_JUNIE: "/bin/junie", WORKBENCH_DEFAULT_RUNTIME: "claude-cli" } });
  assert.equal(claude.text, agentRulesBlock("claude-cli") + "\n");
});

test("agent rules: no Junie, no step; a new file is created with the block", () => {
  assert.deepEqual(steps({}, { env: {} }), []);
  assert.deepEqual(steps({}, { env: { WORKBENCH_JUNIE: "  " } }), []);
  const [s] = steps({});
  assert.equal(s.kind, "agent-rules");
  assert.equal(s.file, file);
  assert.equal(s.created, true);
  assert.equal(s.text, agentRulesBlock() + "\n");
});

test("agent rules: the user's text stays, the block is appended once and updated in place", () => {
  const own = "# My rules\n\nUse tabs.\n";
  const [add] = steps({ [file]: own });
  assert.equal(add.created, false);
  assert.ok(add.text.startsWith(own + "\n" + RULES_BEGIN));
  assert.deepEqual(steps({ [file]: add.text }).map((s) => [s.note, s.text]), [["already up to date", undefined]]);
  // An older block between the markers is replaced; text after it stays where it was.
  const old = `${own}\n${RULES_BEGIN}\nold rules\n${RULES_END}\n\nMore of mine.\n`;
  const [upd] = steps({ [file]: old });
  assert.equal(upd.text, `${own}\n${agentRulesBlock()}\n\nMore of mine.\n`);
  assert.equal(applyRulesBlock(upd.text), upd.text);
});

test("agent rules: a symlinked instructions file is left alone", () => {
  const [s] = steps({ [file]: "# linked\n" }, { links: [file] });
  assert.equal(s.kind, "skip");
  assert.match(s.reason, /symbolic link/);
});

test("agent rules: removing the block keeps the user's text; a file with only the block becomes empty", () => {
  const own = "# My rules\n\nUse tabs.\n";
  assert.equal(removeRulesBlock(applyRulesBlock(own)), own);
  assert.equal(removeRulesBlock(`${own}\n${agentRulesBlock()}\n\nMore of mine.\n`), `${own}\nMore of mine.\n`);
  assert.equal(removeRulesBlock(applyRulesBlock("")), "");
  assert.equal(removeRulesBlock(own), own);
});

test("agent rules: the manifest keeps the first record and uninstall removes the block", () => {
  const now = "2026-11-26T00:00:00Z";
  const first = mergeManifest(null, { config: {}, plugins: {}, agentRules: { [file]: { created: true } } }, { now });
  const again = mergeManifest(first, { config: {}, plugins: {}, agentRules: { [file]: { created: false } } }, { now });
  assert.deepEqual(again.agentRules, { [file]: { created: true } });
  const plan = uninstallPlan(again, { workbenchDir: "/s/workbench" });
  const rm = plan.find((s) => s.kind === "agent-rules-remove");
  assert.deepEqual([rm.file, rm.created], [file, true]);
  assert.ok(plan.indexOf(rm) < plan.findIndex((s) => s.kind === "remove-dir"));
  assert.match(formatPlan(steps({})), /ACP agent rules\s+Junie \/home\/u\/\.junie\/AGENTS\.md {2}create/);
});

test("agent rules: never into the main runtime's own rules file, also through a linked folder", () => {
  // ~/.junie linked to ~/.claude: ~/.junie/AGENTS.md is not itself a link, but it is not Junie's own file either.
  const real = { [file]: "/home/u/.claude/CLAUDE.md" };
  const [claude] = steps({}, { env: { WORKBENCH_JUNIE: "/j", WORKBENCH_DEFAULT_RUNTIME: "claude-cli" }, real });
  assert.equal(claude.kind, "skip");
  assert.match(claude.reason, /main runtime's own rules file \(Claude Code\)/);
  // The same folder link with another main runtime: CLAUDE.md is then not the main model's file.
  const [codex] = steps({}, { env: { WORKBENCH_JUNIE: "/j", WORKBENCH_DEFAULT_RUNTIME: "codex-cli" }, real });
  assert.equal(codex.kind, "agent-rules");
  const [own] = steps({}, { env: { WORKBENCH_JUNIE: "/j", WORKBENCH_DEFAULT_RUNTIME: "codex-cli" }, real: { [file]: "/home/u/.codex/AGENTS.md" } });
  assert.equal(own.kind, "skip");
});

test("agent rules: every ACP agent the installer registers has a rules target or is marked remote", () => {
  const env = { WORKBENCH_JUNIE: "/j", WORKBENCH_VM_SSH: "me@vm" };
  const acp = Object.fromEntries(REAL.settings({ home: "/h", sep: "/", env })).acp;
  const local = AGENT_RULES_TARGETS.map((t) => t.id);
  for (const id of acp.allowedAgents) assert.ok(local.includes(id) || Object.hasOwn(REMOTE_ACP_AGENTS, id), id);
  for (const t of AGENT_RULES_TARGETS) assert.ok(acp.allowedAgents.includes(t.id), `${t.id} is registered`);
  // A remote agent gets no block on this machine.
  assert.deepEqual(steps({}, { env: { WORKBENCH_VM_SSH: "me@vm" } }), []);
});

// A real home folder: ~/.junie/AGENTS.md → ~/.claude/CLAUDE.md, as on a machine that shares one rules file.
function linkedHome() {
  const h = mkdtempSync(path.join(os.tmpdir(), "aiwb-rules-"));
  mkdirSync(path.join(h, ".claude")); mkdirSync(path.join(h, ".junie"));
  const main = path.join(h, ".claude", "CLAUDE.md");
  writeFileSync(main, "# Owner rules\n\nNo attribution lines in commits.\n");
  const agent = path.join(h, ".junie", "AGENTS.md");
  symlinkSync("../.claude/CLAUDE.md", agent);
  const plan = (env = { WORKBENCH_JUNIE: "/j", WORKBENCH_DEFAULT_RUNTIME: "claude-cli" }) => agentRulesSteps({ env, home: h,
    read: (f) => { try { return readFileSync(f, "utf8"); } catch { return null; } }, isLink: isSymlink,
    readlink: (f) => readlinkSync(f), realpath: (f) => { try { return realpathSync(f); } catch { return f; } } });
  return { h, main, agent, plan };
}

test("agent rules: a link to the main rules file becomes a file with the block and a copy of the rules; the original is untouched", () => {
  const { h, main, agent, plan } = linkedHome();
  try {
    const original = readFileSync(main, "utf8");
    const [s] = plan();
    assert.equal(s.kind, "agent-rules");
    assert.equal(s.link, "../.claude/CLAUDE.md");
    assert.match(s.note, /replace the link/);
    writeAgentRules(s);
    assert.ok(!lstatSync(agent).isSymbolicLink());
    assert.equal(readFileSync(main, "utf8"), original, "the linked file is never written");
    const text = readFileSync(agent, "utf8");
    assert.ok(text.startsWith(RULES_BEGIN) && text.trimEnd().endsWith(RULES_END));
    assert.match(text, /generated copy of `~\/\.claude\/CLAUDE\.md`; edit the original/);
    assert.match(text, /No attribution lines in commits\./);
    assert.match(text, /~\/\.claude\/projects\/<slug>\/memory\/MEMORY\.md/, "the memory pointers stay");
    assert.match(text, /\*\*Done\.\*\*/);
    // Idempotent; the copy follows the original.
    assert.deepEqual(plan().map((x) => [x.note, x.text]), [["already up to date", undefined]]);
    writeFileSync(main, original + "\nA new rule.\n");
    const [upd] = plan();
    assert.equal(upd.note, "update the owner's rules block");
    assert.equal(upd.link, undefined);
    writeAgentRules(upd);
    assert.match(readFileSync(agent, "utf8"), /A new rule\./);
    assert.equal(readFileSync(main, "utf8"), original + "\nA new rule.\n");
    // Uninstall: the link is back, the original unchanged.
    removeAgentRules({ file: agent, created: false, link: s.link });
    assert.equal(readlinkSync(agent), "../.claude/CLAUDE.md");
    assert.equal(readFileSync(main, "utf8"), original + "\nA new rule.\n");
  } finally { rmSync(h, { recursive: true, force: true }); }
});

test("agent rules: uninstall keeps a converted file the user added text to; a link elsewhere is left alone", () => {
  const { h, main, agent, plan } = linkedHome();
  try {
    const [s] = plan();
    writeAgentRules(s);
    writeFileSync(agent, readFileSync(agent, "utf8") + "\nMy Junie note.\n");
    assert.match(removeAgentRules({ file: agent, created: false, link: s.link }), /link .* is not restored/);
    assert.equal(readFileSync(agent, "utf8"), "My Junie note.\n");
    // A link to some other file: skipped, nothing written.
    rmSync(agent);
    writeFileSync(path.join(h, "other.md"), "other\n");
    symlinkSync("../other.md", agent);
    const [skip] = plan();
    assert.equal(skip.kind, "skip");
    assert.throws(() => writeAgentRules({ file: agent, text: "x" }), /symbolic link/);
    assert.equal(readFileSync(path.join(h, "other.md"), "utf8"), "other\n");
    // With another main runtime CLAUDE.md is not the main rules file: the link to it is skipped too.
    rmSync(agent); symlinkSync("../.claude/CLAUDE.md", agent);
    assert.equal(plan({ WORKBENCH_JUNIE: "/j", WORKBENCH_DEFAULT_RUNTIME: "codex-cli" })[0].kind, "skip");
    assert.ok(readFileSync(main, "utf8").startsWith("# Owner rules"));
  } finally { rmSync(h, { recursive: true, force: true }); }
});

test("agent rules: a regular file gets the copy of the main rules unless the user's text already includes them", () => {
  const main = "/home/u/.claude/CLAUDE.md";
  const rules = "# Owner rules\n\nUse tabs.\n";
  const env = { WORKBENCH_JUNIE: "/j", WORKBENCH_DEFAULT_RUNTIME: "claude-cli" };
  const [fresh] = steps({ [main]: rules }, { env });
  assert.match(fresh.text, /generated copy of `~\/\.claude\/CLAUDE\.md`/);
  assert.match(fresh.text, /Use tabs\./);
  const [dup] = steps({ [main]: rules, [file]: "My own copy:\n\n# Owner rules\n\n  Use tabs.\n" }, { env });
  assert.doesNotMatch(dup.text, /generated copy/);
  assert.ok(dup.text.startsWith("My own copy:"));
  assert.deepEqual(steps({ [main]: rules, [file]: fresh.text }, { env }).map((x) => x.note), ["already up to date"]);
});

test("agent rules: the manifest keeps the replaced link and uninstall restores it", () => {
  const now = "2026-11-26T00:00:00Z";
  const first = mergeManifest(null, { config: {}, plugins: {}, agentRules: { [file]: { created: false, link: "../.claude/CLAUDE.md" } } }, { now });
  const again = mergeManifest(first, { config: {}, plugins: {}, agentRules: { [file]: { created: false } } }, { now });
  assert.deepEqual(again.agentRules[file], { created: false, link: "../.claude/CLAUDE.md" });
  const late = mergeManifest(mergeManifest(null, { config: {}, plugins: {}, agentRules: { [file]: { created: true } } }, { now }),
    { config: {}, plugins: {}, agentRules: { [file]: { created: false, link: "/x" } } }, { now });
  assert.deepEqual(late.agentRules[file], { created: true, link: "/x" });
  const rm = uninstallPlan(again, { workbenchDir: "/s/workbench" }).find((s) => s.kind === "agent-rules-remove");
  assert.equal(rm.link, "../.claude/CLAUDE.md");
  assert.match(rm.note, /restore the link/);
});
