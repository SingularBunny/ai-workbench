// Owner's rules for ACP agents: a managed block in an agent's global instructions file that points it at the
// rules and memory of the agent's MAIN model (WORKBENCH_DEFAULT_RUNTIME): with Claude CLI as the main runtime,
// ~/.claude/CLAUDE.md, a project's CLAUDE.md and ~/.claude/projects/<slug>/memory; with another main runtime,
// that runtime's own files. The same adapters as the OpenClaw fork's agents.defaults.mainMemory.
//
// ACP agents do not read another runtime's files on their own (JetBrains Junie reads only AGENTS.md,
// .junie/AGENTS.md, ~/.junie/AGENTS.md and .junie/guidelines.md), so lessons the owner gave one model never reach
// another. The installer writes nothing into the user's repositories: only the agent's own global file, and only
// between the markers below; text outside the block stays as the user wrote it. Uninstall removes the block, and
// the file too when the install created it and nothing else is left in it.
//
// Plan functions take read/isLink/readlink/realpath and do no I/O; writeAgentRules and removeAgentRules write.
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

const FEEDBACK_FORMAT = [
  "  ```markdown",
  "  ---",
  "  name: <short-kebab-case-name, same as the file name>",
  "  description: <one line: the rule and when it applies>",
  "  metadata:",
  "    type: feedback",
  "  ---",
  "",
  "  <the rule itself>",
  "",
  "  **Why:** <what happened and the date>",
  "",
  "  **How to apply:** <when and how to follow it>",
  "  ```",
];

/**
 * Where the main model keeps rules and memory, per main runtime: `label`, `read` (what to read before work) and
 * `lessons` (where and how to save a lesson so the main model sees it). Another runtime is one more entry;
 * an unknown one falls back to OpenClaw's own workspace memory.
 */
export const MAIN_MEMORY_ADAPTERS = {
  "claude-cli": {
    label: "Claude Code",
    read: [
      "- **Rules.** Read and follow `~/.claude/CLAUDE.md` (the owner's global rules). In a project without its own",
      "  `AGENTS.md`, also read the project's `CLAUDE.md` (the project root and the folders you work in).",
      "- **Memory.** Before you start, read the project's memory index `~/.claude/projects/<slug>/memory/MEMORY.md`",
      "  and the memory files it lists that concern your task. `<slug>` is the project's absolute path with every",
      "  character other than a Latin letter or a digit replaced by `-` (`/home/me/src/my_app` → `-home-me-src-my-app`).",
      "  These are the owner's corrections from earlier work: they win over your own habits.",
    ],
    lessons: [
      "- **Lessons.** When the owner corrects you, or confirms a choice that was not obvious, save the lesson right away",
      "  as a memory file in that folder, not only in your reply. Update an existing file on the same topic instead of",
      "  adding a duplicate. Format (create the folder and `MEMORY.md` if they are missing):",
      "",
      ...FEEDBACK_FORMAT,
      "",
      "  Then add one line to `MEMORY.md`: `- [Title](<name>.md) — <one-line hook>`.",
    ],
  },
  codex: {
    label: "Codex",
    read: [
      "- **Rules and memory.** Read and follow `~/.codex/AGENTS.md` (the owner's global rules and lessons) and the",
      "  project's `AGENTS.md`. These are the owner's corrections from earlier work: they win over your own habits.",
    ],
    lessons: [
      "- **Lessons.** When the owner corrects you, or confirms a choice that was not obvious, save the lesson right away",
      "  in `~/.codex/AGENTS.md` under a `## Owner lessons` heading (add it if missing): one bullet with the rule, why",
      "  (what happened, the date) and when it applies. Update a bullet on the same topic instead of adding one.",
    ],
  },
  openclaw: {
    label: "OpenClaw",
    read: [
      "- **Rules and memory.** Read `AGENTS.md`, `USER.md` and `MEMORY.md` of the OpenClaw agent workspace this chat",
      "  belongs to (`agents.entries.<id>.workspace` in `~/.openclaw/openclaw.json`; default `~/.openclaw/workspace`)",
      "  and the notes in its `memory/` folder that concern your task. They win over your own habits.",
    ],
    lessons: [
      "- **Lessons.** When the owner corrects you, or confirms a choice that was not obvious, save the lesson right away",
      "  as a short note in that workspace's `memory/` folder (the rule, why, when it applies) and add one line for it",
      "  to its `MEMORY.md`.",
    ],
  },
};

/** The main runtime's adapter id: WORKBENCH_DEFAULT_RUNTIME when it has one, else OpenClaw's own memory. */
export function mainMemoryRuntime(env = {}) {
  const id = String(env.WORKBENCH_DEFAULT_RUNTIME ?? "").trim().toLowerCase();
  if (id === "codex-cli") return "codex";
  return id && Object.hasOwn(MAIN_MEMORY_ADAPTERS, id) ? id : "openclaw";
}

