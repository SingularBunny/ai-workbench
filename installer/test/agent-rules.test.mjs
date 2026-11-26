import assert from "node:assert/strict";
import test from "node:test";

import { agentRulesBlock, agentRulesSteps, applyRulesBlock, removeRulesBlock, RULES_BEGIN, RULES_END } from "../agent-rules.mjs";
import { formatPlan, mergeManifest, uninstallPlan } from "../lib.mjs";

const home = "/home/u";
const file = "/home/u/.junie/AGENTS.md";
const steps = (files, { env = { WORKBENCH_JUNIE: "/bin/junie" }, links = [] } = {}) =>
  agentRulesSteps({ env, home, read: (f) => files[f] ?? null, isLink: (f) => links.includes(f) });

test("agent rules: the block points at the owner's rules and memory, the lesson format and the real goal", () => {
  const b = agentRulesBlock();
  assert.ok(b.startsWith(RULES_BEGIN) && b.endsWith(RULES_END));
  for (const s of ["~/.claude/CLAUDE.md", "AGENTS.md", "CLAUDE.md", "~/.claude/projects/<slug>/memory/MEMORY.md",
    "-home-me-src-my-app", "metadata:", "type: feedback", "**Why:**", "**How to apply:**", "where the owner will see it"]) {
    assert.ok(b.includes(s), s);
  }
  assert.doesNotMatch(b, /Junie|JetBrains/, "vendor-neutral wording");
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
