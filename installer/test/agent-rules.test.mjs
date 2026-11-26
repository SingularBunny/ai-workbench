import assert from "node:assert/strict";
import test from "node:test";

import { AGENT_RULES_TARGETS, agentRulesBlock, agentRulesSteps, applyRulesBlock, mainMemoryRuntime, REMOTE_ACP_AGENTS, removeRulesBlock, RULES_BEGIN, RULES_END } from "../agent-rules.mjs";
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