/**
 * ACP agents the installer registers (openclaw/workbench.config.mjs, acp.allowedAgents) that run on this machine,
 * with the env variable that registers each and its global instructions file under the home folder. Only agents
 * the installer registers get a block: OpenClaw runs no other ACP agent (acp.allowedAgents is an allowlist).
 * A new ACP agent in workbench.config.mjs gets an entry here or in REMOTE_ACP_AGENTS (installer/test checks it).
 */
export const AGENT_RULES_TARGETS = [
  // Junie reads AGENTS.md, .junie/AGENTS.md and the global ~/.junie/AGENTS.md (docs/integrations/junie.md).
  { id: "junie", name: "Junie", when: "WORKBENCH_JUNIE", file: [".junie", "AGENTS.md"] },
];

/**
 * ACP agents the installer registers that run on another machine: their instructions file is there, and the
 * memory paths of the block would point at that machine's home, not at the main model's memory. No block.
 */
export const REMOTE_ACP_AGENTS = {
  claude: { name: "Claude CLI on a remote VM", when: "WORKBENCH_VM_SSH" },
};

/** The main runtime's own rules files: an agent's file that is one of them (or a link to one) gets no block. */
export const MAIN_RULES_FILES = {
  "claude-cli": [[".claude", "CLAUDE.md"]],
  codex: [[".codex", "AGENTS.md"]],
  openclaw: [[".openclaw", "workspace", "AGENTS.md"]],
};

export const RULES_BEGIN = "<!-- ai-workbench:agent-rules begin (written by the ai-workbench installer; edit outside this block) -->";
export const RULES_END = "<!-- ai-workbench:agent-rules end -->";

/**
 * The main runtime's global rules file, whose copy the block can carry (one file for all projects; OpenClaw's
 * rules live in a per-agent workspace, so it has none).
 */
export const MAIN_GLOBAL_RULES = {
  "claude-cli": [".claude", "CLAUDE.md"],
  codex: [".codex", "AGENTS.md"],
};

const COPY_BEGIN = (from) => `### Owner's global rules (generated copy of \`${from}\`; edit the original, the installer refreshes this copy)`;

/**
 * The block: what the agent must read, where to save lessons, and when a task counts as done. copy: { from, text }
 * — the main runtime's global rules inlined after the pointers (an agent whose file replaced a link to them).
 */
export function agentRulesBlock(runtime = "openclaw", copy = null) {
  const adapter = MAIN_MEMORY_ADAPTERS[runtime] ?? MAIN_MEMORY_ADAPTERS.openclaw;
  // The copy must not end the block early: our markers inside it are dropped.
  const copied = copy && String(copy.text ?? "").split(RULES_BEGIN).join("").split(RULES_END).join("").trim();
  return [
    RULES_BEGIN,
    "## Owner's rules and memory",
    "",
    `The owner keeps rules and lessons in the memory of the agent's main model (${adapter.label}).`,
    "They apply to you as well, whatever model you are.",
    "",
    ...adapter.read,
    ...adapter.lessons,
    "- **Done.** Say a task is done only after you checked the real goal where the owner will see it: the running",
    "  program, the page in the browser, the live chat. Passing tests or a command that exited 0 are evidence, not",
    "  the result. If you could not check the goal, say what is left unverified.",
    ...(copied ? ["", COPY_BEGIN(copy.from), "", copied] : []),
    RULES_END,
  ].join("\n");
}

const findBlock = (text) => {
  const start = text.indexOf(RULES_BEGIN);
  if (start < 0) return null;
  const end = text.indexOf(RULES_END, start);
  return end < 0 ? null : { start, end: end + RULES_END.length };
};

/** New file text with the block in place: replaced where it was, otherwise appended after the user's text. */
export function applyRulesBlock(text, block = agentRulesBlock()) {
  const cur = String(text ?? "");
  const at = findBlock(cur);
  if (at) return cur.slice(0, at.start) + block + cur.slice(at.end);
  const body = cur.replace(/\s+$/, "");
  return (body ? `${body}\n\n` : "") + block + "\n";
}

/** File text without the block; "" when nothing else was in the file. */
export function removeRulesBlock(text) {
  const cur = String(text ?? "");
  const at = findBlock(cur);
  if (!at) return cur;
  const before = cur.slice(0, at.start).replace(/\s+$/, "");
  const after = cur.slice(at.end).trim();
  const rest = [before, after].filter(Boolean).join("\n\n");
  return rest ? `${rest}\n` : "";
}

const normalize = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

/**
 * Install steps, one per configured agent. read(file): the text, or null when the file does not exist (it follows
 * links; it never writes); isLink(file): a symbolic link; readlink(file): what the link points at, as written;
 * realpath(file): the file with every link resolved (also for a file that does not exist yet).
 *
 * - A link to the main runtime's own rules file (~/.junie/AGENTS.md → ~/.claude/CLAUDE.md) is replaced by a file of
 *   its own: the block with a copy of those rules. The step carries `link` (the old link) for the manifest, so
 *   uninstall puts the link back. The linked file itself is never written.
 * - Another link, or a file inside a linked folder that leads to the main rules file: left alone with a reason.
 * - A regular file: the block appended or updated, the user's text kept; it carries the copy of the main global
 *   rules too, unless the user's text already includes them.
 */
export function agentRulesSteps({ env, home, read, isLink, readlink = () => null, realpath = (f) => f }) {
  const steps = [];
  const runtime = mainMemoryRuntime(env);
  const own = new Set((MAIN_RULES_FILES[runtime] ?? []).map((f) => realpath(path.join(home, ...f))));
  const globalRules = MAIN_GLOBAL_RULES[runtime];
  const globalFile = globalRules && path.join(home, ...globalRules);
  const globalText = globalFile ? read(globalFile) : null;
  const copy = globalText?.trim() ? { from: `~/${globalRules.join("/")}`, text: globalText } : null;
  for (const t of AGENT_RULES_TARGETS) {
    if (!String(env[t.when] ?? "").trim()) continue;
    const file = path.join(home, ...t.file);
    const id = `${t.name} ${file}`;
    if (isLink(file)) {
      const target = realpath(file);
      if (!own.has(target)) {
        steps.push({ kind: "skip", id, reason: "a symbolic link to another file; add the owner's rules block there by hand, see docs/integrations/junie.md" });
        continue;
      }
      const linkCopy = { from: copy?.from ?? target, text: read(target) ?? "" };
      steps.push({ kind: "agent-rules", id, file, text: applyRulesBlock("", agentRulesBlock(runtime, linkCopy)), created: false,
        link: readlink(file) ?? target, note: `replace the link to ${target} with a file: the owner's rules block and a copy of those rules (the linked file is not changed)` });
      continue;
    }
    if (own.has(realpath(file))) {
      steps.push({ kind: "skip", id, reason: `the main runtime's own rules file (${MAIN_MEMORY_ADAPTERS[runtime].label}) through a linked folder: it already has the owner's rules` });
      continue;
    }
    const before = read(file);
    const mine = normalize(removeRulesBlock(before ?? ""));
    const withCopy = copy && !(mine && mine.includes(normalize(copy.text))) ? copy : null;
    const text = applyRulesBlock(before ?? "", agentRulesBlock(runtime, withCopy));
    if (text === before) { steps.push({ kind: "agent-rules", id, file, note: "already up to date" }); continue; }
    steps.push({ kind: "agent-rules", id, file, text, created: before === null,
      note: before === null ? "create with the owner's rules block" : findBlock(before) ? "update the owner's rules block" : "add the owner's rules block; your text stays" });
  }
  return steps;
}

export const isSymlink = (f) => { try { return lstatSync(f).isSymbolicLink(); } catch { return false; } };

/**
 * Writes an agent's rules file. A step that replaces a link (step.link) removes the link first, so the write lands
 * in a file of its own and never in the linked file; any other link is not written through.
 */
export function writeAgentRules(step) {
  if (isSymlink(step.file)) {
    if (!step.link) throw new Error("became a symbolic link since the plan; left alone");
    unlinkSync(step.file);
  }
  mkdirSync(path.dirname(step.file), { recursive: true });
  writeFileSync(step.file, step.text);
}

/**
 * Uninstall of an agent's rules block: the block goes, the user's text stays. A file that replaced a link becomes
 * the link again when nothing but the block is in it (else it stays, with a note); a file we created and left
 * empty is removed. Returns a note for the user, or "".
 */
export function removeAgentRules(step) {
  if (isSymlink(step.file)) return "";
  const exists = existsSync(step.file);
  const rest = exists ? removeRulesBlock(readFileSync(step.file, "utf8")) : "";
  if (step.link) {
    if (rest) {
      writeFileSync(step.file, rest);
      return `${step.file}: your own text is in it, so the link to ${step.link} is not restored`;
    }
    if (exists) unlinkSync(step.file);
    mkdirSync(path.dirname(step.file), { recursive: true });
    symlinkSync(step.link, step.file);
    return "";
  }
  if (!exists) return "";
  if (!rest && step.created) rmSync(step.file, { force: true }); else writeFileSync(step.file, rest);
  return "";
}
